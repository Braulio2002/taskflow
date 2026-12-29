-- migrate:up
CREATE TABLE report_files (
  report_id uuid PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES owners (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL
);
COMMENT ON TABLE report_files IS
'De quién es cada archivo de la carpeta de reportes, para borrarlos con su cuenta o a los 30 días.';
CREATE INDEX report_files_owner_id_idx ON report_files (owner_id);
CREATE INDEX report_files_created_at_idx ON report_files (created_at);

-- migrate:down
DROP TABLE report_files;
