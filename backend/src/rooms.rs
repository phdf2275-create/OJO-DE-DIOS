//! Salas en línea: lista, creación, entrada con código o clave, expulsiones y arranque. Viven en memoria (una sola instancia).
//!   GET /v1/rooms · POST /v1/rooms · POST /v1/rooms/join · POST /v1/rooms/{id}/{state|leave|start|kick}
use crate::{bad, fail, now, security, Ctx, Fail, Res, Session};
use axum::{
    extract::{Path, State},
    http::StatusCode,
    Json,
};
use rand::{rngs::OsRng, Rng};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    sync::{Mutex, MutexGuard},
};

const MAPS: [&str; 7] = ["Estación 07", "Fortaleza del Cañón", "Metrópolis en Ruinas", "Mina de Cristal", "Arena Palacio", "El Gran Navío", "Aeropuerto Internacional"];
const CATS: [&str; 7] = ["melee", "pistola", "escopeta", "subfusil", "rifle", "franco", "explosivo"];
const PRIVACY: [&str; 4] = ["publica", "amigos", "codigo", "lista"];
/// Sin señales durante este tiempo, el jugador sale de la sala. Un navegador en segundo plano sólo avisa una vez por minuto.
const GONE_MS: i64 = 100_000;
const MAX_ROOMS: usize = 500;

#[derive(Clone, Serialize)]
struct Player {
    #[serde(skip)]
    uid: String,
    pid: String,
    name: String,
    #[serde(skip)]
    seen: i64,
}
struct Room {
    id: String,
    code: String,
    name: String,
    format: String,
    map: String,
    max: usize,
    specs: usize,
    privacy: String,
    pass: String,
    allow: Vec<String>,
    bans: Vec<String>,
    rules: Value,
    /// Por orden de llegada: el primero es el anfitrión.
    players: Vec<Player>,
    /// Número de partidas lanzadas: al cambiar, los clientes abren la partida.
    round: u32,
    /// Aviso del equipo del juego: (número, texto).
    notice: Option<(u32, String)>,
}
#[derive(Default)]
pub struct Rooms(Mutex<HashMap<String, Room>>);
impl Rooms {
    fn lock(&self) -> MutexGuard<'_, HashMap<String, Room>> {
        let mut m = self.0.lock().unwrap_or_else(|e| e.into_inner());
        let t = now() - GONE_MS;
        m.retain(|_, r| {
            r.players.retain(|p| p.seen > t);
            !r.players.is_empty()
        });
        m
    }
}
impl Room {
    fn public(&self) -> Value {
        json!({ "id": self.id, "name": self.name, "format": self.format, "map": self.map, "max": self.max, "specs": self.specs, "privacy": self.privacy,
            "locked": self.privacy != "publica", "count": self.players.len(), "host": self.players[0].name, "players": self.players, "rules": self.rules, "round": self.round, "notice": self.notice })
    }
    /// Lo que ve quien está dentro: también el código.
    fn inside(&self, uid: &str) -> Value {
        let mut v = self.public();
        v["code"] = json!(self.code);
        v["me"] = json!(self.players.iter().find(|p| p.uid == uid).map(|p| &p.pid));
        v["isHost"] = json!(self.players[0].uid == uid);
        v
    }
}
fn gone() -> Fail {
    fail(StatusCode::NOT_FOUND, "Esa sala ya no existe.")
}
fn text(s: &str, max: usize) -> String {
    s.chars().filter(|c| !c.is_control()).collect::<String>().trim().chars().take(max).collect()
}
/// Quita al jugador de cualquier otra sala: sólo se está en una.
fn leave_all(m: &mut HashMap<String, Room>, uid: &str, except: &str) {
    m.retain(|id, r| {
        if id != except {
            r.players.retain(|p| p.uid != uid);
        }
        !r.players.is_empty()
    });
}
fn clean_rules(v: &Value) -> Value {
    let pick = |k: &str, ok: &[i64], d: i64| v[k].as_i64().filter(|n| ok.contains(n)).unwrap_or(d);
    let word = |k: &str, ok: &[&str]| v[k].as_str().filter(|s| ok.contains(s)).unwrap_or(ok[0]).to_owned();
    let mut cats: Vec<&str> = CATS.into_iter().filter(|c| v["allowedCats"].as_array().is_some_and(|a| a.iter().any(|x| x == c))).collect();
    if cats.is_empty() {
        cats = CATS.to_vec();
    }
    json!({ "allowedCats": cats, "chests": v["chests"] == json!(true), "chestRarity": word("chestRarity", &["epica", "comun", "rara"]), "chestRate": word("chestRate", &["normal", "baja", "alta"]),
        "friendlyFire": v["friendlyFire"] == json!(true), "radar": v["radar"] != json!(false), "fastRespawn": v["fastRespawn"] == json!(true),
        "health": pick("health", &[50, 100, 150, 200], 100), "roundTime": pick("roundTime", &[90, 120, 180, 300, 600], 600), "attachments": word("attachments", &["todos", "hierro", "ninguno"]) })
}

pub async fn list(State(app): Ctx) -> Json<Value> {
    let m = app.rooms.lock();
    let mut v: Vec<&Room> = m.values().collect();
    v.sort_by(|a, b| (b.max > b.players.len()).cmp(&(a.max > a.players.len())).then(b.players.len().cmp(&a.players.len())).then(a.id.cmp(&b.id)));
    Json(json!({ "rooms": v.into_iter().take(100).map(Room::public).collect::<Vec<_>>() }))
}

#[derive(Deserialize)]
pub struct Create {
    /// Código que ya enseñaba la pantalla de crear sala; si no vale o está en uso, se da otro.
    #[serde(default)]
    code: String,
    name: String,
    format: String,
    map: String,
    max: usize,
    #[serde(default)]
    specs: usize,
    privacy: String,
    #[serde(default)]
    pass: String,
    #[serde(default)]
    allow: Vec<String>,
    #[serde(default)]
    bans: Vec<String>,
    #[serde(default)]
    rules: Value,
}
pub async fn create(State(app): Ctx, s: Session, Json(b): Json<Create>) -> Res {
    let top = match b.format.as_str() {
        "2v2" => 4,
        "4v4" | "Libre" => 8,
        "6v6" => 12,
        "8v8" => 16,
        _ => return Err(bad("Modo desconocido.")),
    };
    if !MAPS.contains(&b.map.as_str()) || !PRIVACY.contains(&b.privacy.as_str()) {
        return Err(bad("Mapa o privacidad desconocidos."));
    }
    let name = text(&b.name, 32);
    let ids = |v: Vec<String>| v.into_iter().take(64).map(|x| text(&x, 16).to_uppercase()).filter(|x| !x.is_empty()).collect::<Vec<_>>();
    let mut m = app.rooms.lock();
    leave_all(&mut m, &s.uid, "");
    if m.len() >= MAX_ROOMS {
        return Err(fail(StatusCode::SERVICE_UNAVAILABLE, "No caben más salas ahora mismo. Inténtalo en un momento."));
    }
    let free = |c: &str| m.values().all(|r| r.code != c);
    let asked = b.code.strip_prefix("WSR-").is_some_and(|c| c.len() == 4 && c.bytes().all(|x| x.is_ascii_uppercase() || x.is_ascii_digit())) && free(&b.code);
    let code = if asked {
        b.code
    } else {
        loop {
            const A: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
            let c = format!("WSR-{}", (0..4).map(|_| A[OsRng.gen_range(0..A.len())] as char).collect::<String>());
            if free(&c) {
                break c;
            }
        }
    };
    let id = security::new_token()[..16].to_owned();
    let r = Room {
        id: id.clone(),
        code,
        name: if name.is_empty() { format!("Sala de {}", s.name) } else { name },
        format: b.format,
        map: b.map,
        max: b.max.clamp(2, top),
        specs: b.specs.min(8),
        pass: if b.privacy == "codigo" { text(&b.pass, 32) } else { String::new() },
        privacy: b.privacy,
        allow: ids(b.allow),
        bans: ids(b.bans),
        rules: clean_rules(&b.rules),
        players: vec![Player { uid: s.uid.clone(), pid: s.public_id, name: s.name, seen: now() }],
        round: 0,
        notice: None,
    };
    let v = r.inside(&s.uid);
    m.insert(id, r);
    Ok(Json(v))
}

#[derive(Deserialize)]
pub struct Join {
    #[serde(default)]
    id: String,
    #[serde(default)]
    code: String,
    #[serde(default)]
    pass: String,
}
pub async fn join(State(app): Ctx, s: Session, Json(b): Json<Join>) -> Res {
    let typed: String = b.code.to_uppercase().chars().filter(char::is_ascii_alphanumeric).collect();
    let code = typed.strip_prefix("WSR").filter(|c| c.len() == 4).unwrap_or(&typed);
    // un código son 32⁴ combinaciones: sin este límite se podrían probar todas
    if !code.is_empty() && !app.limits.allow(format!("room|{}", s.uid), 15) {
        return Err(fail(StatusCode::TOO_MANY_REQUESTS, "Demasiados intentos. Espera un minuto."));
    }
    let mut m = app.rooms.lock();
    let id = if b.id.is_empty() { m.values().find(|r| r.code[4..] == *code).map(|r| r.id.clone()).ok_or_else(|| fail(StatusCode::NOT_FOUND, "No hay ninguna sala con ese código."))? } else { b.id };
    let r = m.get(&id).ok_or_else(gone)?;
    if !r.players.iter().any(|p| p.uid == s.uid) {
        let knows = r.code[4..] == *code;
        let listed = r.allow.contains(&s.public_id);
        let need = |reason: &str, need: &str| Fail(StatusCode::FORBIDDEN, json!({ "ok": false, "reason": reason, "need": need }));
        if r.bans.contains(&s.public_id) {
            return Err(fail(StatusCode::FORBIDDEN, "El anfitrión no te permite entrar en esta sala."));
        }
        match r.privacy.as_str() {
            "lista" if !listed => return Err(fail(StatusCode::FORBIDDEN, "Solo entran los jugadores autorizados por el anfitrión.")),
            "amigos" if !listed && !knows => return Err(need("Sala para amigos: pide el código al anfitrión.", "code")),
            "codigo" if !knows => return Err(need("Escribe el código de la sala.", "code")),
            "codigo" if r.pass != b.pass.trim() => return Err(need(if b.pass.is_empty() { "Esta sala tiene clave." } else { "La clave no es correcta." }, "pass")),
            _ => {}
        }
        if r.players.len() >= r.max {
            return Err(fail(StatusCode::CONFLICT, "La sala está llena."));
        }
    }
    leave_all(&mut m, &s.uid, &id);
    let r = m.get_mut(&id).ok_or_else(gone)?;
    match r.players.iter_mut().find(|p| p.uid == s.uid) {
        Some(p) => p.seen = now(),
        None => r.players.push(Player { uid: s.uid.clone(), pid: s.public_id, name: s.name, seen: now() }),
    }
    Ok(Json(r.inside(&s.uid)))
}

#[derive(Deserialize)]
pub struct Target {
    #[serde(default)]
    pid: String,
    #[serde(default)]
    ban: bool,
}
pub async fn act(State(app): Ctx, s: Session, Path((id, what)): Path<(String, String)>, body: Option<Json<Target>>) -> Res {
    let mut m = app.rooms.lock();
    let r = m.get_mut(&id).ok_or_else(gone)?;
    let i = r.players.iter().position(|p| p.uid == s.uid).ok_or_else(|| fail(StatusCode::FORBIDDEN, "Ya no estás en esta sala."))?;
    r.players[i].seen = now();
    match what.as_str() {
        "state" => {}
        "leave" => {
            r.players.remove(i);
            if r.players.is_empty() {
                m.remove(&id);
            }
            return Ok(Json(json!({ "ok": true })));
        }
        "start" | "kick" if i != 0 => return Err(fail(StatusCode::FORBIDDEN, "Solo el anfitrión puede hacer eso.")),
        "start" => r.round += 1,
        "kick" => {
            let Some(Json(t)) = body else { return Err(bad("Falta el jugador.")) };
            if t.pid == s.public_id {
                return Err(bad("No puedes expulsarte a ti."));
            }
            r.players.retain(|p| p.pid != t.pid);
            if t.ban && r.bans.len() < 256 && !r.bans.contains(&t.pid) {
                r.bans.push(text(&t.pid, 16));
            }
        }
        _ => return Err(bad("Acción desconocida.")),
    }
    Ok(Json(r.inside(&s.uid)))
}

/* ---------------- El Ojo de Dios ---------------- */
/// Todas las salas, con código y miembros.
pub fn admin_list(rooms: &Rooms) -> Vec<Value> {
    let m = rooms.lock();
    let mut v: Vec<&Room> = m.values().collect();
    v.sort_by(|a, b| a.id.cmp(&b.id));
    v.into_iter().map(|r| r.inside("")).collect()
}
pub fn admin_act(rooms: &Rooms, id: &str, what: &str, arg: &Value) -> Result<String, Fail> {
    let mut m = rooms.lock();
    let r = m.get_mut(id).ok_or_else(gone)?;
    let name = format!("{} ({})", r.name, r.code);
    Ok(match what {
        "cerrar" => {
            m.remove(id);
            format!("Cerró la sala {name}")
        }
        "expulsar" => {
            let pid = arg["pid"].as_str().unwrap_or_default();
            let who = r.players.iter().find(|p| p.pid == pid).map(|p| p.name.clone()).ok_or_else(|| bad("Ese jugador ya no está en la sala."))?;
            r.players.retain(|p| p.pid != pid);
            if r.bans.len() < 256 {
                r.bans.push(text(pid, 16));
            }
            if r.players.is_empty() {
                m.remove(id);
            }
            format!("Expulsó a {who} de la sala {name}")
        }
        "reglas" => {
            let mut v = r.rules.clone();
            if let (Some(o), Some(n)) = (v.as_object_mut(), arg["rules"].as_object()) {
                o.extend(n.clone());
            }
            r.rules = clean_rules(&v);
            format!("Cambió las reglas de la sala {name}")
        }
        "anuncio" => {
            let t = text(arg["text"].as_str().unwrap_or_default(), 160);
            if t.is_empty() {
                return Err(bad("Escribe el mensaje."));
            }
            let n = r.notice.as_ref().map_or(1, |x| x.0 + 1);
            r.notice = Some((n, t.clone()));
            format!("Anunció «{t}» en la sala {name}")
        }
        _ => return Err(bad("Acción desconocida.")),
    })
}
