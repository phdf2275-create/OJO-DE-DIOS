-- Bullet Storm Royale: base de datos de cuentas (SQLite3). Fechas en milisegundos.

CREATE TABLE IF NOT EXISTS cuentas (
  id            TEXT PRIMARY KEY,
  correo        TEXT NOT NULL UNIQUE,
  nombre        TEXT NOT NULL,
  id_publico    TEXT NOT NULL UNIQUE,          -- WSR-XXXX-XXXX
  clave_hash    TEXT NOT NULL,                 -- scrypt: la contraseña nunca se guarda
  codigo_hash   TEXT NOT NULL,                 -- código de recuperación, también cifrado
  fallos        INTEGER NOT NULL DEFAULT 0,
  nivel_bloqueo INTEGER NOT NULL DEFAULT 0,
  bloqueada_hasta INTEGER NOT NULL DEFAULT 0,
  creada        INTEGER NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS sesiones (
  token_hash TEXT PRIMARY KEY,
  cuenta     TEXT NOT NULL REFERENCES cuentas(id) ON DELETE CASCADE,
  caduca     INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS sesiones_cuenta ON sesiones (cuenta);

-- Guardado completo: perfil, monedas, inventario, equipo, estadísticas, amigos, pase, misiones, eventos y ajustes.
CREATE TABLE IF NOT EXISTS guardados (
  cuenta      TEXT PRIMARY KEY REFERENCES cuentas(id) ON DELETE CASCADE,
  rev         INTEGER NOT NULL,
  doc         TEXT NOT NULL CHECK (json_valid(doc)),
  puntos      INTEGER NOT NULL DEFAULT 0,
  victorias   INTEGER NOT NULL DEFAULT 0,
  kills       INTEGER NOT NULL DEFAULT 0,
  muertes     INTEGER NOT NULL DEFAULT 0,
  dano        INTEGER NOT NULL DEFAULT 0,
  partidas    INTEGER NOT NULL DEFAULT 0,
  rango       TEXT NOT NULL DEFAULT '',
  division    INTEGER NOT NULL DEFAULT 0,
  nivel       INTEGER NOT NULL DEFAULT 1,
  actualizado INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS guardados_puntos    ON guardados (puntos DESC);
CREATE INDEX IF NOT EXISTS guardados_victorias ON guardados (victorias DESC);
CREATE INDEX IF NOT EXISTS guardados_kills     ON guardados (kills DESC);
CREATE INDEX IF NOT EXISTS guardados_dano      ON guardados (dano DESC);

-- Versiones anteriores del guardado, para poder volver atrás.
CREATE TABLE IF NOT EXISTS versiones (
  cuenta TEXT NOT NULL REFERENCES cuentas(id) ON DELETE CASCADE,
  rev    INTEGER NOT NULL,
  doc    TEXT NOT NULL,
  fecha  INTEGER NOT NULL,
  PRIMARY KEY (cuenta, rev)
) STRICT;

-- Todo lo que la cuenta ha tenido alguna vez: armas, ropa, apariencias, piezas, pinturas…
CREATE TABLE IF NOT EXISTS objetos (
  cuenta   TEXT NOT NULL REFERENCES cuentas(id) ON DELETE CASCADE,
  tipo     TEXT NOT NULL,
  objeto   TEXT NOT NULL,
  obtenido INTEGER NOT NULL,
  PRIMARY KEY (cuenta, tipo, objeto)
) STRICT;

-- Cada cambio de saldo.
CREATE TABLE IF NOT EXISTS movimientos (
  id       INTEGER PRIMARY KEY,
  cuenta   TEXT NOT NULL REFERENCES cuentas(id) ON DELETE CASCADE,
  moneda   TEXT NOT NULL,
  cambio   REAL NOT NULL,
  saldo    REAL NOT NULL,
  fecha    INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS movimientos_cuenta ON movimientos (cuenta, fecha);

-- Historial entero de partidas (el juego sólo conserva las 60 últimas).
CREATE TABLE IF NOT EXISTS partidas (
  cuenta TEXT NOT NULL REFERENCES cuentas(id) ON DELETE CASCADE,
  fecha  INTEGER NOT NULL,
  datos  TEXT NOT NULL CHECK (json_valid(datos)),
  PRIMARY KEY (cuenta, fecha)
) STRICT;