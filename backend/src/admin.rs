//! El Ojo de Dios: el panel de administración (frontend/assets/static/ojo).
//!   POST /v1/admin/claim    convierte tu cuenta en propietaria con la clave ADMIN_CLAVE del servidor
//!   GET  /v1/admin/state    todo lo que enseña el panel · /accounts?q= busca cuentas · /pulse lo que cambia cada segundo
//!   GET  /v1/admin/match/{id}?from=n   cuadros de una partida en curso
//!   POST /v1/admin/do       única puerta de cambios: comprueba el permiso, lo aplica y lo anota en la auditoría
use crate::{bad, fail, live, now, rooms, security::token_hash, App, Ctx, Fail, Res, Session};
use axum::{
    extract::{FromRequestParts, Path, Query, State},
    http::{request::Parts, StatusCode},
    Json,
};
use live::DAY;
use serde::Deserialize;
use serde_json::{json, Value};
use sqlx::{postgres::PgRow, types::Json as Db, PgPool, Row};
use std::sync::Arc;

const ROLES: [&str; 5] = ["PROPIETARIO", "SUPERADMIN", "ECONOMÍA", "MODERADOR", "OBSERVADOR"];
/// A partir de aquí hace falta que lo apruebe otra persona.
const MAX_COINS: i64 = 5000;
const MAX_GOLD: i64 = 1_000_000;

fn can(role: &str, perm: &str) -> bool {
    match role {
        "PROPIETARIO" => true,
        "SUPERADMIN" => perm != "admins",
        "ECONOMÍA" => ["economia", "contenido", "aprobar"].contains(&perm),
        "MODERADOR" => ["sala", "moderar"].contains(&perm),
        _ => false,
    }
}
/// Permiso que pide cada sección de la configuración en vivo.
fn section_perm(k: &str) -> Option<&'static str> {
    Some(match k {
        "arma" | "f" | "o" | "prueba" | "rev" | "revs" | "mm" => "ajustes",
        "items" | "eco" | "eventos" | "temporada" | "aviso" => "contenido",
        "corte" | "itemCrash" | "colas" => "emergencia",
        "mant" => "infra",
        _ => return None,
    })
}

pub struct Admin {
    uid: String,
    name: String,
    role: String,
}
impl Admin {
    pub fn need(&self, perm: &str) -> Result<(), Fail> {
        if can(&self.role, perm) {
            Ok(())
        } else {
            Err(fail(StatusCode::FORBIDDEN, &format!("Tu rol {} no permite hacer eso.", self.role)))
        }
    }
}
impl FromRequestParts<Arc<App>> for Admin {
    type Rejection = Fail;
    async fn from_request_parts(p: &mut Parts, app: &Arc<App>) -> Result<Self, Fail> {
        let s = Session::from_request_parts(p, app).await?;
        let r = sqlx::query("SELECT role FROM admins WHERE account_id = $1 AND active").bind(&s.uid).fetch_optional(&app.db).await?;
        let r = r.ok_or_else(|| Fail(StatusCode::FORBIDDEN, json!({ "ok": false, "need": "admin", "reason": "Esta cuenta no administra el juego." })))?;
        Ok(Admin { uid: s.uid, name: s.name, role: r.get(0) })
    }
}

#[derive(Deserialize)]
pub struct Claim {
    key: String,
}
pub async fn claim(State(app): Ctx, s: Session, Json(b): Json<Claim>) -> Res {
    if !app.limits.allow(format!("claim|{}", s.uid), 5) {
        return Err(fail(StatusCode::TOO_MANY_REQUESTS, "Demasiados intentos. Espera un minuto."));
    }
    let key = app.owner_key.as_ref().ok_or_else(|| fail(StatusCode::NOT_FOUND, "El servidor no tiene ADMIN_CLAVE: vuelve a ejecutar la instalación."))?;
    // se comparan huellas: el tiempo de respuesta no revela la clave
    if token_hash(b.key.trim()) != *key {
        return Err(fail(StatusCode::FORBIDDEN, "La clave no es correcta."));
    }
    sqlx::query("INSERT INTO admins (account_id, role, active, added_at) VALUES ($1, 'PROPIETARIO', TRUE, $2) ON CONFLICT (account_id) DO UPDATE SET role = 'PROPIETARIO', active = TRUE")
        .bind(&s.uid)
        .bind(now())
        .execute(&app.db)
        .await?;
    log(&app.db, &s.uid, &s.name, "admins", "Entró como propietario con la clave del servidor", "").await?;
    Ok(Json(json!({ "ok": true })))
}
async fn log(db: &PgPool, uid: &str, name: &str, area: &str, what: &str, reason: &str) -> Result<(), sqlx::Error> {
    sqlx::query("INSERT INTO admin_log (at, account, name, area, what, reason) VALUES ($1,$2,$3,$4,$5,$6)").bind(now()).bind(uid).bind(name).bind(area).bind(what).bind(reason).execute(db).await?;
    Ok(())
}

/* ---------------- lectura ---------------- */
const ACCOUNT: &str = "SELECT a.id, a.public_id, a.name, a.google_sub IS NOT NULL AS google, a.created_at, a.last_seen, a.eco_blocked, a.admin_note, d.matches, d.wins, d.kills, d.deaths, d.damage, d.rank_points, d.tier, d.div, d.level, \
    d.doc #> '{profile,data,wallet}' AS wallet, d.doc #> '{profile,data,inventory}' AS inv, d.doc #> '{profile,data,armory}' AS arm, d.doc #> '{profile,data,loadout}' AS loadout, \
    COALESCE((SELECT sum(g.coins) FROM grants g WHERE g.account_id = a.id AND g.kind = 'orden' AND g.state = 'pendiente'), 0)::bigint AS wait_coins, \
    COALESCE((SELECT sum(g.gold) FROM grants g WHERE g.account_id = a.id AND g.kind = 'orden' AND g.state = 'pendiente'), 0)::bigint AS wait_gold \
    FROM accounts a LEFT JOIN account_docs d ON d.account_id = a.id";
fn account(r: &PgRow) -> Value {
    let j = |k: &str| r.try_get::<Option<Db<Value>>, _>(k).ok().flatten().map(|v| v.0).unwrap_or(Value::Null);
    let n = |k: &str| r.try_get::<Option<i64>, _>(k).ok().flatten().unwrap_or(0);
    let mut arm = j("arm");
    if let Some(o) = arm.as_object_mut() {
        o.retain(|k, _| ["skins", "parts", "sel"].contains(&k.as_str()));
    }
    json!({ "pid": r.get::<String, _>("public_id"), "name": r.get::<String, _>("name"), "google": r.get::<bool, _>("google"), "created": n("created_at"), "seen": n("last_seen"),
        "blocked": r.get::<bool, _>("eco_blocked"), "note": r.get::<String, _>("admin_note"), "matches": n("matches"), "wins": n("wins"), "kills": n("kills"), "deaths": n("deaths"), "damage": n("damage"),
        "points": n("rank_points"), "tier": r.get::<Option<String>, _>("tier"), "div": n("div"), "level": n("level"), "wallet": j("wallet"), "inv": j("inv"), "arm": arm, "loadout": j("loadout"),
        "wait": [n("wait_coins"), n("wait_gold")] })
}
#[derive(Deserialize)]
pub struct Find {
    #[serde(default)]
    q: String,
}
pub async fn accounts(State(app): Ctx, _a: Admin, Query(f): Query<Find>) -> Res {
    let q = f.q.trim().replace(['%', '_', '\\'], "");
    let rows = sqlx::query(&format!("{ACCOUNT} WHERE a.name ILIKE $1 OR a.public_id ILIKE $1 ORDER BY a.last_seen DESC LIMIT 40")).bind(format!("%{q}%")).fetch_all(&app.db).await?;
    Ok(Json(json!({ "accounts": rows.iter().map(account).collect::<Vec<_>>() })))
}
pub async fn online_now(State(app): Ctx, _a: Admin) -> Res {
    let rows = sqlx::query(&format!("{ACCOUNT} WHERE a.last_seen > $1 ORDER BY a.last_seen DESC LIMIT 300")).bind(now() - live::ONLINE_MS).fetch_all(&app.db).await?;
    Ok(Json(json!({ "now": now(), "accounts": rows.iter().map(account).collect::<Vec<_>>() })))
}
fn matches(app: &App) -> Vec<Value> {
    let m = app.live.matches.lock();
    let mut v: Vec<_> = m.iter().map(|(id, x)| x.summary(id)).collect();
    v.sort_by_key(|x| x["started"].as_i64());
    v
}
/// Un número que cambia cuando hay algo nuevo que cargar.
async fn stamp(db: &PgPool) -> Result<String, sqlx::Error> {
    let r = sqlx::query("SELECT (SELECT COALESCE(max(id),0) FROM admin_log), (SELECT COALESCE(max(id),0) FROM ledger), (SELECT COALESCE(max(id),0) FROM reports), (SELECT count(*) FROM accounts)").fetch_one(db).await?;
    Ok(format!("{}.{}.{}.{}", r.get::<i64, _>(0), r.get::<i64, _>(1), r.get::<i64, _>(2), r.get::<i64, _>(3)))
}
async fn online(db: &PgPool) -> Result<i64, sqlx::Error> {
    Ok(sqlx::query("SELECT count(*) FROM accounts WHERE last_seen > $1").bind(now() - live::ONLINE_MS).fetch_one(db).await?.get(0))
}
fn proc_num(file: &str, key: &str) -> f64 {
    let t = std::fs::read_to_string(file).unwrap_or_default();
    t.lines().find(|l| l.starts_with(key)).and_then(|l| l[key.len()..].split_whitespace().next()).and_then(|x| x.parse().ok()).unwrap_or(0.0)
}
async fn server(app: &App) -> Result<Value, sqlx::Error> {
    let t = std::time::Instant::now();
    let size: i64 = sqlx::query("SELECT pg_database_size(current_database())").fetch_one(&app.db).await?.get(0);
    let db_ms = t.elapsed().as_secs_f64() * 1000.0;
    let cores = std::thread::available_parallelism().map_or(1, |n| n.get()) as f64;
    let (total, free) = (proc_num("/proc/meminfo", "MemTotal:"), proc_num("/proc/meminfo", "MemAvailable:"));
    Ok(json!({ "cpu": (proc_num("/proc/loadavg", "") / cores * 100.0).min(100.0), "cores": cores, "ram": if total > 0.0 { (1.0 - free / total) * 100.0 } else { 0.0 }, "ramGb": total / 1_048_576.0,
        "dbMb": size as f64 / 1_048_576.0, "dbMs": db_ms, "up": now() - app.started, "version": env!("CARGO_PKG_VERSION"), "google": app.google.is_some() }))
}
pub async fn pulse(State(app): Ctx, _a: Admin) -> Res {
    let (st, on, sv) = tokio::join!(stamp(&app.db), online(&app.db), server(&app));
    Ok(Json(json!({ "stamp": st?, "online": on?, "matches": matches(&app), "rooms": rooms::admin_list(&app.rooms), "server": sv?, "rev": live::config(&app).await?.0 })))
}
macro_rules! rows {
    ($app:expr, $sql:expr, $f:expr) => {
        sqlx::query($sql).fetch_all(&$app.db).await?.iter().map($f).collect::<Vec<Value>>()
    };
}
pub async fn state(State(app): Ctx, a: Admin) -> Res {
    let i = |r: &PgRow, k: &str| r.get::<i64, _>(k);
    let s = |r: &PgRow, k: &str| r.get::<String, _>(k);
    let o = |r: &PgRow, k: &str| r.get::<Option<i64>, _>(k);
    let today = (now() / DAY) as i32;
    let st = stamp(&app.db).await?;
    let (rev, cfg) = live::config(&app).await?;
    let accounts = rows!(app, &format!("{ACCOUNT} ORDER BY a.last_seen DESC, a.created_at DESC LIMIT 300"), account);
    let ledger = rows!(app, "SELECT l.*, a.public_id, a.name FROM ledger l JOIN accounts a ON a.id = l.account_id ORDER BY l.id DESC LIMIT 800", |r| json!({
        "id": i(r, "id"), "at": i(r, "at"), "pid": s(r, "public_id"), "name": s(r, "name"), "kind": s(r, "kind"), "coins": i(r, "coins"), "gold": i(r, "gold"), "items": r.get::<Vec<String>, _>("items"), "state": s(r, "state") }));
    let grants = rows!(app, "SELECT g.*, a.public_id FROM grants g JOIN accounts a ON a.id = g.account_id ORDER BY g.id DESC LIMIT 1500", |r| json!({
        "id": i(r, "id"), "pid": s(r, "public_id"), "batch": s(r, "batch"), "kind": s(r, "kind"), "title": s(r, "title"), "coins": i(r, "coins"), "gold": i(r, "gold"), "add": r.get::<Option<String>, _>("item_add"), "del": r.get::<Option<String>, _>("item_del"),
        "at": i(r, "at"), "exp": i(r, "expires"), "state": s(r, "state") }));
    let batches = rows!(app, "SELECT batch, min(title) AS title, min(segment) AS segment, max(coins) AS coins, max(gold) AS gold, min(item_add) AS item, min(at) AS at, count(*) AS n, count(*) FILTER (WHERE state = 'entregado') AS done FROM grants WHERE batch LIKE 'envio:%' GROUP BY batch ORDER BY min(at) DESC LIMIT 60", |r| json!({
        "id": s(r, "batch"), "title": s(r, "title"), "segment": s(r, "segment"), "coins": i(r, "coins"), "gold": i(r, "gold"), "add": r.get::<Option<String>, _>("item"), "at": i(r, "at"), "n": i(r, "n"), "done": i(r, "done") }));
    let sanctions = rows!(app, "SELECT x.*, a.public_id FROM sanctions x JOIN accounts a ON a.id = x.account_id ORDER BY x.id DESC LIMIT 500", |r| json!({
        "id": i(r, "id"), "pid": s(r, "public_id"), "at": i(r, "at"), "kind": s(r, "kind"), "until": o(r, "until"), "reason": s(r, "reason"), "by": s(r, "by_name"), "lifted": o(r, "lifted_at") }));
    let reports = rows!(app, "SELECT r.*, t.public_id AS tpid, b.public_id AS bpid, b.name AS bname FROM reports r JOIN accounts t ON t.id = r.target JOIN accounts b ON b.id = r.author ORDER BY r.id DESC LIMIT 300", |r| json!({
        "id": i(r, "id"), "at": i(r, "at"), "target": s(r, "tpid"), "by": s(r, "bpid"), "byName": s(r, "bname"), "reason": s(r, "reason"), "state": s(r, "state") }));
    let approvals = rows!(app, "SELECT p.*, t.public_id AS tpid, t.name AS tname, b.public_id AS bpid, b.name AS bname FROM approvals p JOIN accounts t ON t.id = p.account_id JOIN accounts b ON b.id = p.author ORDER BY p.id DESC", |r| json!({
        "id": i(r, "id"), "at": i(r, "at"), "pid": s(r, "tpid"), "name": s(r, "tname"), "by": s(r, "bpid"), "byName": s(r, "bname"), "coins": i(r, "coins"), "gold": i(r, "gold"), "reason": s(r, "reason") }));
    let codes = rows!(app, "SELECT * FROM codes ORDER BY expires DESC LIMIT 200", |r| json!({
        "code": s(r, "code"), "coins": i(r, "coins"), "gold": i(r, "gold"), "uses": r.get::<i32, _>("uses"), "max": r.get::<i32, _>("max"), "exp": i(r, "expires"), "on": r.get::<bool, _>("active") }));
    let admins = rows!(app, "SELECT m.*, a.public_id, a.name, a.last_seen FROM admins m JOIN accounts a ON a.id = m.account_id ORDER BY m.added_at", |r| json!({
        "pid": s(r, "public_id"), "name": s(r, "name"), "role": s(r, "role"), "on": r.get::<bool, _>("active"), "seen": i(r, "last_seen"), "me": s(r, "account_id") == a.uid }));
    let logs = rows!(app, "SELECT * FROM admin_log ORDER BY id DESC LIMIT 600", |r| json!({ "at": i(r, "at"), "name": s(r, "name"), "area": s(r, "area"), "what": s(r, "what"), "reason": s(r, "reason") }));
    let weapons = rows!(app, "SELECT * FROM weapon_stats", |r| json!([s(r, "weapon"), i(r, "uses"), i(r, "wins")]));
    let pulses = rows!(app, "SELECT * FROM (SELECT * FROM pulse ORDER BY at DESC LIMIT 160) p ORDER BY at", |r| json!([i(r, "at"), r.get::<i32, _>("online"), r.get::<i32, _>("matches")]));
    let days: Vec<Value> = sqlx::query(
        "SELECT g::int AS day, (SELECT count(*) FROM activity x WHERE x.day = g) AS users, COALESCE((SELECT matches FROM daily x WHERE x.day = g), 0) AS matches, \
         (SELECT count(*) FROM accounts a WHERE a.created_at / 86400000 = g) AS fresh, \
         COALESCE((SELECT -sum(l.coins) FROM ledger l WHERE l.at / 86400000 = g AND l.coins < 0), 0)::bigint AS spent FROM generate_series($1::int - 29, $1::int) g ORDER BY g",
    )
    .bind(today)
    .fetch_all(&app.db)
    .await?
    .iter()
    .map(|r| json!({ "day": r.get::<i32, _>("day"), "users": i(r, "users"), "matches": i(r, "matches"), "fresh": i(r, "fresh"), "spent": i(r, "spent") }))
    .collect();
    // de las cuentas creadas hace n semanas, cuántas volvieron el día 1, 3, 7, 14 y 30
    let retention: Vec<Value> = sqlx::query(
        "SELECT w::int AS week, count(a.id) AS n, count(a.id) FILTER (WHERE EXISTS (SELECT 1 FROM activity x WHERE x.account_id = a.id AND x.day = a.created_at/86400000 + 1)) AS d1, \
         count(a.id) FILTER (WHERE EXISTS (SELECT 1 FROM activity x WHERE x.account_id = a.id AND x.day = a.created_at/86400000 + 3)) AS d3, \
         count(a.id) FILTER (WHERE EXISTS (SELECT 1 FROM activity x WHERE x.account_id = a.id AND x.day = a.created_at/86400000 + 7)) AS d7, \
         count(a.id) FILTER (WHERE EXISTS (SELECT 1 FROM activity x WHERE x.account_id = a.id AND x.day = a.created_at/86400000 + 14)) AS d14, \
         count(a.id) FILTER (WHERE EXISTS (SELECT 1 FROM activity x WHERE x.account_id = a.id AND x.day = a.created_at/86400000 + 30)) AS d30 \
         FROM generate_series(1, 5) w LEFT JOIN accounts a ON ($1::bigint - a.created_at/86400000) BETWEEN w*7 AND w*7+6 GROUP BY w ORDER BY w DESC",
    )
    .bind(today as i64)
    .fetch_all(&app.db)
    .await?
    .iter()
    .map(|r| json!([r.get::<i32, _>("week"), i(r, "n"), i(r, "d1"), i(r, "d3"), i(r, "d7"), i(r, "d14"), i(r, "d30")]))
    .collect();
    let total: i64 = sqlx::query("SELECT count(*) FROM accounts").fetch_one(&app.db).await?.get(0);
    Ok(Json(json!({ "stamp": st, "now": now(), "role": a.role, "name": a.name, "rev": rev, "cfg": cfg, "accounts": accounts, "total": total, "online": online(&app.db).await?, "ledger": ledger, "grants": grants, "batches": batches,
        "sanctions": sanctions, "reports": reports, "approvals": approvals, "codes": codes, "admins": admins, "log": logs, "weapons": weapons, "pulses": pulses, "days": days, "retention": retention,
        "matches": matches(&app), "rooms": rooms::admin_list(&app.rooms), "server": server(&app).await? })))
}
#[derive(Deserialize)]
pub struct From {
    #[serde(default)]
    from: i64,
}
pub async fn watch(State(app): Ctx, _a: Admin, Path(id): Path<String>, Query(f): Query<From>) -> Res {
    let mut all = app.live.matches.lock();
    let m = all.get_mut(&id).ok_or_else(|| fail(StatusCode::NOT_FOUND, "Esa partida ya terminó."))?;
    m.watched = now();
    let frames: Vec<_> = m.frames.iter().filter(|x| x.0 > f.from).take(1500).collect();
    let last = frames.last().map_or(f.from, |x| x.0);
    Ok(Json(json!({ "sum": m.summary(&id), "kills": m.kills, "next": last, "frames": frames.iter().map(|x| &x.1).collect::<Vec<_>>() })))
}

/* ---------------- cambios ---------------- */
#[derive(Deserialize)]
pub struct Do {
    op: String,
    #[serde(default)]
    reason: String,
    #[serde(default)]
    text: String,
    #[serde(default)]
    arg: Value,
}
fn clean(s: &str, max: usize) -> String {
    s.chars().filter(|c| !c.is_control()).collect::<String>().trim().chars().take(max).collect()
}
/// Mezcla `patch` en `doc`: null borra la clave y las listas se sustituyen enteras (RFC 7396).
fn merge(doc: &mut Value, patch: &Value) {
    let Some(p) = patch.as_object() else {
        *doc = patch.clone();
        return;
    };
    if !doc.is_object() {
        *doc = json!({});
    }
    let Some(d) = doc.as_object_mut() else { return };
    for (k, v) in p {
        if v.is_null() {
            d.remove(k);
        } else {
            merge(d.entry(k.clone()).or_insert(Value::Null), v);
        }
    }
}
struct Target {
    id: String,
    name: String,
}
async fn target(db: &PgPool, arg: &Value) -> Result<Target, Fail> {
    let r = sqlx::query("SELECT id, name FROM accounts WHERE public_id = $1").bind(arg["pid"].as_str().unwrap_or_default()).fetch_optional(db).await?;
    r.map(|r| Target { id: r.get(0), name: r.get(1) }).ok_or_else(|| fail(StatusCode::NOT_FOUND, "Esa cuenta ya no existe."))
}
/// Artículo con el prefijo de su clase: w:w4, t:magma, e:em_…, x:dx_…, s:w4:oro.
fn item(v: &Value) -> Result<Option<String>, Fail> {
    match v.as_str() {
        None | Some("") => Ok(None),
        Some(s) if s.len() <= 40 && "wtexsmf".contains(&s[..s.chars().next().map_or(0, char::len_utf8)]) && s[1..].starts_with(':') && s.bytes().all(|c| c.is_ascii_alphanumeric() || b":_-.".contains(&c)) => Ok(Some(s.to_owned())),
        _ => Err(bad("Artículo no válido.")),
    }
}
struct Grant<'a> {
    batch: String,
    kind: &'a str,
    title: String,
    segment: String,
    coins: i64,
    gold: i64,
    add: Option<String>,
    del: Option<String>,
    days: i64,
}
impl Default for Grant<'_> {
    fn default() -> Self {
        Grant { batch: String::new(), kind: "orden", title: String::new(), segment: String::new(), coins: 0, gold: 0, add: None, del: None, days: 3650 }
    }
}
async fn give(db: &PgPool, to: &[String], g: Grant<'_>) -> Result<(), sqlx::Error> {
    sqlx::query("INSERT INTO grants (account_id, batch, kind, title, segment, coins, gold, item_add, item_del, at, expires) SELECT x, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11 FROM unnest($1::text[]) x")
        .bind(to)
        .bind(g.batch)
        .bind(g.kind)
        .bind(g.title)
        .bind(g.segment)
        .bind(g.coins)
        .bind(g.gold)
        .bind(g.add)
        .bind(g.del)
        .bind(now())
        .bind(now() + g.days * DAY)
        .execute(db)
        .await?;
    Ok(())
}
/// Diamantes ya entregados a mano a la cuenta en las últimas 24 h: partir un ajuste grande no evita la segunda firma.
async fn given_today(db: &PgPool, uid: &str) -> Result<i64, sqlx::Error> {
    Ok(sqlx::query("SELECT COALESCE(sum(coins), 0)::bigint FROM grants WHERE account_id = $1 AND coins > 0 AND at > $2 AND state <> 'retirado' AND batch NOT LIKE 'aprobado:%'").bind(uid).bind(now() - DAY).fetch_one(db).await?.get(0))
}
fn amount(coins: i64, gold: i64) -> String {
    [(coins, "Diamantes"), (gold, "Oro")].iter().filter(|x| x.0 != 0).map(|(n, u)| format!("{n:+} {u}")).collect::<Vec<_>>().join(" / ")
}

pub async fn act(State(app): Ctx, a: Admin, Json(b): Json<Do>) -> Res {
    let (db, g, t) = (&app.db, &b.arg, now());
    let (reason, note) = (clean(&b.reason, 240), clean(&b.text, 200));
    let int = |k: &str| g[k].as_i64().unwrap_or(0);
    let txt = |k: &str, n: usize| clean(g[k].as_str().unwrap_or_default(), n);
    let why = || if reason.chars().count() < 4 { Err(bad("Escribe un motivo de al menos 4 caracteres.")) } else { Ok(()) };
    let mut extra = json!({});
    let (area, what): (&str, String) = match b.op.as_str() {
        "cfg" => {
            let patch = g.as_object().filter(|o| !o.is_empty()).ok_or_else(|| bad("No hay cambios."))?;
            let mut area = "ajustes";
            for k in patch.keys() {
                area = section_perm(k).ok_or_else(|| bad("Sección desconocida."))?;
                a.need(area)?;
            }
            let mut tx = db.begin().await?;
            let mut doc = sqlx::query("SELECT doc FROM live_config WHERE id = 1 FOR UPDATE").fetch_one(&mut *tx).await?.get::<Db<Value>, _>(0).0;
            merge(&mut doc, g);
            let out = doc.to_string();
            if out.len() > 400_000 {
                return Err(bad("La configuración ocupa demasiado."));
            }
            sqlx::query("UPDATE live_config SET doc = $1::json, rev = rev + 1 WHERE id = 1").bind(out).execute(&mut *tx).await?;
            tx.commit().await?;
            live::forget_config(&app);
            (area, if note.is_empty() { format!("Cambió {}", patch.keys().cloned().collect::<Vec<_>>().join(", ")) } else { note })
        }
        "saldo" => {
            a.need("economia")?;
            why()?;
            let (coins, gold, to) = (int("coins"), int("gold"), target(db, g).await?);
            if (coins == 0 && gold == 0) || coins.abs() > 1_000_000 || gold.abs() > MAX_GOLD {
                return Err(bad("Revisa las cantidades."));
            }
            if coins.abs() > MAX_COINS || (coins > 0 && given_today(db, &to.id).await? + coins > MAX_COINS) {
                sqlx::query("INSERT INTO approvals (at, author, account_id, coins, gold, reason) VALUES ($1,$2,$3,$4,$5,$6)").bind(t).bind(&a.uid).bind(&to.id).bind(coins).bind(gold).bind(&reason).execute(db).await?;
                extra = json!({ "approval": true });
                ("economia", format!("Pidió aprobación para ajustar a {}: {}", to.name, amount(coins, gold)))
            } else {
                give(db, &[to.id], Grant { batch: "ajuste".into(), title: "Ajuste del equipo".into(), coins, gold, ..Default::default() }).await?;
                ("economia", format!("Ajustó a {}: {}", to.name, amount(coins, gold)))
            }
        }
        "aprobar" | "rechazar" => {
            if b.op == "aprobar" {
                a.need("aprobar")?;
            }
            let mut tx = db.begin().await?;
            let r = sqlx::query("SELECT p.*, x.name FROM approvals p JOIN accounts x ON x.id = p.account_id WHERE p.id = $1 FOR UPDATE OF p").bind(int("id")).fetch_optional(&mut *tx).await?.ok_or_else(|| bad("Esa solicitud ya se resolvió."))?;
            let (coins, gold, name): (i64, i64, String) = (r.get("coins"), r.get("gold"), r.get("name"));
            let own = r.get::<String, _>("author") == a.uid;
            if !own {
                a.need("aprobar")?;
            }
            if b.op == "aprobar" && own {
                return Err(fail(StatusCode::FORBIDDEN, "No puedes aprobar tu propia solicitud: debe hacerlo otro administrador."));
            }
            sqlx::query("DELETE FROM approvals WHERE id = $1").bind(int("id")).execute(&mut *tx).await?;
            if b.op == "aprobar" {
                sqlx::query("INSERT INTO grants (account_id, batch, kind, title, coins, gold, at, expires) VALUES ($1, $2, 'orden', 'Ajuste del equipo', $3, $4, $5, $6)")
                    .bind(r.get::<String, _>("account_id"))
                    .bind(format!("aprobado:{}", int("id")))
                    .bind(coins)
                    .bind(gold)
                    .bind(t)
                    .bind(t + 3650 * DAY)
                    .execute(&mut *tx)
                    .await?;
            }
            tx.commit().await?;
            ("aprobar", format!("{} el ajuste de {name}: {}", if b.op == "aprobar" { "Aprobó" } else { "Rechazó" }, amount(coins, gold)))
        }
        "enviar" => {
            let (coins, gold, add, title, days) = (int("coins"), int("gold"), item(&g["item"])?, txt("title", 60), int("days").clamp(1, 90));
            if title.is_empty() || !(0..=MAX_COINS).contains(&coins) || !(0..=MAX_GOLD).contains(&gold) || (coins == 0 && gold == 0 && add.is_none()) {
                return Err(bad("Revisa el asunto y el premio (máximo 5.000 Diamantes por cuenta)."));
            }
            why()?;
            let (ids, segment) = if g["pid"].is_string() {
                a.need("economia")?;
                let to = target(db, g).await?;
                if coins > 0 && given_today(db, &to.id).await? + coins > MAX_COINS {
                    return Err(bad("Esa cuenta ya recibió 5.000 Diamantes hoy. Usa el ajuste de saldos: lo aprobará otro administrador."));
                }
                (vec![to.id], to.name)
            } else {
                a.need("contenido")?;
                let (cond, name) = match g["seg"].as_str().unwrap_or_default() {
                    "todos" => ("TRUE", "Todas las cuentas"),
                    "linea" => ("a.last_seen > $1 - 90000", "Conectados ahora"),
                    "nuevos" => ("a.created_at > $1 - 604800000", "Cuentas de menos de 7 días"),
                    "alto" => ("d.rank_points >= 1000", "1.000 puntos de rango o más"),
                    "inact" => ("a.last_seen < $1 - 172800000", "Sin entrar hace 2 días"),
                    _ => return Err(bad("Elige los destinatarios.")),
                };
                let sql = format!("SELECT a.id FROM accounts a LEFT JOIN account_docs d ON d.account_id = a.id WHERE $1::bigint > 0 AND {cond}");
                (sqlx::query(&sql).bind(t).fetch_all(db).await?.iter().map(|r| r.get(0)).collect(), name.to_owned())
            };
            if ids.is_empty() {
                return Err(bad("Ese grupo no tiene cuentas."));
            }
            let what = format!("Envió «{title}» a {} ({} cuentas): {}{}", segment, ids.len(), amount(coins, gold), add.as_ref().map(|x| format!(" + {x}")).unwrap_or_default());
            give(db, &ids, Grant { batch: format!("envio:{t}"), kind: "buzon", title, segment, coins, gold, add, days, ..Default::default() }).await?;
            extra = json!({ "n": ids.len() });
            (if g["pid"].is_string() { "economia" } else { "contenido" }, what)
        }
        "retirar-envio" => {
            a.need("economia")?;
            why()?;
            let r = sqlx::query("UPDATE grants SET state = 'retirado', done_at = $2 WHERE id = $1 AND state = 'pendiente' RETURNING title, (SELECT name FROM accounts WHERE id = account_id) AS name").bind(int("id")).bind(t).fetch_optional(db).await?;
            let r = r.ok_or_else(|| bad("Ese envío ya se entregó."))?;
            ("economia", format!("Retiró «{}» de {}", r.get::<String, _>("title"), r.get::<String, _>("name")))
        }
        "conceder" | "retirar" => {
            a.need("economia")?;
            why()?;
            let (to, it) = (target(db, g).await?, item(&g["item"])?.ok_or_else(|| bad("Falta el artículo."))?);
            let on = b.op == "conceder";
            give(db, &[to.id], Grant { batch: b.op.clone(), title: "Cambio de inventario".into(), add: on.then(|| it.clone()), del: (!on).then(|| it.clone()), ..Default::default() }).await?;
            ("economia", format!("{} {} a {}", if on { "Concedió" } else { "Retiró" }, if note.is_empty() { &it } else { &note }, to.name))
        }
        "movimiento" => {
            a.need("economia")?;
            why()?;
            let id = int("id");
            let r = sqlx::query("SELECT l.*, a.name FROM ledger l JOIN accounts a ON a.id = l.account_id WHERE l.id = $1").bind(id).fetch_optional(db).await?.ok_or_else(|| bad("Ese movimiento ya no existe."))?;
            let (coins, gold, uid, name): (i64, i64, String, String) = (r.get("coins"), r.get("gold"), r.get("account_id"), r.get("name"));
            let undo = g["undo"] == json!(true);
            if undo && -coins > MAX_COINS {
                return Err(bad("Devuelve más de 5.000 Diamantes: hazlo con el ajuste de saldos, que pide una segunda firma."));
            }
            let n = sqlx::query("UPDATE ledger SET state = $2 WHERE id = $1 AND state NOT IN ('revertida', $2)").bind(id).bind(if undo { "revertida" } else { "completada" }).execute(db).await?.rows_affected();
            if n == 0 {
                return Err(bad("Ese movimiento ya estaba resuelto."));
            }
            if undo {
                give(db, std::slice::from_ref(&uid), Grant { batch: format!("revertir:{id}"), title: "Movimiento revertido".into(), coins: -coins, gold: -gold, ..Default::default() }).await?;
                for x in r.get::<Vec<String>, _>("items") {
                    give(db, std::slice::from_ref(&uid), Grant { batch: format!("revertir:{id}"), title: "Movimiento revertido".into(), del: Some(x), ..Default::default() }).await?;
                }
                ("economia", format!("Revirtió el movimiento {id} de {name}: {}", amount(-coins, -gold)))
            } else {
                ("economia", format!("Dio por bueno el movimiento {id} de {name}"))
            }
        }
        "bloqueo" => {
            a.need("economia")?;
            why()?;
            let (to, on) = (target(db, g).await?, g["on"] == json!(true));
            sqlx::query("UPDATE accounts SET eco_blocked = $2 WHERE id = $1").bind(&to.id).bind(on).execute(db).await?;
            ("economia", format!("{} el bloqueo económico a {}", if on { "Aplicó" } else { "Quitó" }, to.name))
        }
        "sancionar" => {
            a.need("moderar")?;
            why()?;
            let (to, days) = (target(db, g).await?, int("days").clamp(1, 365));
            let kind = g["kind"].as_str().filter(|k| ["aviso", "silencio", "suspension", "expulsion"].contains(k)).ok_or_else(|| bad("Sanción desconocida."))?;
            if sqlx::query("SELECT 1 FROM admins WHERE account_id = $1 AND active").bind(&to.id).fetch_optional(db).await?.is_some() {
                return Err(bad("Es un administrador: quítale antes el acceso al panel."));
            }
            let until = (kind != "expulsion" && kind != "aviso").then_some(t + days * DAY);
            sqlx::query("INSERT INTO sanctions (account_id, at, kind, until, reason, by_name) VALUES ($1,$2,$3,$4,$5,$6)").bind(&to.id).bind(t).bind(kind).bind(until).bind(&reason).bind(&a.name).execute(db).await?;
            sqlx::query("UPDATE reports SET state = 'resuelto' WHERE target = $1 AND state = 'abierto'").bind(&to.id).execute(db).await?;
            if kind == "suspension" || kind == "expulsion" {
                sqlx::query("UPDATE accounts SET last_seen = 0 WHERE id = $1").bind(&to.id).execute(db).await?;
                app.live.matches.lock().retain(|_, m| m.uid != to.id);
            }
            let name = match kind {
                "aviso" => "Advirtió",
                "silencio" => "Silenció",
                "suspension" => "Suspendió",
                _ => "Expulsó para siempre",
            };
            ("moderar", format!("{name} a {}{}", to.name, if until.is_some() { format!(" durante {days} días") } else { String::new() }))
        }
        "levantar" => {
            a.need("moderar")?;
            why()?;
            let to = target(db, g).await?;
            sqlx::query("UPDATE sanctions SET lifted_at = $2 WHERE account_id = $1 AND lifted_at IS NULL AND kind <> 'aviso'").bind(&to.id).bind(t).execute(db).await?;
            ("moderar", format!("Levantó la sanción a {}", to.name))
        }
        "nota" => {
            a.need("moderar")?;
            let to = target(db, g).await?;
            sqlx::query("UPDATE accounts SET admin_note = $2 WHERE id = $1").bind(&to.id).bind(txt("text", 500)).execute(db).await?;
            ("moderar", format!("Actualizó la nota interna de {}", to.name))
        }
        "reporte" => {
            a.need("moderar")?;
            sqlx::query("UPDATE reports SET state = 'descartado' WHERE id = $1 AND state = 'abierto'").bind(int("id")).execute(db).await?;
            ("moderar", "Descartó un reporte".into())
        }
        "codigo" => {
            a.need("contenido")?;
            let (code, coins, gold, max, days) = (txt("code", 24).to_uppercase(), int("coins"), int("gold"), int("max"), int("days"));
            if code.len() < 4 || !code.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-') || !(0..=MAX_COINS).contains(&coins) || !(0..=MAX_GOLD).contains(&gold) || coins + gold == 0 || !(1..=1_000_000).contains(&max) || !(1..=365).contains(&days) {
                return Err(bad("Revisa el código, el premio, los usos y los días."));
            }
            let n = sqlx::query("INSERT INTO codes (code, coins, gold, max, expires) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING").bind(&code).bind(coins).bind(gold).bind(max as i32).bind(t + days * DAY).execute(db).await?.rows_affected();
            if n == 0 {
                return Err(bad("Ese código ya existe."));
            }
            ("contenido", format!("Creó el código {code}: {} · {max} usos", amount(coins, gold)))
        }
        "codigo-on" => {
            a.need("contenido")?;
            let on = g["on"] == json!(true);
            sqlx::query("UPDATE codes SET active = $2 WHERE code = $1").bind(txt("code", 24)).bind(on).execute(db).await?;
            ("contenido", format!("{} el código {}", if on { "Activó" } else { "Desactivó" }, txt("code", 24)))
        }
        "sala" => {
            a.need("sala")?;
            ("sala", rooms::admin_act(&app.rooms, &txt("id", 24), &txt("do", 12), g)?)
        }
        "partida" => {
            a.need("sala")?;
            let mut all = app.live.matches.lock();
            let m = all.get_mut(g["id"].as_str().unwrap_or_default()).ok_or_else(|| fail(StatusCode::NOT_FOUND, "Esa partida ya terminó."))?;
            let k = g["do"]["k"].as_str().unwrap_or_default();
            if !["congelar", "congelar-jugador", "curar", "quitar", "fin", "empate", "reiniciar", "anuncio", "regla", "bot"].contains(&k) || g["do"].to_string().len() > 600 {
                return Err(bad("Orden desconocida."));
            }
            m.order(g["do"].clone());
            ("sala", format!("{} · partida de {}", if note.is_empty() { k } else { &note }, m.meta["name"].as_str().unwrap_or("?")))
        }
        "admin" => {
            a.need("admins")?;
            let (to, role, on) = (target(db, g).await?, txt("role", 16), g["on"] != json!(false));
            if to.id == a.uid {
                return Err(bad("No puedes cambiar tu propio acceso: así siempre queda un propietario."));
            }
            if !ROLES.contains(&role.as_str()) {
                return Err(bad("Rol desconocido."));
            }
            sqlx::query("INSERT INTO admins (account_id, role, active, added_at) VALUES ($1,$2,$3,$4) ON CONFLICT (account_id) DO UPDATE SET role = $2, active = $3").bind(&to.id).bind(&role).bind(on).bind(t).execute(db).await?;
            ("admins", if on { format!("Dio a {} el rol {role}", to.name) } else { format!("Quitó el acceso a {}", to.name) })
        }
        _ => return Err(bad("Acción desconocida.")),
    };
    log(db, &a.uid, &a.name, area, &what, &reason).await?;
    extra["ok"] = json!(true);
    extra["what"] = json!(what);
    Ok(Json(extra))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn mezcla_y_permisos() {
        let mut d = json!({"items":{"w:w1":{"precio":5}},"corte":{"tienda":true},"l":[1,2]});
        merge(&mut d, &json!({"items":{"w:w1":{"visible":false},"w:w2":{"precio":9}},"corte":null,"l":[3]}));
        assert_eq!(d, json!({"items":{"w:w1":{"precio":5,"visible":false},"w:w2":{"precio":9}},"l":[3]}));
        assert!(can("PROPIETARIO", "admins") && !can("SUPERADMIN", "admins") && !can("OBSERVADOR", "sala") && !can("MODERADOR", "economia"));
        assert!(item(&json!("w:w4")).is_ok() && item(&json!("ñ:1")).is_err() && item(&json!("w:w4'")).is_err() && item(&json!("z:1")).is_err() && item(&json!("w")).is_err());
    }
}
