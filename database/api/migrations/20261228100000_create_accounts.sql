-- migrate:up
CREATE TABLE users (
  id uuid PRIMARY KEY,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  email text NOT NULL UNIQUE CHECK (email = lower(email) AND char_length(email) <= 254),
  password_hash text NOT NULL,
  last_sequence bigint NOT NULL DEFAULT 0 CHECK (last_sequence >= 0),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);
COMMENT ON COLUMN users.last_sequence IS
'Número del último evento de la persona. Bloquear esta fila ordena sus cambios (ADR 0003).';

CREATE TABLE sessions (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  CONSTRAINT sessions_expiry_check CHECK (expires_at > created_at)
);
CREATE INDEX sessions_user_id_idx ON sessions (user_id);

CREATE TABLE refresh_tokens (
  token_hash bytea PRIMARY KEY CHECK (octet_length(token_hash) = 32),
  session_id uuid NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL,
  used_at timestamptz
);
COMMENT ON TABLE refresh_tokens IS
'Guarda el hash SHA-256, nunca el token. Los usados se conservan para detectar si alguien reutiliza uno.';
CREATE INDEX refresh_tokens_session_id_idx ON refresh_tokens (session_id);

CREATE TABLE sign_in_attempts (
  attempt_key bytea PRIMARY KEY CHECK (octet_length(attempt_key) = 32),
  failures integer NOT NULL CHECK (failures > 0),
  window_started_at timestamptz NOT NULL
);
COMMENT ON COLUMN sign_in_attempts.attempt_key IS
'HMAC-SHA-256 del correo y la IP. Es un seudónimo: sin la clave del servidor no se puede probar un correo.';

-- migrate:down
DROP TABLE sign_in_attempts;
DROP TABLE refresh_tokens;
DROP TABLE sessions;
DROP TABLE users;
