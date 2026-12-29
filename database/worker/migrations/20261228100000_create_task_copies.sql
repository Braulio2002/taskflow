-- migrate:up
CREATE TABLE owners (
  id uuid PRIMARY KEY,
  last_sequence bigint NOT NULL DEFAULT 0 CHECK (last_sequence >= 0),
  is_copy_complete boolean NOT NULL DEFAULT TRUE,
  snapshot_first_sequence bigint CHECK (snapshot_first_sequence > 0),
  updated_at timestamptz NOT NULL,
  CONSTRAINT owners_snapshot_in_progress_check CHECK (snapshot_first_sequence IS NULL OR NOT is_copy_complete)
);
COMMENT ON COLUMN owners.is_copy_complete IS
'Pasa a false cuando falta el número de un evento. Con la copia incompleta no se genera ningún reporte.';
COMMENT ON COLUMN owners.snapshot_first_sequence IS
'Número del primer lote de la copia que está llegando. Un hueco lo borra y anula esa copia (ADR 0003).';

CREATE TABLE task_copies (
  owner_id uuid NOT NULL REFERENCES owners (id) ON DELETE CASCADE,
  task_id uuid NOT NULL,
  title text NOT NULL,
  status text NOT NULL CHECK (status IN ('pending', 'in_progress', 'completed')),
  created_at timestamptz NOT NULL,
  completed_at timestamptz,
  PRIMARY KEY (owner_id, task_id),
  CONSTRAINT task_copies_completed_at_check CHECK ((status = 'completed') = (completed_at IS NOT NULL))
);

-- migrate:down
DROP TABLE task_copies;
DROP TABLE owners;
