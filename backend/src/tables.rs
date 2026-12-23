//! Explorador de la base de datos para el panel: solo lectura y solo estas tablas y columnas.
//!   GET /v1/admin/db                        tablas, filas y tamaño
//!   GET /v1/admin/db/{tabla}?q=&page=       50 filas; q busca en toda la fila
//!   GET /v1/admin/db/account_docs?id=<id>   el documento completo de una cuenta
//!   GET /v1/admin/online                    cuentas conectadas ahora
//! Contraseñas, códigos de recuperación, sesiones e identificadores de Google no salen nunca del servidor.
use crate::{admin::Admin, bad, fail, Ctx, Res};
use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    Json,
};
use serde::Deserialize;
use serde_json::{json, value::RawValue, Value};
use sqlx::{types::Json as Db, Row};

const PAGE: i64 = 50;
const WHO: &str = "(SELECT a.name FROM accounts a WHERE a.id = t.account_id) AS jugador";
/// (tabla, columnas, orden). `@` se cambia por el nombre del jugador.
const TABLES: [(&str, &str, &str); 17] = [
    ("accounts", "id, public_id, name, email, google_sub IS NOT NULL AS google, created_at, last_seen, eco_blocked, fails, locked_until, admin_note", "created_at DESC"),
    ("account_docs", "@, account_id, rev, level, tier, div, rank_points, matches, wins, kills, deaths, damage, octet_length(doc::text) AS bytes, updated_at", "updated_at DESC"),
    ("sessions", "@, account_id, expires_at", "expires_at DESC"),
    ("ledger", "id, @, account_id, at, kind, coins, gold, items, state", "id DESC"),
    ("grants", "id, @, account_id, kind, title, coins, gold, item_add, item_del, at, expires, state, done_at, batch, segment", "id DESC"),
    ("sanctions", "id, @, account_id, at, kind, until, reason, by_name, lifted_at", "id DESC"),
    ("reports", "id, at, target, author, reason, state", "id DESC"),
    ("approvals", "id, @, account_id, at, author, coins, gold, reason", "id DESC"),
    ("codes", "code, coins, gold, uses, max, expires, active", "expires DESC"),
    ("code_uses", "code, @, account_id", "code"),
    ("admins", "@, account_id, role, active, added_at", "added_at"),
    ("admin_log", "id, at, name, area, what, reason", "id DESC"),
    ("live_config", "id, rev, doc", "id"),
    ("activity", "day, @, account_id", "day DESC"),
    ("daily", "day, matches", "day DESC"),
    ("weapon_stats", "weapon, uses, wins", "uses DESC"),
    ("pulse", "at, online, matches", "at DESC"),
];

pub async fn list(State(app): Ctx, a: Admin) -> Res {
    a.need("infra")?;
    let mut out = Vec::new();
    for (t, _, _) in TABLES {
        let r = sqlx::query(&format!("SELECT (SELECT count(*) FROM {t}), pg_total_relation_size('{t}')")).fetch_one(&app.db).await?;
        out.push(json!({ "name": t, "rows": r.get::<i64, _>(0), "bytes": r.get::<i64, _>(1) }));
    }
    Ok(Json(json!({ "tables": out })))
}

#[derive(Deserialize)]
pub struct Look {
    #[serde(default)]
    q: String,
    #[serde(default)]
    page: i64,
    id: Option<String>,
}
pub async fn rows(State(app): Ctx, a: Admin, Path(name): Path<String>, Query(f): Query<Look>) -> Res {
    a.need("infra")?;
    // el nombre que llega solo sirve para elegir de la lista: nunca entra en la consulta
    let (t, cols, order) = TABLES.into_iter().find(|t| t.0 == name).ok_or_else(|| fail(StatusCode::NOT_FOUND, "Esa tabla no existe."))?;
    if let Some(id) = f.id {
        if t != "account_docs" {
            return Err(bad("Solo las cuentas tienen documento."));
        }
        let r = sqlx::query("SELECT doc FROM account_docs WHERE account_id = $1").bind(id).fetch_optional(&app.db).await?;
        let r = r.ok_or_else(|| fail(StatusCode::NOT_FOUND, "Esa cuenta aún no tiene datos guardados."))?;
        return Ok(Json(json!({ "doc": r.get::<Db<Value>, _>(0).0 })));
    }
    let q: String = f.q.trim().chars().take(80).collect();
    let like = format!("%{}%", q.replace('\\', "\\\\").replace('%', "\\%").replace('_', "\\_"));
    let from = format!("(SELECT {} FROM {t} t ORDER BY {order}) x", cols.replace('@', WHO));
    let find = "WHERE $1 = '%%' OR x::text ILIKE $1";
    let total: i64 = sqlx::query(&format!("SELECT count(*) FROM {from} {find}")).bind(&like).fetch_one(&app.db).await?.get(0);
    let page = f.page.clamp(0, (total - 1).max(0) / PAGE);
    let l = sqlx::query(&format!("SELECT row_to_json(x) FROM {from} {find} LIMIT {PAGE} OFFSET $2")).bind(&like).bind(page * PAGE).fetch_all(&app.db).await?;
    // en bruto: conserva el orden de las columnas
    let l: Vec<Box<RawValue>> = l.iter().map(|r| r.get::<Db<Box<RawValue>>, _>(0).0).collect();
    Ok(Json(json!({ "total": total, "page": page, "size": PAGE, "rows": l })))
}
