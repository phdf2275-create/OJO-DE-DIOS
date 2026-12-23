-- El Ojo de Dios: administración, configuración en vivo, envíos a jugadores, libro de movimientos y actividad.
ALTER TABLE accounts ADD COLUMN eco_blocked BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE accounts ADD COLUMN last_seen BIGINT NOT NULL DEFAULT 0;
ALTER TABLE accounts ADD COLUMN admin_note TEXT NOT NULL DEFAULT '';

CREATE TABLE admins (
  account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  role       TEXT NOT NULL,
  active     BOOLEAN NOT NULL DEFAULT TRUE,
  added_at   BIGINT NOT NULL
);
CREATE TABLE admin_log (
  id      BIGSERIAL PRIMARY KEY,
  at      BIGINT NOT NULL,
  account TEXT NOT NULL,
  name    TEXT NOT NULL,
  area    TEXT NOT NULL,
  what    TEXT NOT NULL,
  reason  TEXT NOT NULL DEFAULT ''
);
-- Una sola fila: lo que lee el juego en cada arranque.
CREATE TABLE live_config (
  id  INTEGER PRIMARY KEY CHECK (id = 1),
  rev BIGINT NOT NULL,
  doc JSON NOT NULL
);
INSERT INTO live_config VALUES (1, 1, '{}');

CREATE TABLE sanctions (
  id         BIGSERIAL PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  at         BIGINT NOT NULL,
  kind       TEXT NOT NULL,
  until      BIGINT,
  reason     TEXT NOT NULL,
  by_name    TEXT NOT NULL,
  lifted_at  BIGINT
);
CREATE INDEX sanctions_account ON sanctions (account_id);

-- Envíos: «buzon» lo reclama el jugador; «orden» lo aplica el juego en cuanto se conecta.
CREATE TABLE grants (
  id         BIGSERIAL PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  batch      TEXT NOT NULL,
  kind       TEXT NOT NULL,
  title      TEXT NOT NULL,
  segment    TEXT NOT NULL DEFAULT '',
  coins      BIGINT NOT NULL DEFAULT 0,
  gold       BIGINT NOT NULL DEFAULT 0,
  item_add   TEXT,
  item_del   TEXT,
  at         BIGINT NOT NULL,
  expires    BIGINT NOT NULL,
  state      TEXT NOT NULL DEFAULT 'pendiente',
  done_at    BIGINT
);
CREATE INDEX grants_account ON grants (account_id, state);
CREATE INDEX grants_batch ON grants (batch);

CREATE TABLE ledger (
  id         BIGSERIAL PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  at         BIGINT NOT NULL,
  kind       TEXT NOT NULL,
  coins      BIGINT NOT NULL,
  gold       BIGINT NOT NULL,
  items      TEXT[] NOT NULL DEFAULT '{}',
  state      TEXT NOT NULL DEFAULT 'completada'
);
CREATE INDEX ledger_at ON ledger (at DESC);
CREATE INDEX ledger_account ON ledger (account_id, at DESC);

CREATE TABLE reports (
  id     BIGSERIAL PRIMARY KEY,
  at     BIGINT NOT NULL,
  target TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  author TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  state  TEXT NOT NULL DEFAULT 'abierto'
);
CREATE TABLE approvals (
  id         BIGSERIAL PRIMARY KEY,
  at         BIGINT NOT NULL,
  author     TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  coins      BIGINT NOT NULL,
  gold       BIGINT NOT NULL,
  reason     TEXT NOT NULL
);
CREATE TABLE codes (
  code    TEXT PRIMARY KEY,
  coins   BIGINT NOT NULL,
  gold    BIGINT NOT NULL,
  uses    INTEGER NOT NULL DEFAULT 0,
  max     INTEGER NOT NULL,
  expires BIGINT NOT NULL,
  active  BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE TABLE code_uses (
  code       TEXT NOT NULL REFERENCES codes(code) ON DELETE CASCADE,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  PRIMARY KEY (code, account_id)
);
-- day = días desde 1970 (UTC)
CREATE TABLE activity (
  day        INTEGER NOT NULL,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  PRIMARY KEY (day, account_id)
);
CREATE TABLE daily (
  day     INTEGER PRIMARY KEY,
  matches BIGINT NOT NULL DEFAULT 0
);
CREATE TABLE weapon_stats (
  weapon TEXT PRIMARY KEY,
  uses   BIGINT NOT NULL DEFAULT 0,
  wins   BIGINT NOT NULL DEFAULT 0
);
CREATE TABLE pulse (
  at      BIGINT PRIMARY KEY,
  online  INTEGER NOT NULL,
  matches INTEGER NOT NULL
);

ALTER TABLE admins       ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_log    ENABLE ROW LEVEL SECURITY;
ALTER TABLE live_config  ENABLE ROW LEVEL SECURITY;
ALTER TABLE sanctions    ENABLE ROW LEVEL SECURITY;
ALTER TABLE grants       ENABLE ROW LEVEL SECURITY;
ALTER TABLE ledger       ENABLE ROW LEVEL SECURITY;
ALTER TABLE reports      ENABLE ROW LEVEL SECURITY;
ALTER TABLE approvals    ENABLE ROW LEVEL SECURITY;
ALTER TABLE codes        ENABLE ROW LEVEL SECURITY;
ALTER TABLE code_uses    ENABLE ROW LEVEL SECURITY;
ALTER TABLE activity     ENABLE ROW LEVEL SECURITY;
ALTER TABLE daily        ENABLE ROW LEVEL SECURITY;
ALTER TABLE weapon_stats ENABLE ROW LEVEL SECURITY;
ALTER TABLE pulse        ENABLE ROW LEVEL SECURITY;
