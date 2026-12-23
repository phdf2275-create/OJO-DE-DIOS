//! Prueba completa contra un PostgreSQL real. Necesita TEST_DATABASE_URL (una base VACÍA y desechable: la borra);
//! sin esa variable se omite.
use axum::{
    body::Body,
    http::{Request, StatusCode},
    Router,
};
use http_body_util::BodyExt;
use serde_json::{json, Value};
use tower::ServiceExt;

async fn call(app: &Router, method: &str, path: &str, token: Option<&str>, rev: Option<i64>, body: Value) -> (StatusCode, Value) {
    let mut r = Request::builder().method(method).uri(path).header("content-type", "application/json");
    if let Some(t) = token {
        r = r.header("authorization", format!("Bearer {t}"));
    }
    if let Some(v) = rev {
        r = r.header("if-match", v.to_string());
    }
    let res = app.clone().oneshot(r.body(Body::from(body.to_string())).unwrap()).await.unwrap();
    let s = res.status();
    let b = res.into_body().collect().await.unwrap().to_bytes();
    (s, serde_json::from_slice(&b).unwrap_or(Value::Null))
}
fn doc(id: &str, rev: i64, points: i64) -> Value {
    let mut d = json!({"schema":1,"accountId":id,"publicId":"falso","rev":rev,"updatedAt":1});
    for s in ["profile", "stats", "matches", "social", "progress", "settings", "ui", "extra"] {
        d[s] = json!({"updatedAt":1,"data": if s == "matches" { json!([]) } else { json!({"z":1,"a":"ñ"}) }});
    }
    d["stats"]["data"] = json!({"matches":5,"wins":2,"kills":9,"rankPoints":points});
    d
}

#[tokio::test]
async fn flujo_completo() {
    let Ok(url) = std::env::var("TEST_DATABASE_URL") else {
        eprintln!("TEST_DATABASE_URL no definida: prueba omitida");
        return;
    };
    let db = bullet_storm_backend::connect(&url).await.unwrap();
    sqlx::query("TRUNCATE accounts CASCADE").execute(&db).await.unwrap();
    sqlx::query("DELETE FROM live_config").execute(&db).await.unwrap(); // sin restos de otra prueba (solo lectura, mantenimiento)
    let new = || bullet_storm_backend::router(db.clone(), "", None, None, None); // cada router empieza con los contadores a cero
    let app = new();
    let none = Value::Null;
    assert_eq!(call(&app, "GET", "/health", None, None, none.clone()).await.0, 200);

    // registro
    let reg = |mail: &str| json!({"name":"Rival_1","email":mail,"password":"clave-de-prueba-1"});
    let (s, a) = call(&app, "POST", "/v1/auth/register", None, None, reg("Uno@Ejemplo.test")).await;
    assert_eq!(s, 200);
    let (uid, tok) = (a["uid"].as_str().unwrap().to_owned(), a["token"].as_str().unwrap().to_owned());
    assert_eq!(call(&app, "POST", "/v1/auth/register", None, None, reg("uno@ejemplo.test")).await.0, 409);
    assert_eq!(call(&app, "POST", "/v1/auth/register", None, None, json!({"name":"x","email":"a@b.co","password":"12345678"})).await.0, 400);
    let (_, b) = call(&app, "POST", "/v1/auth/register", None, None, reg("dos@ejemplo.test")).await;
    let (uid2, tok2) = (b["uid"].as_str().unwrap(), b["token"].as_str().unwrap());

    // nada secreto en claro
    let row: (String, String) = sqlx::query_as("SELECT pass_hash, recovery_hash FROM accounts WHERE id = $1").bind(&uid).fetch_one(&db).await.unwrap();
    assert!(row.0.starts_with("$argon2id$") && row.1.starts_with("$argon2id$"));

    // documento: permisos, alta, concurrencia y tamaño
    let p = format!("/v1/accounts/{uid}");
    assert_eq!(call(&app, "GET", &p, None, None, none.clone()).await.0, 401);
    assert_eq!(call(&app, "GET", &p, Some(tok2), None, none.clone()).await.0, 403);
    assert_eq!(call(&app, "PUT", &p, Some(tok2), None, doc(&uid, 1, 1)).await.0, 403);
    assert_eq!(call(&app, "GET", &p, Some(&tok), None, none.clone()).await.0, 404);
    assert_eq!(call(&app, "PUT", &p, Some(&tok), None, doc(uid2, 1, 1)).await.0, 400);
    assert_eq!(call(&app, "PUT", &p, Some(&tok), None, doc(&uid, 1, 40)).await.0, 200);
    let (s, d) = call(&app, "GET", &p, Some(&tok), None, none.clone()).await;
    assert_eq!((s, &d["publicId"]), (StatusCode::OK, &a["pid"]));
    assert_eq!(d["ui"]["data"].to_string(), r#"{"z":1,"a":"ñ"}"#); // conserva el orden
    assert_eq!(call(&app, "PUT", &p, Some(&tok), Some(1), doc(&uid, 2, 60)).await.0, 200);
    let (s, r) = call(&app, "PUT", &p, Some(&tok), Some(1), doc(&uid, 9, 60)).await;
    assert_eq!((s, r["rev"].as_i64()), (StatusCode::CONFLICT, Some(2)));
    assert_eq!(call(&app, "PUT", &p, Some(&tok), None, doc(&uid, 9, 60)).await.0, 409);
    let two = tokio::join!(call(&app, "PUT", &p, Some(&tok), Some(2), doc(&uid, 3, 60)), call(&app, "PUT", &p, Some(&tok), Some(2), doc(&uid, 3, 61)));
    assert_eq!([two.0 .0, two.1 .0].iter().filter(|s| **s == 200).count(), 1);
    assert_eq!(call(&app, "PUT", &p, Some(&tok), Some(3), json!({"x":"a".repeat(3 * 1024 * 1024)})).await.0, 413);

    // clasificación: sin datos privados
    call(&app, "PUT", &format!("/v1/accounts/{uid2}"), Some(tok2), None, doc(uid2, 1, 200)).await;
    let (_, l) = call(&app, "GET", &format!("/v1/leaderboard?by=points&limit=1&me={}", a["pid"].as_str().unwrap()), None, None, none.clone()).await;
    assert_eq!((l["entries"][0]["value"].as_i64(), l["entries"].as_array().unwrap().len()), (Some(200), 1));
    assert_eq!(l["me"]["pos"], 2);
    assert!(!l.to_string().contains('@') && !l.to_string().contains(&uid));
    assert_eq!(call(&app, "GET", "/v1/leaderboard?by=email", None, None, none.clone()).await.0, 400);

    // entrar, salir y recuperar
    let app = new();
    let log = |pw: &str| json!({"email":"uno@ejemplo.test","password":pw});
    let (s, x) = call(&app, "POST", "/v1/auth/login", None, None, log("clave-de-prueba-1")).await;
    assert_eq!((s, x["doc"]["rev"].as_i64()), (StatusCode::OK, Some(3)));
    let t2 = x["token"].as_str().unwrap();
    assert_eq!(call(&app, "POST", "/v1/auth/logout", Some(t2), None, none.clone()).await.0, 200);
    assert_eq!(call(&app, "GET", &p, Some(t2), None, none.clone()).await.0, 401);
    let rec = |c: &str| json!({"email":"uno@ejemplo.test","code":c,"password":"clave-nueva-22"});
    let (s, n) = call(&app, "POST", "/v1/auth/recover", None, None, rec(&a["code"].as_str().unwrap().to_lowercase())).await;
    assert_eq!(s, 200);
    assert_ne!(n["code"], a["code"]);
    assert_eq!(call(&app, "GET", &p, Some(&tok), None, none.clone()).await.0, 401); // las sesiones anteriores se cierran
    assert_eq!(call(&app, "POST", "/v1/auth/recover", None, None, rec(a["code"].as_str().unwrap())).await.0, 401);

    // bloqueo por fallos: el anterior y cuatro más
    for _ in 0..4 {
        assert_eq!(call(&app, "POST", "/v1/auth/login", None, None, log("mala")).await.0, 401);
    }
    assert_eq!(call(&app, "POST", "/v1/auth/login", None, None, log("clave-nueva-22")).await.0, 429);
    sqlx::query("UPDATE accounts SET locked_until = 0").execute(&db).await.unwrap();
    assert_eq!(call(&app, "POST", "/v1/auth/login", None, None, log("clave-nueva-22")).await.0, 200);

    // límite de peticiones por IP
    let app = new();
    let mut last = StatusCode::OK;
    for _ in 0..21 {
        last = call(&app, "POST", "/v1/auth/login", None, None, json!({})).await.0;
    }
    assert_eq!(last, 429);
}
