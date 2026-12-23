//! Salas en línea y acceso con Google contra un PostgreSQL real (TEST_DATABASE_URL, base desechable). Google se simula aquí mismo.
use axum::{
    body::Body,
    http::{Request, StatusCode},
    routing::post,
    Json, Router,
};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use bullet_storm_backend::google::Config;
use http_body_util::BodyExt;
use serde_json::{json, Value};
use std::sync::{Arc, Mutex};
use tower::ServiceExt;

struct Reply(StatusCode, Value, Option<String>, Option<String>);
async fn call(app: &Router, method: &str, path: &str, token: Option<&str>, cookie: Option<&str>, body: Value) -> Reply {
    let mut r = Request::builder().method(method).uri(path).header("content-type", "application/json");
    if let Some(t) = token {
        r = r.header("authorization", format!("Bearer {t}"));
    }
    if let Some(c) = cookie {
        r = r.header("cookie", c);
    }
    let res = app.clone().oneshot(r.body(Body::from(body.to_string())).unwrap()).await.unwrap();
    let h = |k: &str| res.headers().get(k).map(|v| v.to_str().unwrap().to_owned());
    let (s, loc, set) = (res.status(), h("location"), h("set-cookie"));
    let b = res.into_body().collect().await.unwrap().to_bytes();
    Reply(s, serde_json::from_slice(&b).unwrap_or(Value::Null), loc, set)
}
async fn player(app: &Router, n: u32) -> (String, String) {
    let Reply(s, v, ..) = call(app, "POST", "/v1/auth/register", None, None, json!({"name":format!("Sala_{n}"),"email":format!("sala{n}@online.test"),"password":"clave-de-prueba-1"})).await;
    assert_eq!(s, 200, "{v}");
    (v["token"].as_str().unwrap().into(), v["pid"].as_str().unwrap().into())
}

#[tokio::test]
async fn salas_y_google() {
    let Ok(url) = std::env::var("TEST_DATABASE_URL") else {
        eprintln!("TEST_DATABASE_URL no definida: prueba omitida");
        return;
    };
    let db = bullet_storm_backend::connect(&url).await.unwrap();
    sqlx::query("DELETE FROM accounts WHERE email LIKE '%@online.test'").execute(&db).await.unwrap();
    salas(&bullet_storm_backend::router(db.clone(), "", None, None, None)).await;
    google(db).await;
}

async fn salas(app: &Router) {
    let (a, pa) = player(app, 1).await;
    let (b, pb) = player(app, 2).await;
    let (c, _) = player(app, 3).await;
    let room = |privacy: &str, max: u32| json!({"name":"  Mi\u{0} sala  ","format":"2v2","map":"Estación 07","max":max,"specs":99,"privacy":privacy,"pass":"clave","allow":[],"rules":{"allowedCats":["rifle","secreta"],"health":9000,"radar":false}});
    assert_eq!(call(app, "POST", "/v1/rooms", None, None, room("publica", 4)).await.0, 401);
    let mut mala = room("publica", 4);
    mala["map"] = json!("Otro");
    assert_eq!(call(app, "POST", "/v1/rooms", Some(&a), None, mala).await.0, 400);

    // código y clave
    let r = call(app, "POST", "/v1/rooms", Some(&a), None, room("codigo", 99)).await.1;
    let (id, code) = (r["id"].as_str().unwrap().to_owned(), r["code"].as_str().unwrap().to_owned());
    assert_eq!((&r["name"], &r["max"], &r["specs"], &r["isHost"]), (&json!("Mi sala"), &json!(4), &json!(8), &json!(true)));
    assert_eq!((&r["rules"]["allowedCats"], &r["rules"]["health"], &r["rules"]["radar"]), (&json!(["rifle"]), &json!(100), &json!(false)));
    let l = call(app, "GET", "/v1/rooms", None, None, Value::Null).await.1;
    assert_eq!(l["rooms"].as_array().unwrap().len(), 1);
    assert!(!l.to_string().contains(&code) && !l.to_string().contains("clave") && !l.to_string().contains("uid"), "la lista no revela código, clave ni identificador interno");
    let join = |id: &str, code: &str, pass: &str| json!({"id":id,"code":code,"pass":pass});
    assert_eq!(call(app, "POST", "/v1/rooms/join", Some(&b), None, join(&id, "", "clave")).await.1["need"], "code");
    assert_eq!(call(app, "POST", "/v1/rooms/join", Some(&b), None, join("", &code, "")).await.1["need"], "pass");
    assert_eq!(call(app, "POST", "/v1/rooms/join", Some(&b), None, join("", "ZZZZ", "clave")).await.0, 404);
    let Reply(s, v, ..) = call(app, "POST", "/v1/rooms/join", Some(&b), None, join("", &code[4..].to_lowercase(), "clave")).await;
    assert_eq!((s, &v["count"], &v["isHost"], &v["me"]), (StatusCode::OK, &json!(2), &json!(false), &json!(pb)));

    // sólo el anfitrión arranca y expulsa; el baneado no vuelve
    let act = |w: &str| format!("/v1/rooms/{id}/{w}");
    assert_eq!(call(app, "POST", &act("start"), Some(&b), None, json!({})).await.0, 403);
    assert_eq!(call(app, "POST", &act("start"), Some(&a), None, json!({})).await.1["round"], 1);
    assert_eq!(call(app, "POST", &act("state"), Some(&b), None, json!({})).await.1["round"], 1);
    assert_eq!(call(app, "POST", &act("state"), Some(&c), None, json!({})).await.0, 403);
    assert_eq!(call(app, "POST", &act("kick"), Some(&a), None, json!({"pid":pa})).await.0, 400);
    assert_eq!(call(app, "POST", &act("kick"), Some(&a), None, json!({"pid":pb,"ban":true})).await.1["count"], 1);
    assert_eq!(call(app, "POST", &act("state"), Some(&b), None, json!({})).await.0, 403);
    assert_eq!(call(app, "POST", "/v1/rooms/join", Some(&b), None, join("", &code, "clave")).await.0, 403);
    // si el anfitrión sale, hereda el siguiente; vacía, desaparece
    assert_eq!(call(app, "POST", "/v1/rooms/join", Some(&c), None, join("", &code, "clave")).await.0, 200);
    assert_eq!(call(app, "POST", &act("leave"), Some(&a), None, json!({})).await.0, 200);
    assert_eq!(call(app, "POST", &act("state"), Some(&c), None, json!({})).await.1["isHost"], true);
    assert_eq!(call(app, "POST", &act("leave"), Some(&c), None, json!({})).await.0, 200);
    assert_eq!(call(app, "POST", &act("state"), Some(&c), None, json!({})).await.0, 404);

    // pública llena, y lista blanca
    let r = call(app, "POST", "/v1/rooms", Some(&a), None, room("publica", 2)).await.1;
    let id = r["id"].as_str().unwrap();
    assert_eq!(call(app, "POST", "/v1/rooms/join", Some(&b), None, join(id, "", "")).await.0, 200);
    assert_eq!(call(app, "POST", "/v1/rooms/join", Some(&c), None, join(id, "", "")).await.0, 409);
    let mut w = room("lista", 4);
    w["allow"] = json!([pb.to_lowercase()]);
    let r = call(app, "POST", "/v1/rooms", Some(&a), None, w).await.1; // crear otra saca de la anterior
    let (id, code) = (r["id"].as_str().unwrap(), r["code"].as_str().unwrap());
    assert_eq!(call(app, "POST", "/v1/rooms/join", Some(&c), None, join("", code, "")).await.0, 403);
    assert_eq!(call(app, "POST", "/v1/rooms/join", Some(&b), None, join(id, "", "")).await.0, 200);
    assert_eq!(call(app, "GET", "/v1/rooms", None, None, Value::Null).await.1["rooms"].as_array().unwrap().len(), 1);
    // probar códigos al azar se corta
    let mut last = StatusCode::OK;
    for _ in 0..16 {
        last = call(app, "POST", "/v1/rooms/join", Some(&c), None, join("", "AAAA", "")).await.0;
    }
    assert_eq!(last, 429);
}

async fn google(db: sqlx::PgPool) {
    // servidor de Google de mentira: devuelve la identidad que toque
    let who = Arc::new(Mutex::new(json!({})));
    let seen = who.clone();
    let fake = Router::new().route(
        "/token",
        post(move || async move {
            let c = URL_SAFE_NO_PAD.encode(seen.lock().unwrap().to_string());
            Json(json!({ "id_token": format!("x.{c}.y") }))
        }),
    );
    let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let at = l.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(l, fake).await.unwrap() });
    let off = bullet_storm_backend::router(db.clone(), "", None, None, None);
    assert_eq!(call(&off, "GET", "/v1/auth/providers", None, None, Value::Null).await.1["google"], false);
    assert_eq!(call(&off, "GET", "/v1/auth/google/start", None, None, Value::Null).await.0, 404);
    let cfg = Config { id: "yo".into(), secret: "s".into(), url: "https://juego.test".into(), auth_url: "https://google.test/auth".into(), token_url: format!("http://{at}/token") };
    let app = bullet_storm_backend::router(db.clone(), "", None, Some(cfg), None);
    let id =
        |sub: &str, mail: &str, aud: &str, ok: bool| json!({"iss":"https://accounts.google.com","aud":aud,"exp":4102444800i64,"sub":sub,"email":mail,"email_verified":ok,"given_name":"Ana María"});
    async fn round(app: &Router) -> String {
        let r = call(app, "GET", "/v1/auth/google/start", None, None, Value::Null).await;
        let set = r.3.unwrap();
        assert!(set.contains("HttpOnly") && set.contains("Secure") && set.contains("SameSite=Lax"));
        let cookie = set.split(';').next().unwrap().to_owned();
        let state = cookie.split('=').nth(1).unwrap().to_owned();
        assert!(r.2.unwrap().contains(&format!("state={state}")));
        // con el estado de otro navegador no se entra
        let bad = call(app, "GET", &format!("/v1/auth/google/callback?code=c&state={state}"), None, Some("bsr_oauth=otro"), Value::Null).await;
        assert!(bad.2.unwrap().ends_with("#google_error=fallo"));
        call(app, "GET", &format!("/v1/auth/google/callback?code=c&state={state}"), None, Some(&cookie), Value::Null).await.2.unwrap()
    }
    *who.lock().unwrap() = id("g1", "ana@online.test", "yo", true);
    let to = round(&app).await;
    let t = to.split("#google=").nth(1).expect(&to).to_owned();
    assert!(to.starts_with("https://juego.test/login.html?login=1#"));
    let v = call(&app, "POST", "/v1/auth/google/finish", None, None, json!({"ticket":t})).await.1;
    assert_eq!((&v["name"], v["code"].is_string(), v["token"].is_string()), (&json!("AnaMaría"), true, true));
    assert_eq!(call(&app, "POST", "/v1/auth/google/finish", None, None, json!({"ticket":t})).await.0, 401); // un solo uso
                                                                                                            // la segunda vez es la misma cuenta, sin código nuevo
    let to = round(&app).await;
    let again = call(&app, "POST", "/v1/auth/google/finish", None, None, json!({"ticket":to.split("#google=").nth(1).unwrap()})).await.1;
    assert_eq!((&again["uid"], &again["code"]), (&v["uid"], &Value::Null));
    // no se entra con contraseña en una cuenta de Google hasta ponerle una
    assert_eq!(call(&app, "POST", "/v1/auth/login", None, None, json!({"email":"ana@online.test","password":"!"})).await.0, 401);
    // correo ya registrado con contraseña, correo sin verificar y credencial de otra aplicación
    for (w, end) in [(id("g2", "sala1@online.test", "yo", true), "correo"), (id("g3", "x@online.test", "yo", false), "fallo"), (id("g4", "x@online.test", "otra", true), "fallo")] {
        *who.lock().unwrap() = w;
        assert!(round(&app).await.ends_with(&format!("#google_error={end}")));
    }
}
