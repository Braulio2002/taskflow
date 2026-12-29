-- migrate:up
CREATE TABLE reports (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  time_zone text NOT NULL CHECK (char_length(time_zone) BETWEEN 1 AND 64),
  correlation_id uuid NOT NULL,
  sequence bigint NOT NULL CHECK (sequence > 0),
  requested_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  snapshot_sent_at timestamptz,
  calculated_at timestamptz,
  ready_at timestamptz,
  failed_at timestamptz,
  failure_code text,
  result jsonb,
  CONSTRAINT reports_result_check CHECK (
    (ready_at IS NULL) = (result IS NULL) AND (ready_at IS NULL) = (calculated_at IS NULL)
  ),
  CONSTRAINT reports_failure_code_check CHECK ((failed_at IS NULL) = (failure_code IS NULL)),
  CONSTRAINT reports_single_outcome_check CHECK (ready_at IS NULL OR failed_at IS NULL),
  CONSTRAINT reports_expiry_check CHECK (expires_at > requested_at)
);
COMMENT ON COLUMN reports.sequence IS
'Número del último evento que incluye el reporte. Un cambio posterior lo deja desactualizado.';
CREATE UNIQUE INDEX reports_user_id_in_progress_key ON reports (user_id)
WHERE ready_at IS NULL AND failed_at IS NULL;
CREATE INDEX reports_user_id_requested_at_idx ON reports (user_id, requested_at DESC);

-- migrate:down
DROP TABLE reports;
