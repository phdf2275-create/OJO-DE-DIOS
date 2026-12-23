//! API de cuentas de Bullet Storm Royale.
//!   POST /v1/auth/register | login | recover | logout
//!   GET/PUT /v1/accounts/{id}   (contrato de RestAccountStore: If-Match = revisión leída, 409 = documento remoto)
//!   GET /v1/auth/providers, /v1/auth/google/*   (google.rs)    /v1/rooms/*   (rooms.rs)
//!   /v1/live/*   (live.rs)    /v1/admin/*   (admin.rs, El Ojo de Dios)
//!   GET /v1/leaderboard?by=points|wins|kills|damage&limit=50&me=<ID público>    GET /health
pub mod admin;
pub mod doc;
pub mod google;
pub mod live;
pub mod rooms;
pub mod security;
mod tables;

use axum::{
    extract::{ConnectInfo, DefaultBodyLimit, FromRequestParts, Path, Query, Request, State},
    http::{header, request::Parts, HeaderMap, HeaderValue, Method, StatusCode},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use security::{hash, new_code, new_token, new_uid, normalize_code, player_code, token_hash, valid_email, valid_name, valid_password, verify, RateLimit};
use serde::Deserialize;
use serde_json::{json, Value};
use sqlx::{
    postgres::{PgConnectOptions, PgPoolOptions, PgSslMode},
    types::Json as Db,
    PgPool, Row,
};
use std::{
    net::SocketAddr,
    sync::Arc,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tower_http::cors::{AllowOrigin, CorsLayer};

const SESSION_MS: i64 = 30 * 24 * 3600 * 1000;
const MAX_DOC: usize = 2 * 1024 * 1024;
const MAX_TRIES: i32 = 5;
/// Orígenes del juego de escritorio (Tauri) y del servidor de desarrollo.
const ORIGINS: [&str; 5] = ["http://tauri.localhost", "https://tauri.localhost", "tauri://localhost", "http://localhost:5173", "http://127.0.0.1:5173"];

pub struct App {
    db: PgPool,
    limits: RateLimit,
    ip_header: Option<String>,
    rooms: rooms::Rooms,
    google: Option<google::Google>,
    live: live::Live,
    /// Huella de la clave que convierte una cuenta en propietaria del panel.
    owner_key: Option<Vec<u8>>,
    started: i64,
}
type Ctx = State<Arc<App>>;

fn now() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as i64)
}

/// Fuera de este equipo la conexión va siempre cifrada, aunque la cadena no lo pida.
fn options(url: &str) -> Result<PgConnectOptions, Box<dyn std::error::Error>> {
    let o: PgConnectOptions = url.trim().parse().map_err(|_| "DATABASE_URL no es válida: revisa que la contraseña no tenga símbolos sin codificar")?;
    if o.get_port() == 6543 {
        return Err("DATABASE_URL usa el «Transaction pooler» (6543): copia la cadena del «Session pooler» (5432)".into());
    }
    // un nombre sin puntos sólo existe en este equipo o en la red privada de Docker (servidor/docker-compose.yml)
    let local = matches!(o.get_host(), "127.0.0.1" | "::1") || !o.get_host().contains(['.', ':']);
    let weak = matches!(o.get_ssl_mode(), PgSslMode::Disable | PgSslMode::Allow | PgSslMode::Prefer);
    Ok(if weak && !local { o.ssl_mode(PgSslMode::Require) } else { o })
}

/// Conecta y aplica las migraciones pendientes.
pub async fn connect(url: &str) -> Result<PgPool, Box<dyn std::error::Error>> {
    // 5 conexiones: durante un despliegue conviven dos instancias y el pooler gratuito de Supabase admite pocas
    let db = PgPoolOptions::new().max_connections(5).acquire_timeout(Duration::from_secs(10)).connect_with(options(url)?).await?;
    sqlx::migrate!().run(&db).await?;
    sqlx::query("ALTER TABLE _sqlx_migrations ENABLE ROW LEVEL SECURITY").execute(&db).await?;
    Ok(db)
}

pub fn router(db: PgPool, extra_origins: &str, ip_header: Option<String>, google: Option<google::Config>, owner_key: Option<String>) -> Router {
    let origins: Vec<HeaderValue> =
        ORIGINS.into_iter().chain(extra_origins.split(',').map(|s| s.trim().trim_end_matches('/'))).filter(|s| !s.is_empty() && *s != "*").filter_map(|s| s.parse().ok()).collect();
    let cors = CorsLayer::new()
        .allow_origin(AllowOrigin::list(origins))
        .allow_methods([Method::GET, Method::POST, Method::PUT])
        .allow_headers([header::AUTHORIZATION, header::CONTENT_TYPE, header::IF_MATCH])
        .max_age(Duration::from_secs(3600));
    let app = Arc::new(App { db, limits: RateLimit::default(), ip_header, rooms: Default::default(), google: google.map(google::Google::new), live: Default::default(), owner_key: owner_key.filter(|k| k.len() >= 16).map(|k| token_hash(&k)), started: now() });
    Router::new()
        .route("/v1/auth/register", post(register))
        .route("/v1/auth/login", post(login))
        .route("/v1/auth/recover", post(recover))
        .route("/v1/auth/providers", get(google::providers))
        .route("/v1/auth/google/start", get(google::start))
        .route("/v1/auth/google/callback", get(google::callback))
        .route("/v1/auth/google/finish", post(google::finish))
        .route("/v1/rooms", get(rooms::list).post(rooms::create))
        .route("/v1/rooms/join", post(rooms::join))
        .route("/v1/rooms/{id}/{what}", post(rooms::act))
        .route("/v1/live/me", post(live::me))
        .route("/v1/codes", post(live::redeem))
        .route("/v1/report", post(live::report))
        .route("/v1/admin/claim", post(admin::claim))
        .layer(DefaultBodyLimit::max(8 * 1024))
        .route("/v1/live", get(live::public))
        .route("/v1/live/match", post(live::telemetry).layer(DefaultBodyLimit::max(128 * 1024)))
        .route("/v1/admin/state", get(admin::state))
        .route("/v1/admin/accounts", get(admin::accounts))
        .route("/v1/admin/online", get(admin::online_now))
        .route("/v1/admin/db", get(tables::list))
        .route("/v1/admin/db/{table}", get(tables::rows))
        .route("/v1/admin/pulse", get(admin::pulse))
        .route("/v1/admin/match/{id}", get(admin::watch))
        .route("/v1/admin/do", post(admin::act).layer(DefaultBodyLimit::max(256 * 1024)))
        .route("/v1/auth/logout", post(logout))
        .route("/v1/accounts/{id}", get(load).put(save).layer(DefaultBodyLimit::max(MAX_DOC)))
        .route("/v1/leaderboard", get(leaderboard))
        .layer(middleware::from_fn_with_state(app.clone(), limit))
        .route("/health", get(health))
        .layer(cors)
        .with_state(app)
}

/* ---------------- errores y límites ---------------- */
pub struct Fail(StatusCode, Value);
fn fail(code: StatusCode, reason: &str) -> Fail {
    Fail(code, json!({ "ok": false, "reason": reason }))
}
fn bad(reason: &str) -> Fail {
    fail(StatusCode::BAD_REQUEST, reason)
}
impl IntoResponse for Fail {
    fn into_response(self) -> Response {
        (self.0, Json(self.1)).into_response()
    }
}
impl From<sqlx::Error> for Fail {
    fn from(e: sqlx::Error) -> Self {
        eprintln!("[db] {e}");
        fail(StatusCode::SERVICE_UNAVAILABLE, "El servidor no puede acceder a los datos ahora mismo. Inténtalo en un momento.")
    }
}
type Res<T = Json<Value>> = Result<T, Fail>;

async fn limit(State(app): Ctx, req: Request, next: Next) -> Response {
    // detrás de un proxy sólo es fiable la última IP de la cabecera: la añade el propio proxy
    let forwarded = app.ip_header.as_deref().and_then(|h| req.headers().get(h)).and_then(|v| v.to_str().ok()).and_then(|v| v.rsplit(',').next()).map(|s| s.trim().to_owned());
    let peer = req.extensions().get::<ConnectInfo<SocketAddr>>().map(|c| c.0.ip().to_string());
    let ip = forwarded.or(peer).unwrap_or_default();
    let (kind, max) = if req.uri().path().starts_with("/v1/auth/") { ("auth", 20) } else { ("api", 240) };
    if app.limits.allow(format!("{kind}|{ip}"), max) {
        next.run(req).await
    } else {
        fail(StatusCode::TOO_MANY_REQUESTS, "Demasiadas peticiones. Espera un minuto.").into_response()
    }
}
async fn health(State(app): Ctx) -> Res {
    sqlx::query("SELECT 1").execute(&app.db).await?;
    Ok(Json(json!({ "ok": true })))
}

/* ---------------- sesión ---------------- */
pub struct Session {
    uid: String,
    name: String,
    public_id: String,
    token: Vec<u8>,
    expires: i64,
}
impl FromRequestParts<Arc<App>> for Session {
    type Rejection = Fail;
    async fn from_request_parts(p: &mut Parts, app: &Arc<App>) -> Result<Self, Fail> {
        let denied = || fail(StatusCode::UNAUTHORIZED, "La sesión ha caducado. Vuelve a entrar.");
        let raw = p.headers.get(header::AUTHORIZATION).and_then(|h| h.to_str().ok()).and_then(|h| h.strip_prefix("Bearer ")).ok_or_else(denied)?;
        let token = token_hash(raw);
        let r = sqlx::query(
            "SELECT s.account_id, s.expires_at, a.public_id, a.name, EXISTS (SELECT 1 FROM sanctions x WHERE x.account_id = a.id AND x.lifted_at IS NULL AND x.kind IN ('suspension', 'expulsion') \
             AND (x.until IS NULL OR x.until > $2)) FROM sessions s JOIN accounts a ON a.id = s.account_id \
             WHERE s.token_hash = $1 AND s.expires_at > $2",
        )
        .bind(&token)
        .bind(now())
        .fetch_optional(&app.db)
        .await?
        .ok_or_else(denied)?;
        if r.get::<bool, _>(4) {
            // con el motivo: el juego lo enseña y cierra la sesión
            live::allow_entry(&app.db, r.get(0)).await?;
        }
        Ok(Session { uid: r.get(0), expires: r.get(1), public_id: r.get(2), name: r.get(3), token })
    }
}
async fn open_session(db: &PgPool, uid: &str) -> Result<String, sqlx::Error> {
    let t = new_token();
    sqlx::query("DELETE FROM sessions WHERE expires_at < $1").bind(now()).execute(db).await?;
    sqlx::query("INSERT INTO sessions (token_hash, account_id, expires_at) VALUES ($1, $2, $3)").bind(token_hash(&t)).bind(uid).bind(now() + SESSION_MS).execute(db).await?;
    Ok(t)
}
async fn read_doc(db: &PgPool, uid: &str) -> Result<Option<Value>, sqlx::Error> {
    let row = sqlx::query("SELECT doc FROM account_docs WHERE account_id = $1").bind(uid).fetch_optional(db).await?;
    Ok(row.map(|r| r.get::<Db<Value>, _>(0).0))
}

/* ---------------- cuentas ---------------- */
#[derive(Deserialize)]
struct Register {
    name: String,
    email: String,
    password: String,
}
async fn register(State(app): Ctx, Json(b): Json<Register>) -> Res {
    let (email, name) = (b.email.trim().to_lowercase(), b.name.trim().to_owned());
    if !valid_email(&email) {
        return Err(bad("Ese correo no parece válido."));
    }
    if !valid_name(&name) {
        return Err(bad("El nombre debe tener de 3 a 16 letras, números, - o _."));
    }
    if !valid_password(&b.password) {
        return Err(bad("La contraseña debe tener al menos 8 caracteres."));
    }
    let taken = || fail(StatusCode::CONFLICT, "Ya existe una cuenta con ese correo.");
    let (a, code) = new_account(&app, &email, &name, Some(b.password), None).await?.ok_or_else(taken)?;
    enter(&app, a, Some(code)).await
}
/// Crea la cuenta y su código de recuperación. `None` si el correo ya está en uso.
/// Sin contraseña (Google) sólo se entra con Google o poniendo una con el código de recuperación.
async fn new_account(app: &App, email: &str, name: &str, password: Option<String>, google: Option<&str>) -> Result<Option<(Account, String)>, Fail> {
    if sqlx::query("SELECT 1 FROM accounts WHERE email = $1").bind(email).fetch_optional(&app.db).await?.is_some() {
        return Ok(None);
    }
    let (uid, code) = (new_uid(), new_code());
    let pass = match password {
        Some(p) => hash(p).await,
        None => "!".into(), // no es un hash: ninguna contraseña lo cumple
    };
    let (pid, recovery) = (player_code(&uid), hash(code.clone()).await);
    let done = sqlx::query("INSERT INTO accounts (id, email, name, public_id, pass_hash, recovery_hash, created_at, google_sub) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING")
        .bind(&uid)
        .bind(email)
        .bind(name)
        .bind(&pid)
        .bind(pass)
        .bind(recovery)
        .bind(now())
        .bind(google)
        .execute(&app.db)
        .await?;
    Ok((done.rows_affected() > 0).then(|| (Account { id: uid, name: name.to_owned(), pid }, code)))
}

struct Account {
    id: String,
    name: String,
    pid: String,
}
/// Comprueba contraseña o código con bloqueo progresivo por cuenta: 5 fallos → 30 s, 60 s… hasta 15 min.
async fn check(app: &App, email: &str, secret: String, column: &str, wrong: &str) -> Result<Account, Fail> {
    let row = sqlx::query("SELECT id, name, public_id, pass_hash, recovery_hash, locked_until FROM accounts WHERE email = $1").bind(email.trim().to_lowercase()).fetch_optional(&app.db).await?;
    let left = row.as_ref().map_or(0, |r| r.get::<i64, _>("locked_until") - now());
    if left > 0 {
        let s = left / 1000 + 1;
        let reason = format!("Cuenta bloqueada por intentos fallidos. Espera {s} s.");
        return Err(Fail(StatusCode::TOO_MANY_REQUESTS, json!({ "ok": false, "reason": reason, "retryAfter": s })));
    }
    let good = verify(secret, row.as_ref().map(|r| r.get(column))).await;
    let Some(r) = row else { return Err(fail(StatusCode::UNAUTHORIZED, wrong)) };
    let id: String = r.get("id");
    if !good {
        sqlx::query(
            "UPDATE accounts SET \
               locked_until = CASE WHEN fails + 1 >= $2 THEN $3 + LEAST(900000, 30000 * (1 << LEAST(lock_level, 5))) ELSE locked_until END, \
               lock_level = CASE WHEN fails + 1 >= $2 THEN lock_level + 1 ELSE lock_level END, \
               fails = CASE WHEN fails + 1 >= $2 THEN 0 ELSE fails + 1 END WHERE id = $1",
        )
        .bind(&id)
        .bind(MAX_TRIES)
        .bind(now())
        .execute(&app.db)
        .await?;
        return Err(fail(StatusCode::UNAUTHORIZED, wrong));
    }
    sqlx::query("UPDATE accounts SET fails = 0, lock_level = 0, locked_until = 0 WHERE id = $1").bind(&id).execute(&app.db).await?;
    Ok(Account { id, name: r.get("name"), pid: r.get("public_id") })
}
async fn enter(app: &App, a: Account, code: Option<String>) -> Res {
    live::allow_entry(&app.db, &a.id).await?;
    let (token, doc) = (open_session(&app.db, &a.id).await?, read_doc(&app.db, &a.id).await?);
    Ok(Json(json!({ "ok": true, "uid": a.id, "name": a.name, "pid": a.pid, "code": code, "token": token, "doc": doc })))
}

#[derive(Deserialize)]
struct Login {
    email: String,
    password: String,
}
async fn login(State(app): Ctx, Json(b): Json<Login>) -> Res {
    let a = check(&app, &b.email, b.password, "pass_hash", "Correo o contraseña incorrectos.").await?;
    enter(&app, a, None).await
}

#[derive(Deserialize)]
struct Recover {
    email: String,
    code: String,
    password: String,
}
/// Cambia la contraseña con el código, que se renueva, y cierra todas las sesiones abiertas.
async fn recover(State(app): Ctx, Json(b): Json<Recover>) -> Res {
    if !valid_password(&b.password) {
        return Err(bad("La contraseña debe tener al menos 8 caracteres."));
    }
    let a = check(&app, &b.email, normalize_code(&b.code), "recovery_hash", "Ese código no coincide con la cuenta.").await?;
    let code = new_code();
    let (pass, recovery) = (hash(b.password).await, hash(code.clone()).await);
    let mut tx = app.db.begin().await?;
    sqlx::query("UPDATE accounts SET pass_hash = $2, recovery_hash = $3 WHERE id = $1").bind(&a.id).bind(pass).bind(recovery).execute(&mut *tx).await?;
    sqlx::query("DELETE FROM sessions WHERE account_id = $1").bind(&a.id).execute(&mut *tx).await?;
    tx.commit().await?;
    enter(&app, a, Some(code)).await
}
async fn logout(State(app): Ctx, s: Session) -> Res {
    sqlx::query("DELETE FROM sessions WHERE token_hash = $1").bind(s.token).execute(&app.db).await?;
    Ok(Json(json!({ "ok": true })))
}

/* ---------------- documento de la cuenta ---------------- */
fn own(s: &Session, id: &str) -> Result<(), Fail> {
    if s.uid == id {
        Ok(())
    } else {
        Err(fail(StatusCode::FORBIDDEN, "Esa cuenta no es tuya."))
    }
}
async fn load(State(app): Ctx, s: Session, Path(id): Path<String>) -> Res {
    own(&s, &id)?;
    if s.expires - now() < SESSION_MS / 2 {
        // jugar mantiene viva la sesión
        sqlx::query("UPDATE sessions SET expires_at = $2 WHERE token_hash = $1").bind(&s.token).bind(now() + SESSION_MS).execute(&app.db).await?;
    }
    read_doc(&app.db, &id).await?.map(Json).ok_or_else(|| fail(StatusCode::NOT_FOUND, "Cuenta sin datos guardados."))
}
async fn save(State(app): Ctx, s: Session, Path(id): Path<String>, h: HeaderMap, Json(mut doc): Json<Value>) -> Res {
    own(&s, &id)?;
    let sum = doc::validate(&mut doc, &id, &s.public_id).map_err(bad)?;
    let expected: Option<i64> = match h.get(header::IF_MATCH) {
        None => None,
        Some(v) => Some(v.to_str().ok().and_then(|v| v.trim_matches('"').parse().ok()).ok_or_else(|| bad("If-Match no válido"))?),
    };
    if live::switch(&app, "lectura").await? {
        return Err(fail(StatusCode::SERVICE_UNAVAILABLE, "La nube está en solo lectura por mantenimiento. Tu progreso sigue en este equipo."));
    }
    let before = read_doc(&app.db, &id).await?;
    let sql = if expected.is_some() {
        "UPDATE account_docs SET rev=$2, doc=$3::json, rank_points=$4, wins=$5, kills=$6, matches=$7, updated_at=$8, damage=$10, deaths=$11, tier=$12, div=$13, level=$14 \
         WHERE account_id=$1 AND rev=$9 AND $2 > rev"
    } else {
        "INSERT INTO account_docs (account_id, rev, doc, rank_points, wins, kills, matches, updated_at, damage, deaths, tier, div, level) \
         SELECT $1,$2,$3::json,$4,$5,$6,$7,$8,$10,$11,$12,$13,$14 WHERE $9::bigint IS NULL ON CONFLICT DO NOTHING"
    };
    let n = sqlx::query(sql)
        .bind(&id)
        .bind(sum.rev)
        .bind(doc.to_string()) // como texto: sqlx enviaría JSONB, que reordena las claves
        .bind(sum.rank_points)
        .bind(sum.wins)
        .bind(sum.kills)
        .bind(sum.matches)
        .bind(now())
        .bind(expected)
        .bind(sum.damage)
        .bind(sum.deaths)
        .bind(&sum.tier)
        .bind(sum.div)
        .bind(sum.level)
        .execute(&app.db)
        .await?
        .rows_affected();
    if n == 0 {
        return Err(match read_doc(&app.db, &id).await? {
            Some(remote) => Fail(StatusCode::CONFLICT, remote),
            None => fail(StatusCode::NOT_FOUND, "Cuenta sin datos guardados."),
        });
    }
    if let Some(old) = before {
        // el libro de movimientos no debe impedir que el jugador guarde
        if let Err(e) = live::track(&app, &id, &old, &doc).await {
            eprintln!("[libro] {e}");
        }
    }
    Ok(Json(json!({ "ok": true, "rev": sum.rev })))
}

/* ---------------- clasificación ---------------- */
#[derive(Deserialize)]
struct Board {
    by: Option<String>,
    limit: Option<i64>,
    /// ID público del que pregunta: añade su puesto aunque no esté entre los primeros.
    me: Option<String>,
}
async fn leaderboard(State(app): Ctx, Query(q): Query<Board>) -> Res {
    let col = match q.by.as_deref() {
        None | Some("points") => "rank_points",
        Some("wins") => "wins",
        Some("kills") => "kills",
        Some("damage") => "damage",
        _ => return Err(bad("Clasificación desconocida")),
    };
    let sql = format!(
        "SELECT a.name, a.public_id, d.{col} AS value, d.tier, d.div, d.level, d.kills, d.deaths, rank() OVER (ORDER BY d.{col} DESC) AS pos FROM account_docs d JOIN accounts a ON a.id = d.account_id \
         WHERE d.{col} > 0 ORDER BY pos, a.created_at LIMIT $1"
    );
    let entry = |r: &sqlx::postgres::PgRow| {
        let (kills, deaths): (i64, i64) = (r.get("kills"), r.get("deaths"));
        json!({ "pos": r.get::<i64, _>("pos"), "name": r.get::<String, _>("name"), "publicId": r.get::<String, _>("public_id"), "value": r.get::<i64, _>("value"),
            "tier": r.get::<String, _>("tier"), "div": r.get::<i64, _>("div"), "level": r.get::<i64, _>("level"), "kd": kills as f64 / deaths.max(1) as f64 })
    };
    let mine = match q.me {
        None => None,
        Some(id) => {
            let sql = format!(
                "SELECT d.{col}, (SELECT count(*) + 1 FROM account_docs x WHERE x.{col} > d.{col}) FROM account_docs d \
                 JOIN accounts a ON a.id = d.account_id WHERE a.public_id = $1"
            );
            sqlx::query(&sql).bind(id).fetch_optional(&app.db).await?.map(|r| json!({ "value": r.get::<i64, _>(0), "pos": r.get::<i64, _>(1) }))
        }
    };
    let rows = sqlx::query(&sql).bind(q.limit.unwrap_or(50).clamp(1, 100)).fetch_all(&app.db).await?;
    Ok(Json(json!({ "entries": rows.iter().map(entry).collect::<Vec<_>>(), "me": mine })))
}
