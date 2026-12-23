//! El Ojo de Dios contra un PostgreSQL real (TEST_DATABASE_URL; sin esa variable se omite). Comparte base con api.rs y
//! online.rs: ejecútalas con --test-threads=1 y una base por archivo, o en serie como hace `cargo test`.
use axum::{
    body::Body,
    http::{Request, StatusCode},
    Router,
};
use http_body_util::BodyExt;
use serde_json::{json, Value};
use tower::ServiceExt;

const KEY: &str = "clave-de-propietario-de-prueba";

async fn call(app: &Router, method: &str, path: &str, token: &str, rev: Option<i64>, body: Value) -> (u16, Value) {
    let mut r = Request::builder().method(method).uri(path).header("content-type", "application/json");
    if !token.is_empty() {
        r = r.header("authorization", format!("Bearer {token}"));
    }
    if let Some(v) = rev {
        r = r.header("if-match", v.to_string());
    }
    let res = app.clone().oneshot(r.body(Body::from(body.to_string())).unwrap()).await.unwrap();
    let s: StatusCode = res.status();
    let b = res.into_body().collect().await.unwrap().to_bytes();
    (s.as_u16(), serde_json::from_slice(&b).unwrap_or(Value::Null))
}
fn doc(id: &str, rev: i64, coins: i64, gold: i64, weapons: &[&str], ojo: &[i64], matches: Value) -> Value {
    let mut d = json!({"schema":1,"accountId":id,"publicId":"","rev":rev,"updatedAt":1});
    for s in ["stats", "social", "progress", "settings", "ui", "extra"] {
        d[s] = json!({"updatedAt":1,"data":{}});
    }
    d["matches"] = json!({"updatedAt":1,"data":matches});
    d["profile"] = json!({"updatedAt":1,"data":{"wallet":{"coins":coins,"gold":gold},"inventory":{"weapons":weapons,"themes":["tactico"],"cosmetics":{"emotes":[],"deathFx":[]}},"armory":{"skins":{},"parts":[],"paints":[]},"ojo":ojo}});
    d
}
struct P {
    uid: String,
    pid: String,
    tok: String,
}
async fn player(app: &Router, n: &str) -> P {
    let (s, r) = call(app, "POST", "/v1/auth/register", "", None, json!({"name":n,"email":format!("{n}@ejemplo.test"),"password":"clave-de-prueba-1"})).await;
    assert_eq!(s, 200, "{r}");
    let g = |k: &str| r[k].as_str().unwrap().to_owned();
    P { uid: g("uid"), pid: g("pid"), tok: g("token") }
}

#[tokio::test]
async fn panel_completo() {
    let Ok(url) = std::env::var("TEST_DATABASE_URL") else {
        eprintln!("TEST_DATABASE_URL no definida: prueba omitida");
        return;
    };
    let db = bullet_storm_backend::connect(&url).await.unwrap();
    sqlx::query("TRUNCATE accounts, admin_log, codes, daily, weapon_stats, pulse CASCADE").execute(&db).await.unwrap();
    sqlx::query("UPDATE live_config SET doc = '{}'").execute(&db).await.unwrap();
    let app = bullet_storm_backend::router(db.clone(), "", None, None, Some(KEY.into()));
    let (own, eco, jug) = (player(&app, "Duena").await, player(&app, "Eco_1").await, player(&app, "Kira").await);
    let z = Value::Null;
    macro_rules! op {
        ($who:expr, $op:expr, $arg:expr) => {
            call(&app, "POST", "/v1/admin/do", &$who.tok, None, json!({"op":$op,"reason":"motivo de prueba","arg":$arg})).await
        };
    }

    // nadie entra sin ser administrador ni con una clave inventada
    assert_eq!(call(&app, "GET", "/v1/admin/state", "", None, z.clone()).await.0, 401);
    assert_eq!(call(&app, "GET", "/v1/admin/state", &own.tok, None, z.clone()).await.0, 403);
    assert_eq!(op!(jug, "saldo", json!({"pid":jug.pid,"coins":100})).0, 403);
    assert_eq!(call(&app, "POST", "/v1/admin/claim", &own.tok, None, json!({"key":"otra"})).await.0, 403);
    assert_eq!(call(&app, "POST", "/v1/admin/claim", &own.tok, None, json!({"key":KEY})).await.0, 200);

    // base de datos: solo quien lleva el servidor, sin secretos y sin salirse de la lista
    let db_ = |who: String, path: &'static str| { let app = app.clone(); async move { call(&app, "GET", path, &who, None, Value::Null).await } };
    assert_eq!(db_(jug.tok.clone(), "/v1/admin/db").await.0, 403);
    let (s, r) = db_(own.tok.clone(), "/v1/admin/db").await;
    assert_eq!((s, r["tables"].as_array().unwrap().len()), (200, 17));
    for t in r["tables"].as_array().unwrap() {
        let p: &'static str = Box::leak(format!("/v1/admin/db/{}?q=&page=99", t["name"].as_str().unwrap()).into_boxed_str());
        let (s, r) = db_(own.tok.clone(), p).await;
        assert_eq!(s, 200, "{p} {r}");
        assert!(!r.to_string().contains("_hash") && !r.to_string().contains("argon2") && !r.to_string().contains("google_sub"), "{p}");
    }
    let r = db_(own.tok.clone(), "/v1/admin/db/accounts?q=kira").await.1;
    assert_eq!((r["total"].as_i64(), r["rows"][0]["name"].as_str()), (Some(1), Some("Kira")));
    assert_eq!(db_(own.tok.clone(), "/v1/admin/db/accounts?q=%25").await.1["total"], 0);
    assert_eq!(db_(own.tok.clone(), "/v1/admin/db/pg_authid").await.0, 404);
    assert_eq!(db_(own.tok.clone(), "/v1/admin/online").await.0, 200);

    // roles
    assert_eq!(op!(own, "admin", json!({"pid":eco.pid,"role":"ECONOMÍA"})).0, 200);
    assert_eq!(op!(own, "admin", json!({"pid":own.pid,"role":"OBSERVADOR"})).0, 400);
    assert_eq!(op!(eco, "admin", json!({"pid":jug.pid,"role":"PROPIETARIO"})).0, 403);
    assert_eq!(op!(eco, "cfg", json!({"arma":{"w4":{"dano":50}}})).0, 403);
    assert_eq!(op!(eco, "cfg", json!({"items":{"w:w4":{"precio":10}},"corte":{"tienda":true}})).0, 403);

    // configuración en vivo: mezcla por claves y no enseña lo interno
    assert_eq!(op!(own, "cfg", json!({"arma":{"w4":{"dano":50}},"revs":[1],"corte":{"tienda":true}})).0, 200);
    assert_eq!(op!(own, "cfg", json!({"arma":{"w5":{"dano":9}},"corte":{"tienda":null}})).0, 200);
    assert_eq!(op!(own, "cfg", json!({"secreto":1})).0, 400);
    let (_, l) = call(&app, "GET", "/v1/live", "", None, z.clone()).await;
    assert_eq!(l["cfg"], json!({"arma":{"w4":{"dano":50},"w5":{"dano":9}},"corte":{}}));

    // saldos: la orden llega al jugador y el libro la reconoce al guardarse, sin contarla como compra
    let p = format!("/v1/accounts/{}", jug.uid);
    assert_eq!(call(&app, "PUT", &p, &jug.tok, None, doc(&jug.uid, 1, 100, 1000, &["w1"], &[], json!([]))).await.0, 200);
    assert_eq!(op!(eco, "saldo", json!({"pid":jug.pid,"coins":500,"gold":-200})).1["approval"], Value::Null);
    let (_, m) = call(&app, "POST", "/v1/live/me", &jug.tok, None, json!({})).await;
    assert_eq!((m["grants"][0]["coins"].as_i64(), m["grants"][0]["gold"].as_i64(), &m["grants"][0]["kind"]), (Some(500), Some(-200), &json!("orden")));
    let id = m["grants"][0]["id"].as_i64().unwrap();
    // aplica la orden y además compra un arma de 300 de oro y juega una partida
    let game = json!([{"ts":5,"wid":"w4","win":true}]);
    assert_eq!(call(&app, "PUT", &p, &jug.tok, Some(1), doc(&jug.uid, 2, 600, 500, &["w1", "w4"], &[id], game.clone())).await.0, 200);
    assert_eq!(call(&app, "POST", "/v1/live/me", &jug.tok, None, json!({})).await.1["grants"], json!([]));
    let (_, st) = call(&app, "GET", "/v1/admin/state", &own.tok, None, z.clone()).await;
    let led: Vec<_> = st["ledger"].as_array().unwrap().iter().map(|x| (x["kind"].as_str().unwrap().to_owned(), x["coins"].as_i64().unwrap(), x["gold"].as_i64().unwrap(), x["state"].as_str().unwrap().to_owned())).collect();
    assert_eq!(led, [("compra".into(), 0, -300, "completada".into()), ("envio".into(), 500, -200, "completada".into())]);
    assert_eq!((&st["ledger"][0]["items"], &st["weapons"]), (&json!(["w:w4"]), &json!([["w4", 1, 1]])));
    let kira = st["accounts"].as_array().unwrap().iter().find(|x| x["pid"] == jug.pid.as_str()).unwrap().clone();
    assert_eq!((&kira["wallet"]["coins"], &kira["inv"]["weapons"], st["online"].as_i64()), (&json!(600), &json!(["w1", "w4"]), Some(1)));
    assert!(!st.to_string().contains("@ejemplo") && !st.to_string().contains("argon2") && !st.to_string().contains(&jug.uid));

    // diamantes que aparecen sin envío ni pasarela: quedan señalados y se pueden revertir
    assert_eq!(call(&app, "PUT", &p, &jug.tok, Some(2), doc(&jug.uid, 3, 2600, 500, &["w1", "w4"], &[id], game.clone())).await.0, 200);
    let (_, st) = call(&app, "GET", "/v1/admin/state", &own.tok, None, z.clone()).await;
    assert_eq!((&st["ledger"][0]["kind"], &st["ledger"][0]["state"]), (&json!("diamantes"), &json!("sin cobro")));
    let bad_id = st["ledger"][0]["id"].clone();
    assert_eq!(op!(eco, "movimiento", json!({"id":bad_id,"undo":true})).0, 200);
    assert_eq!(op!(eco, "movimiento", json!({"id":bad_id,"undo":true})).0, 400);
    let (_, m) = call(&app, "POST", "/v1/live/me", &jug.tok, None, json!({})).await;
    assert_eq!(m["grants"][0]["coins"], -2000);

    // doble aprobación: ni de golpe, ni en trozos, ni aprobando lo propio
    assert_eq!(op!(eco, "saldo", json!({"pid":jug.pid,"coins":5001})).1["approval"], true);
    assert_eq!(op!(eco, "saldo", json!({"pid":jug.pid,"coins":4600})).1["approval"], true);
    let (_, st) = call(&app, "GET", "/v1/admin/state", &eco.tok, None, z.clone()).await;
    let ap = st["approvals"][1]["id"].clone();
    assert_eq!(op!(eco, "aprobar", json!({"id":ap})).0, 403);
    assert_eq!(op!(own, "aprobar", json!({"id":ap})).0, 200);
    assert_eq!(op!(own, "aprobar", json!({"id":ap})).0, 400);

    // buzón masivo y códigos
    assert_eq!(op!(eco, "enviar", json!({"seg":"todos","title":"Gracias","gold":100,"item":"t:magma"})).1["n"], 3);
    assert_eq!(op!(eco, "enviar", json!({"seg":"todos","title":"x","coins":5001})).0, 400);
    assert_eq!(op!(eco, "codigo", json!({"code":"eclipse-1","gold":50,"max":1,"days":3})).0, 200);
    let red = |t: String| call(&app, "POST", "/v1/codes", t.leak(), None, json!({"code":" Eclipse-1 "}));
    assert_eq!(red(jug.tok.clone()).await.0, 200);
    assert_eq!(red(eco.tok.clone()).await.0, 409);
    let (_, m) = call(&app, "POST", "/v1/live/me", &jug.tok, None, json!({})).await;
    assert_eq!(m["grants"].as_array().unwrap().iter().filter(|x| x["kind"] == "buzon").count(), 2);

    // telemetría y órdenes a la partida
    let tele = |ack: i64| json!({"id":"abcdefgh12","meta":{"map":"Mina de Cristal"},"frames":[[1,2],[3,4]],"kills":[{"a":0}],"last":{"t":9},"ack":ack});
    assert_eq!(call(&app, "POST", "/v1/live/match", &jug.tok, None, tele(0)).await.1["watch"], false);
    let (_, w) = call(&app, "GET", "/v1/admin/match/abcdefgh12?from=1", &own.tok, None, z.clone()).await;
    assert_eq!((&w["frames"], &w["sum"]["meta"]["name"]), (&json!([[3, 4]]), &json!("Kira")));
    assert_eq!(op!(own, "partida", json!({"id":"abcdefgh12","do":{"k":"congelar","on":true}})).0, 200);
    assert_eq!(op!(eco, "partida", json!({"id":"abcdefgh12","do":{"k":"fin"}})).0, 403);
    let (_, r) = call(&app, "POST", "/v1/live/match", &jug.tok, None, tele(0)).await;
    assert_eq!((&r["watch"], &r["orders"][0]["do"]["k"]), (&json!(true), &json!("congelar")));
    assert_eq!(call(&app, "POST", "/v1/live/match", &jug.tok, None, tele(1)).await.1["orders"], json!([]));
    assert_eq!(call(&app, "POST", "/v1/live/match", &eco.tok, None, tele(1)).await.0, 403);

    // sala: anuncio, reglas y cierre
    let (_, room) = call(&app, "POST", "/v1/rooms", &jug.tok, None, json!({"name":"Mi sala","format":"4v4","map":"Mina de Cristal","max":8,"privacy":"publica","rules":{}})).await;
    let rid = room["id"].as_str().unwrap().to_owned();
    assert_eq!(op!(own, "sala", json!({"id":rid,"do":"anuncio","text":"Hola"})).0, 200);
    assert_eq!(op!(own, "sala", json!({"id":rid,"do":"reglas","rules":{"health":150}})).0, 200);
    let (_, r) = call(&app, "POST", &format!("/v1/rooms/{rid}/state"), &jug.tok, None, json!({})).await;
    assert_eq!((&r["notice"], &r["rules"]["health"]), (&json!([1, "Hola"]), &json!(150)));
    assert_eq!(op!(own, "sala", json!({"id":rid,"do":"cerrar"})).0, 200);
    assert_eq!(call(&app, "POST", &format!("/v1/rooms/{rid}/state"), &jug.tok, None, json!({})).await.0, 404);

    // reportes y sanciones: la cuenta deja de servir al momento y no puede volver a entrar hasta que se levante
    let app = bullet_storm_backend::router(db.clone(), "", None, None, Some(KEY.into()));
    macro_rules! op2 {
        ($op:expr, $arg:expr) => {
            call(&app, "POST", "/v1/admin/do", &own.tok, None, json!({"op":$op,"reason":"motivo de prueba","arg":$arg})).await
        };
    }
    assert_eq!(call(&app, "POST", "/v1/report", &eco.tok, None, json!({"pid":jug.pid,"reason":"Puntería asistida"})).await.0, 200);
    assert_eq!(call(&app, "POST", "/v1/report", &eco.tok, None, json!({"pid":jug.pid,"reason":"otra vez"})).await.0, 400);
    assert_eq!(op2!("sancionar", json!({"pid":eco.pid,"kind":"expulsion"})).0, 400);
    assert_eq!(op2!("sancionar", json!({"pid":jug.pid,"kind":"suspension","days":3})).0, 200);
    let (s, r) = call(&app, "GET", &p, &jug.tok, None, z.clone()).await;
    assert_eq!((s, &r["need"]), (403, &json!("ban")));
    let log = json!({"email":"kira@ejemplo.test","password":"clave-de-prueba-1"});
    let (s, r) = call(&app, "POST", "/v1/auth/login", "", None, log.clone()).await;
    assert_eq!(s, 403);
    assert!(r["reason"].as_str().unwrap().contains("suspendida"));
    assert_eq!(op2!("levantar", json!({"pid":jug.pid})).0, 200);
    let (s, r) = call(&app, "POST", "/v1/auth/login", "", None, log).await;
    assert_eq!(s, 200);

    // solo lectura
    assert_eq!(op2!("cfg", json!({"corte":{"lectura":true}})).0, 200);
    assert_eq!(call(&app, "PUT", &p, r["token"].as_str().unwrap(), Some(3), doc(&jug.uid, 4, 0, 0, &[], &[], json!([]))).await.0, 503);
    let (_, st) = call(&app, "GET", "/v1/admin/state", &own.tok, None, z).await;
    assert!(st["log"].as_array().unwrap().len() > 15 && st["reports"][0]["state"] == "resuelto" && st["days"].as_array().unwrap().len() == 30);
}
