-- Rompe a propósito cada CHECK, UNIQUE y clave foránea de la base del worker, y exige que la rechace la
-- restricción esperada.
\ir expect-violation.sql

INSERT INTO owners (id, last_sequence, updated_at) VALUES ('00000000-0000-7000-8000-000000000001', 1, now());

SELECT pg_temp.expect_violation('owners_last_sequence_check', $$UPDATE owners SET last_sequence = -1$$);
SELECT pg_temp.expect_violation('owners_snapshot_first_sequence_check',
  $$UPDATE owners SET is_copy_complete = FALSE, snapshot_first_sequence = 0$$);
SELECT pg_temp.expect_violation('owners_snapshot_in_progress_check', $$UPDATE owners SET snapshot_first_sequence = 1$$);

CREATE FUNCTION pg_temp.new_copy(status text, completed_at timestamptz) RETURNS void LANGUAGE sql AS $$
  INSERT INTO task_copies (owner_id, task_id, title, status, created_at, completed_at)
  VALUES ('00000000-0000-7000-8000-000000000001', uuidv7(), 'a', status, now(), completed_at)
$$;
SELECT pg_temp.expect_violation('task_copies_status_check', $$SELECT pg_temp.new_copy('archived', NULL)$$);
SELECT pg_temp.expect_violation('task_copies_completed_at_check', $$SELECT pg_temp.new_copy('completed', NULL)$$);
SELECT pg_temp.expect_violation('task_copies_completed_at_check', $$SELECT pg_temp.new_copy('pending', now())$$);


SELECT pg_temp.new_copy('pending', NULL);
SELECT pg_temp.expect_violation('task_copies_owner_id_fkey', $$UPDATE task_copies SET owner_id = uuidv7()$$);
SELECT pg_temp.expect_violation('report_files_owner_id_fkey',
  $$INSERT INTO report_files (report_id, owner_id, created_at) VALUES (uuidv7(), uuidv7(), now())$$);
INSERT INTO report_files (report_id, owner_id, created_at) SELECT uuidv7(), id, now() FROM owners;
DELETE FROM owners;
SELECT pg_temp.expect_rows('deleting an owner deletes their copy and forgets their files', 'task_copies 0 report_files 0',
  format('task_copies %s report_files %s', (SELECT count(*) FROM task_copies), (SELECT count(*) FROM report_files)));

SELECT pg_temp.expect_all_covered();
