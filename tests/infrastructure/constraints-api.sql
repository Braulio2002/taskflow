-- Rompe a propósito cada CHECK, UNIQUE y clave foránea de la base de la API, y exige que la rechace la
-- restricción esperada.
\ir expect-violation.sql

INSERT INTO users (id, name, email, password_hash, created_at, updated_at)
VALUES ('00000000-0000-7000-8000-000000000001', 'Ana Ñahui', 'ana@example.com', 'hash', now(), now());
INSERT INTO sessions (id, user_id, created_at, expires_at)
VALUES ('00000000-0000-7000-8000-000000000002', '00000000-0000-7000-8000-000000000001', now(), now() + interval '30 days');

-- BR-04: un título con 66 emojis de 3 puntos de código entra; con 67 ya no.
INSERT INTO tasks (id, user_id, title, title_search, status, created_at, updated_at)
VALUES (uuidv7(), '00000000-0000-7000-8000-000000000001', repeat('👩‍🚀', 66), '', 'pending', now(), now());

CREATE FUNCTION pg_temp.new_user(name text, email text, last_sequence bigint) RETURNS void LANGUAGE sql AS $$
  INSERT INTO users (id, name, email, password_hash, last_sequence, created_at, updated_at)
  VALUES (uuidv7(), name, email, 'hash', last_sequence, now(), now())
$$;
SELECT pg_temp.expect_violation('users_name_check', $$SELECT pg_temp.new_user('', 'b@example.com', 0)$$);
SELECT pg_temp.expect_violation('users_name_check', $$SELECT pg_temp.new_user(repeat('a', 81), 'b@example.com', 0)$$, 'BR-04');
SELECT pg_temp.expect_violation('users_email_check', $$SELECT pg_temp.new_user('Beto', 'Beto@example.com', 0)$$);
SELECT pg_temp.expect_violation('users_email_key', $$SELECT pg_temp.new_user('Beto', 'ana@example.com', 0)$$);
SELECT pg_temp.expect_violation('users_last_sequence_check', $$SELECT pg_temp.new_user('Beto', 'b@example.com', -1)$$);

SELECT pg_temp.expect_violation('sessions_expiry_check',
  $$UPDATE sessions SET expires_at = created_at$$);
SELECT pg_temp.expect_violation('refresh_tokens_token_hash_check',
  $$INSERT INTO refresh_tokens (token_hash, session_id, created_at)
    VALUES ('\x00', '00000000-0000-7000-8000-000000000002', now())$$);
SELECT pg_temp.expect_violation('sign_in_attempts_attempt_key_check',
  $$INSERT INTO sign_in_attempts (attempt_key, failures, window_started_at) VALUES ('\x00', 1, now())$$);
SELECT pg_temp.expect_violation('sign_in_attempts_failures_check',
  $$INSERT INTO sign_in_attempts (attempt_key, failures, window_started_at) VALUES (sha256('a'), 0, now())$$);

CREATE FUNCTION pg_temp.new_task(title text, status text, started interval, completed interval)
RETURNS void LANGUAGE sql AS $$
  INSERT INTO tasks (id, user_id, title, title_search, status, created_at, started_at, completed_at, updated_at)
  VALUES (uuidv7(), '00000000-0000-7000-8000-000000000001', title, '', status, now(), now() + started, now() + completed, now())
$$;
SELECT pg_temp.expect_violation('tasks_title_check',
  $$SELECT pg_temp.new_task(repeat('👩‍🚀', 67), 'pending', NULL, NULL)$$, 'BR-04');
SELECT pg_temp.expect_violation('tasks_status_check', $$SELECT pg_temp.new_task('a', 'archived', '1 hour', '2 hours')$$);
SELECT pg_temp.expect_violation('tasks_dates_match_status_check',
  $$SELECT pg_temp.new_task('a', 'completed', '1 hour', NULL)$$);
SELECT pg_temp.expect_violation('tasks_dates_order_check',
  $$SELECT pg_temp.new_task('a', 'completed', '2 hours', '1 hour')$$, 'BR-09');
SELECT pg_temp.expect_violation('tasks_description_check', $$UPDATE tasks SET description = repeat('a', 4001)$$, 'BR-04');
SELECT pg_temp.expect_violation('tasks_version_check', $$UPDATE tasks SET version = 0$$);
SELECT pg_temp.expect_violation('idempotency_keys_request_hash_check',
  $$INSERT INTO idempotency_keys (user_id, idempotency_key, request_hash, task_id, created_at)
    VALUES ('00000000-0000-7000-8000-000000000001', uuidv4(), '\x00', uuidv7(), now())$$);

CREATE FUNCTION pg_temp.new_event(event uuid, sequence bigint, payload jsonb, published timestamptz)
RETURNS void LANGUAGE sql AS $$
  INSERT INTO outbox_events (event_id, user_id, sequence, event_type, payload, correlation_id, occurred_at, published_at)
  VALUES (event, '00000000-0000-7000-8000-000000000001', sequence, 'task.created', payload, uuidv4(), now(), published)
$$;
SELECT pg_temp.new_event('00000000-0000-7000-8000-00000000000e', 1, '{}', NULL);
SELECT pg_temp.expect_violation('outbox_events_event_id_key',
  $$SELECT pg_temp.new_event('00000000-0000-7000-8000-00000000000e', 2, '{}', NULL)$$);
SELECT pg_temp.expect_violation('outbox_events_user_id_sequence_key', $$SELECT pg_temp.new_event(uuidv7(), 1, '{}', NULL)$$);
SELECT pg_temp.expect_violation('outbox_events_sequence_check', $$SELECT pg_temp.new_event(uuidv7(), 0, '{}', NULL)$$);
SELECT pg_temp.expect_violation('outbox_events_payload_check', $$SELECT pg_temp.new_event(uuidv7(), 2, NULL, NULL)$$);
SELECT pg_temp.expect_violation('outbox_events_payload_check', $$SELECT pg_temp.new_event(uuidv7(), 2, '{}', now())$$);

INSERT INTO reports (id, user_id, time_zone, correlation_id, sequence, requested_at, expires_at)
VALUES (uuidv7(), '00000000-0000-7000-8000-000000000001', 'America/Lima', uuidv4(), 1, now(), now() + interval '30 seconds');
SELECT pg_temp.expect_violation('reports_user_id_in_progress_key',
  $$INSERT INTO reports (id, user_id, time_zone, correlation_id, sequence, requested_at, expires_at)
    SELECT uuidv7(), user_id, time_zone, uuidv4(), 2, requested_at, expires_at FROM reports$$, 'BR-07');
SELECT pg_temp.expect_violation('reports_time_zone_check', $$UPDATE reports SET time_zone = ''$$);
SELECT pg_temp.expect_violation('reports_sequence_check', $$UPDATE reports SET sequence = 0$$);
SELECT pg_temp.expect_violation('reports_expiry_check', $$UPDATE reports SET expires_at = requested_at$$);
SELECT pg_temp.expect_violation('reports_result_check', $$UPDATE reports SET ready_at = now(), calculated_at = now()$$);
SELECT pg_temp.expect_violation('reports_failure_code_check', $$UPDATE reports SET failed_at = now()$$);
SELECT pg_temp.expect_violation('reports_single_outcome_check',
  $$UPDATE reports SET ready_at = now(), calculated_at = now(), result = '{}', failed_at = now(), failure_code = 'REPORT_TIMED_OUT'$$);


-- Nada queda a nombre de una persona o una sesión que no existe.
SELECT pg_temp.expect_violation('sessions_user_id_fkey', $$UPDATE sessions SET user_id = uuidv7()$$);
SELECT pg_temp.expect_violation('tasks_user_id_fkey', $$UPDATE tasks SET user_id = uuidv7()$$);
SELECT pg_temp.expect_violation('reports_user_id_fkey', $$UPDATE reports SET user_id = uuidv7()$$);
SELECT pg_temp.expect_violation('refresh_tokens_session_id_fkey',
  $$INSERT INTO refresh_tokens (token_hash, session_id, created_at) VALUES (sha256('a'), uuidv7(), now())$$);
SELECT pg_temp.expect_violation('idempotency_keys_user_id_fkey',
  $$INSERT INTO idempotency_keys (user_id, idempotency_key, request_hash, task_id, created_at)
    VALUES (uuidv7(), uuidv4(), sha256('a'), uuidv7(), now())$$);

-- Al borrar a la persona se borra lo suyo. Sus eventos se quedan: falta avisar al worker.
INSERT INTO refresh_tokens (token_hash, session_id, created_at)
VALUES (sha256('a'), '00000000-0000-7000-8000-000000000002', now());
INSERT INTO idempotency_keys (user_id, idempotency_key, request_hash, task_id, created_at)
VALUES ('00000000-0000-7000-8000-000000000001', uuidv4(), sha256('a'), uuidv7(), now());
DELETE FROM users;
SELECT pg_temp.expect_rows(
  'deleting a person deletes what is theirs and keeps their events',
  'sessions 0, refresh_tokens 0, tasks 0, idempotency_keys 0, reports 0, outbox_events 1',
  format('sessions %s, refresh_tokens %s, tasks %s, idempotency_keys %s, reports %s, outbox_events %s',
    (SELECT count(*) FROM sessions), (SELECT count(*) FROM refresh_tokens), (SELECT count(*) FROM tasks),
    (SELECT count(*) FROM idempotency_keys), (SELECT count(*) FROM reports), (SELECT count(*) FROM outbox_events)));

SELECT pg_temp.expect_all_covered();
