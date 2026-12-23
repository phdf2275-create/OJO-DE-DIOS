//! Lo que el juego pregunta al servidor mientras se juega (El Ojo de Dios lo decide desde el panel).
//!   GET  /v1/live           configuración pública: precios, balance, interruptores, eventos, avisos
//!   POST /v1/live/me        señal de vida; devuelve envíos, órdenes y sanciones de la cuenta
//!   POST /v1/live/match     telemetría de la partida en curso; devuelve órdenes para ella
//!   POST /v1/codes          canjea un código · POST /v1/report  reporta a un jugador
use crate::{bad, fail, now, App, Ctx, Fail, Res, Session};
use axum::{extract::State, http::StatusCode, Json};
use serde::Deserialize;
use serde_json::{json, value::RawValue, Value};
use sqlx::{types::Json as Db, PgPool, Row};
use std::{
    collections::{HashMap, HashSet, VecDeque},
    sync::{Mutex, MutexGuard},
};

pub const DAY: i64 = 86_400_000;
/// Una cuenta cuenta como conectada si ha dado señales en este tiempo.
pub const ONLINE_MS: i64 = 90_000;
const MATCH_GONE_MS: i64 = 30_000;
/// Cuadros guardados por partida: el último minuto, o media hora mientras alguien la mira.
const FRAMES: (usize, usize) = (120, 9000);
const WATCH_MS: i64 = 12_000;
/// Claves internas del panel: no se envían al juego.
const PRIVATE: [&str; 1] = ["revs"];

/* ---------------- configuración ---------------- */
#[derive(Default)]
pub struct Live {
    cfg: Mutex<Option<(i64, Value)>>,
    pub matches: Matches,
    pulse: Mutex<i64>,
}
pub async fn config(app: &App) -> Result<(i64, Value), sqlx::Error> {
    if let Some(c) = app.live.cfg.lock().unwrap_or_else(|e| e.into_inner()).clone() {
        return Ok(c);
    }
    let r = sqlx::query("SELECT rev, doc FROM live_config WHERE id = 1").fetch_one(&app.db).await?;
    let c = (r.get::<i64, _>(0), r.get::<Db<Value>, _>(1).0);
    *app.live.cfg.lock().unwrap_or_else(|e| e.into_inner()) = Some(c.clone());
    Ok(c)
}
pub fn forget_config(app: &App) {
    *app.live.cfg.lock().unwrap_or_else(|e| e.into_inner()) = None;
}
pub async fn switch(app: &App, name: &str) -> Result<bool, sqlx::Error> {
    Ok(config(app).await?.1["corte"][name] == json!(true))
}
pub async fn public(State(app): Ctx) -> Res {
    let (rev, mut doc) = config(&app).await?;
    if let Some(o) = doc.as_object_mut() {
        PRIVATE.iter().for_each(|k| {
            o.remove(*k);
        });
    }
    Ok(Json(json!({ "rev": rev, "now": now(), "cfg": doc })))
}

/* ---------------- jugador ---------------- */
pub async fn me(State(app): Ctx, s: Session) -> Res {
    let (t, db) = (now(), &app.db);
    sqlx::query("UPDATE accounts SET last_seen = $2 WHERE id = $1").bind(&s.uid).bind(t).execute(db).await?;
    sqlx::query("INSERT INTO activity (day, account_id) VALUES ($1, $2) ON CONFLICT DO NOTHING").bind((t / DAY) as i32).bind(&s.uid).execute(db).await?;
    beat(&app).await?;
    let grants = sqlx::query("SELECT id, kind, title, coins, gold, item_add, item_del, at, expires FROM grants WHERE account_id = $1 AND state = 'pendiente' AND expires > $2 ORDER BY id LIMIT 100")
        .bind(&s.uid)
        .bind(t)
        .fetch_all(db)
        .await?;
    let list: Vec<Value> = grants
        .iter()
        .map(|r| {
            json!({ "id": r.get::<i64, _>("id"), "kind": r.get::<String, _>("kind"), "title": r.get::<String, _>("title"), "coins": r.get::<i64, _>("coins"), "gold": r.get::<i64, _>("gold"),
                "add": r.get::<Option<String>, _>("item_add"), "del": r.get::<Option<String>, _>("item_del"), "at": r.get::<i64, _>("at"), "exp": r.get::<i64, _>("expires") })
        })
        .collect();
    let blocked: bool = sqlx::query("SELECT eco_blocked FROM accounts WHERE id = $1").bind(&s.uid).fetch_one(db).await?.get(0);
    let muted = active_sanction(db, &s.uid).await?.is_some_and(|x| x.0 == "silencio");
    Ok(Json(json!({ "rev": config(&app).await?.0, "grants": list, "blocked": blocked, "muted": muted })))
}
/// Sanción en vigor más grave: (tipo, hasta, motivo).
pub async fn active_sanction(db: &PgPool, uid: &str) -> Result<Option<(String, Option<i64>, String)>, sqlx::Error> {
    let r = sqlx::query(
        "SELECT kind, until, reason FROM sanctions WHERE account_id = $1 AND lifted_at IS NULL AND kind <> 'aviso' AND (until IS NULL OR until > $2) \
         ORDER BY (kind = 'silencio'), until DESC NULLS FIRST LIMIT 1",
    )
    .bind(uid)
    .bind(now())
    .fetch_optional(db)
    .await?;
    Ok(r.map(|r| (r.get(0), r.get(1), r.get(2))))
}
/// Impide entrar con una suspensión en vigor.
pub async fn allow_entry(db: &PgPool, uid: &str) -> Result<(), Fail> {
    match active_sanction(db, uid).await? {
        Some((k, until, reason)) if k != "silencio" => {
            let msg = match until {
                None => format!("Tu cuenta está expulsada: {reason}"),
                Some(u) => {
                    let h = ((u - now()) as f64 / 3_600_000.0).ceil() as i64;
                    let left = if h > 48 { format!("{} días", (h + 23) / 24) } else { format!("{h} h") };
                    format!("Tu cuenta está suspendida (quedan {left}): {reason}")
                }
            };
            Err(Fail(StatusCode::FORBIDDEN, json!({ "ok": false, "reason": msg, "need": "ban" })))
        }
        _ => Ok(()),
    }
}
/// Muestra de jugadores conectados, como mucho cada 10 minutos.
async fn beat(app: &App) -> Result<(), sqlx::Error> {
    let slot = now() / 600_000 * 600_000;
    {
        let mut p = app.live.pulse.lock().unwrap_or_else(|e| e.into_inner());
        if *p == slot {
            return Ok(());
        }
        *p = slot;
    }
    let n = app.live.matches.lock().len() as i32;
    sqlx::query("INSERT INTO pulse (at, online, matches) SELECT $1, count(*)::int, $3 FROM accounts WHERE last_seen > $2 ON CONFLICT DO NOTHING").bind(slot).bind(now() - ONLINE_MS).bind(n).execute(&app.db).await?;
    sqlx::query("DELETE FROM pulse WHERE at < $1").bind(slot - 40 * DAY).execute(&app.db).await?;
    Ok(())
}

#[derive(Deserialize)]
pub struct Code {
    code: String,
}
pub async fn redeem(State(app): Ctx, s: Session, Json(b): Json<Code>) -> Res {
    // sin este límite se podrían probar códigos al azar
    if !app.limits.allow(format!("code|{}", s.uid), 8) {
        return Err(fail(StatusCode::TOO_MANY_REQUESTS, "Demasiados intentos. Espera un minuto."));
    }
    let code = b.code.trim().to_uppercase();
    let mut tx = app.db.begin().await?;
    let r = sqlx::query("SELECT coins, gold, uses, max FROM codes WHERE code = $1 AND active AND expires > $2 FOR UPDATE").bind(&code).bind(now()).fetch_optional(&mut *tx).await?;
    let r = r.ok_or_else(|| fail(StatusCode::NOT_FOUND, "Ese código no existe o ya venció."))?;
    if r.get::<i32, _>("uses") >= r.get::<i32, _>("max") {
        return Err(fail(StatusCode::CONFLICT, "Ese código ya se agotó."));
    }
    let new = sqlx::query("INSERT INTO code_uses (code, account_id) VALUES ($1, $2) ON CONFLICT DO NOTHING").bind(&code).bind(&s.uid).execute(&mut *tx).await?.rows_affected();
    if new == 0 {
        return Err(fail(StatusCode::CONFLICT, "Ya usaste ese código."));
    }
    let (coins, gold): (i64, i64) = (r.get("coins"), r.get("gold"));
    sqlx::query("UPDATE codes SET uses = uses + 1 WHERE code = $1").bind(&code).execute(&mut *tx).await?;
    sqlx::query("INSERT INTO grants (account_id, batch, kind, title, coins, gold, at, expires) VALUES ($1, $2, 'buzon', $3, $4, $5, $6, $7)")
        .bind(&s.uid)
        .bind(format!("codigo:{code}"))
        .bind(format!("Código {code}"))
        .bind(coins)
        .bind(gold)
        .bind(now())
        .bind(now() + 30 * DAY)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(Json(json!({ "ok": true, "coins": coins, "gold": gold })))
}

#[derive(Deserialize)]
pub struct Report {
    pid: String,
    reason: String,
}
pub async fn report(State(app): Ctx, s: Session, Json(b): Json<Report>) -> Res {
    let reason: String = b.reason.chars().filter(|c| !c.is_control()).take(160).collect();
    if reason.trim().is_empty() {
        return Err(bad("Escribe el motivo."));
    }
    if !app.limits.allow(format!("report|{}", s.uid), 5) {
        return Err(fail(StatusCode::TOO_MANY_REQUESTS, "Demasiados reportes. Espera un minuto."));
    }
    let n = sqlx::query(
        "INSERT INTO reports (at, target, author, reason) SELECT $1, a.id, $2, $4 FROM accounts a WHERE a.public_id = $3 AND a.id <> $2 \
         AND NOT EXISTS (SELECT 1 FROM reports r WHERE r.target = a.id AND r.author = $2 AND r.at > $1 - 86400000)",
    )
    .bind(now())
    .bind(&s.uid)
    .bind(b.pid.trim())
    .bind(reason.trim())
    .execute(&app.db)
    .await?
    .rows_affected();
    if n == 0 {
        return Err(bad("No se pudo reportar: ese jugador no existe o ya lo reportaste hoy."));
    }
    Ok(Json(json!({ "ok": true })))
}

/* ---------------- telemetría ---------------- */
pub struct Match {
    pub uid: String,
    pub started: i64,
    pub seen: i64,
    /// Último momento en que alguien la miraba desde el panel.
    pub watched: i64,
    /// Mapa, formato, participantes…: lo que no cambia en cada cuadro.
    pub meta: Value,
    pub last: Value,
    /// (número de cuadro, cuadro tal como llegó)
    pub frames: VecDeque<(i64, Box<RawValue>)>,
    pub kills: Vec<Value>,
    orders: Vec<(i64, Value)>,
    next: i64,
    count: i64,
}
impl Match {
    pub fn order(&mut self, v: Value) {
        self.next += 1;
        self.orders.push((self.next, v));
    }
    pub fn summary(&self, id: &str) -> Value {
        json!({ "id": id, "uid": self.uid, "started": self.started, "meta": self.meta, "last": self.last, "kills": self.kills.len() })
    }
}
#[derive(Default)]
pub struct Matches(Mutex<HashMap<String, Match>>);
impl Matches {
    pub fn lock(&self) -> MutexGuard<'_, HashMap<String, Match>> {
        let mut m = self.0.lock().unwrap_or_else(|e| e.into_inner());
        let t = now() - MATCH_GONE_MS;
        m.retain(|_, x| x.seen > t);
        m
    }
}
#[derive(Deserialize)]
pub struct Tele {
    id: String,
    #[serde(default)]
    meta: Option<Value>,
    #[serde(default)]
    frames: Vec<Box<RawValue>>,
    #[serde(default)]
    kills: Vec<Value>,
    #[serde(default)]
    last: Value,
    /// Última orden recibida.
    #[serde(default)]
    ack: i64,
    #[serde(default)]
    end: bool,
}
pub async fn telemetry(State(app): Ctx, s: Session, Json(b): Json<Tele>) -> Res {
    if b.id.len() < 8 || b.id.len() > 24 || !b.id.bytes().all(|c| c.is_ascii_alphanumeric()) {
        return Err(bad("Partida no válida."));
    }
    let t = now();
    let mut all = app.live.matches.lock();
    if b.end {
        if all.get(&b.id).is_some_and(|m| m.uid == s.uid) {
            all.remove(&b.id);
        }
        return Ok(Json(json!({ "ok": true })));
    }
    if !all.contains_key(&b.id) {
        // una cuenta sólo juega una partida a la vez
        all.retain(|_, m| m.uid != s.uid);
        if all.len() >= 2000 {
            return Ok(Json(json!({ "watch": false, "orders": [] })));
        }
        all.insert(b.id.clone(), Match { uid: s.uid.clone(), started: t, seen: t, watched: 0, meta: Value::Null, last: Value::Null, frames: VecDeque::new(), kills: vec![], orders: vec![], next: 0, count: 0 });
    }
    let m = all.get_mut(&b.id).ok_or_else(|| bad("Partida no válida."))?;
    if m.uid != s.uid {
        return Err(fail(StatusCode::FORBIDDEN, "Esa partida no es tuya."));
    }
    m.seen = t;
    if let Some(x) = b.meta {
        m.meta = x;
        m.meta["name"] = json!(s.name);
        m.meta["pid"] = json!(s.public_id);
    }
    m.last = b.last;
    let watch = t - m.watched < WATCH_MS;
    for f in b.frames.into_iter().take(60).filter(|f| f.get().len() < 4096) {
        m.count += 1;
        m.frames.push_back((m.count, f));
    }
    while m.frames.len() > if watch { FRAMES.1 } else { FRAMES.0 } {
        m.frames.pop_front();
    }
    if m.kills.len() < 2000 {
        m.kills.extend(b.kills.into_iter().take(60));
    }
    m.orders.retain(|o| o.0 > b.ack);
    Ok(Json(json!({ "watch": watch, "need": m.meta.is_null(), "orders": m.orders.iter().map(|(n, v)| json!({ "n": n, "do": v })).collect::<Vec<_>>() })))
}

/* ---------------- libro de movimientos ---------------- */
fn owned(doc: &Value) -> HashSet<String> {
    let p = &doc["profile"]["data"];
    let mut out = HashSet::new();
    let mut put = |pre: &str, v: &Value| {
        if let Some(a) = v.as_array() {
            out.extend(a.iter().filter_map(Value::as_str).map(|x| format!("{pre}{x}")));
        }
    };
    put("w:", &p["inventory"]["weapons"]);
    put("t:", &p["inventory"]["themes"]);
    put("e:", &p["inventory"]["cosmetics"]["emotes"]);
    put("x:", &p["inventory"]["cosmetics"]["deathFx"]);
    put("m:", &p["armory"]["parts"]);
    put("f:", &p["armory"]["paints"]);
    if let Some(sk) = p["armory"]["skins"].as_object() {
        sk.iter().for_each(|(w, l)| put(&format!("s:{w}:"), l));
    }
    out
}
pub async fn entry(db: &PgPool, uid: &str, kind: &str, coins: i64, gold: i64, items: &[String], state: &str) -> Result<(), sqlx::Error> {
    sqlx::query("INSERT INTO ledger (account_id, at, kind, coins, gold, items, state) VALUES ($1,$2,$3,$4,$5,$6,$7)").bind(uid).bind(now()).bind(kind).bind(coins).bind(gold).bind(items).bind(state).execute(db).await?;
    Ok(())
}
/// Compara el documento guardado con el nuevo y anota lo que ha cambiado: saldos, artículos, partidas y armas usadas.
pub async fn track(app: &App, uid: &str, old: &Value, new: &Value) -> Result<(), sqlx::Error> {
    let wal = |d: &Value, k: &str| d["profile"]["data"]["wallet"][k].as_i64();
    let (t, db) = (now(), &app.db);
    // envíos del panel que el jugador ya ha aplicado: lo dice su propio perfil, así no se cobran dos veces
    let ids = |d: &Value| d["profile"]["data"]["ojo"].as_array().map(|a| a.iter().filter_map(Value::as_i64).collect::<HashSet<_>>()).unwrap_or_default();
    let fresh: Vec<i64> = ids(new).difference(&ids(old)).take(200).copied().collect();
    let (mut sent, mut given) = ((0, 0), Vec::<String>::new());
    if !fresh.is_empty() {
        let r = sqlx::query("UPDATE grants SET state = 'entregado', done_at = $3 WHERE account_id = $1 AND id = ANY($2) AND state = 'pendiente' RETURNING coins, gold, item_add").bind(uid).bind(&fresh).bind(t).fetch_all(db).await?;
        given = r.iter().filter_map(|r| r.get::<Option<String>, _>(2)).collect();
        r.iter().for_each(|r| sent = (sent.0 + r.get::<i64, _>(0), sent.1 + r.get::<i64, _>(1)));
        // si la orden quitaba más de lo que tenía, el saldo se queda en cero
        let real = |s: i64, k: &str| match (wal(old, k), wal(new, k)) {
            (Some(a), Some(0)) if s < 0 => s.max(-a),
            _ => s,
        };
        sent = (real(sent.0, "coins"), real(sent.1, "gold"));
        if sent != (0, 0) || !given.is_empty() {
            entry(db, uid, "envio", sent.0, sent.1, &given, "completada").await?;
        }
    }
    if let (Some(c0), Some(g0), Some(c1), Some(g1)) = (wal(old, "coins"), wal(old, "gold"), wal(new, "coins"), wal(new, "gold")) {
        let (had, has) = (owned(old), owned(new));
        let mut items: Vec<String> = has.difference(&had).filter(|x| !given.contains(x)).take(60).cloned().collect();
        items.sort();
        let (coins, gold) = (c1 - c0 - sent.0, g1 - g0 - sent.1);
        if coins != 0 || gold != 0 || !items.is_empty() {
            let kind = match (coins, gold) {
                (c, g) if c < 0 && g > 0 && items.is_empty() => "canje",
                (c, g) if (c < 0 || g < 0) && !items.is_empty() => "compra",
                (c, g) if c < 0 || g < 0 => "gasto",
                (c, _) if c > 0 => "diamantes",
                _ => "premio",
            };
            // no hay pasarela de pago: diamantes que suben sin un envío del panel hay que revisarlos
            let state = if coins > 0 { "sin cobro" } else { "completada" };
            entry(db, uid, kind, coins, gold, &items, state).await?;
        }
    }
    let ts = |m: &Value| m["ts"].as_i64().unwrap_or(0);
    let list = |d: &Value| d["matches"]["data"].as_array().cloned().unwrap_or_default();
    let last = list(old).iter().map(ts).max().unwrap_or(0);
    let played: Vec<Value> = list(new).into_iter().filter(|m| ts(m) > last && ts(m) <= t + 60_000).take(30).collect();
    if !played.is_empty() {
        sqlx::query("INSERT INTO daily (day, matches) VALUES ($1, $2) ON CONFLICT (day) DO UPDATE SET matches = daily.matches + $2").bind((t / DAY) as i32).bind(played.len() as i64).execute(db).await?;
        for m in played {
            let Some(w) = m["wid"].as_str().filter(|w| w.len() < 6 && w.starts_with('w')) else { continue };
            sqlx::query("INSERT INTO weapon_stats (weapon, uses, wins) VALUES ($1, 1, $2) ON CONFLICT (weapon) DO UPDATE SET uses = weapon_stats.uses + 1, wins = weapon_stats.wins + $2")
                .bind(w)
                .bind((m["win"] == json!(true)) as i64)
                .execute(db)
                .await?;
        }
    }
    Ok(())
}
