-- migrate:up
CREATE TABLE tasks (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  title_search text NOT NULL,
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 4000),
  status text NOT NULL CHECK (status IN ('pending', 'in_progress', 'completed')),
  created_at timestamptz NOT NULL,
  started_at timestamptz,
  completed_at timestamptz,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  updated_at timestamptz NOT NULL,
  CONSTRAINT tasks_dates_match_status_check CHECK (
    CASE status
      WHEN 'pending' THEN started_at IS NULL AND completed_at IS NULL
      WHEN 'in_progress' THEN started_at IS NOT NULL AND completed_at IS NULL
      ELSE started_at IS NOT NULL AND completed_at IS NOT NULL
    END
  ),
  CONSTRAINT tasks_dates_order_check CHECK (started_at >= created_at AND completed_at >= started_at)
);
COMMENT ON COLUMN tasks.title_search IS 'Título sin tildes ni mayúsculas, el que usa la búsqueda.';
COMMENT ON COLUMN tasks.title IS
'La API valida 120 caracteres visibles y también este límite. No se sube: 500 títulos deben caber en un mensaje.';
CREATE INDEX tasks_user_id_status_created_at_idx ON tasks (user_id, status, created_at DESC, id DESC);

CREATE TABLE idempotency_keys (
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  idempotency_key uuid NOT NULL,
  request_hash bytea NOT NULL CHECK (octet_length(request_hash) = 32),
  task_id uuid NOT NULL,
  created_at timestamptz NOT NULL,
  PRIMARY KEY (user_id, idempotency_key)
);
COMMENT ON COLUMN idempotency_keys.task_id IS
'Sin clave foránea a propósito: si la tarea se borra, un reintento no debe volver a crearla.';

CREATE TABLE outbox_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_id uuid NOT NULL UNIQUE,
  user_id uuid NOT NULL,
  sequence bigint NOT NULL CHECK (sequence > 0),
  event_type text NOT NULL,
  task_id uuid,
  payload jsonb,
  correlation_id uuid NOT NULL,
  causation_id uuid,
  occurred_at timestamptz NOT NULL,
  published_at timestamptz,
  CONSTRAINT outbox_events_user_id_sequence_key UNIQUE (user_id, sequence),
  CONSTRAINT outbox_events_payload_check CHECK ((published_at IS NULL) = (payload IS NOT NULL))
);
COMMENT ON COLUMN outbox_events.user_id IS
'Sin clave foránea a propósito: el evento account.deleted debe sobrevivir a la cuenta.';
COMMENT ON COLUMN outbox_events.payload IS
'Se vacía cuando RabbitMQ confirma el evento, porque lleva títulos (privacidad).';
CREATE INDEX outbox_events_unpublished_idx ON outbox_events (id) WHERE published_at IS NULL;

-- migrate:down
DROP TABLE outbox_events;
DROP TABLE idempotency_keys;
DROP TABLE tasks;
