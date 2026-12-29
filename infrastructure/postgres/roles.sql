-- Crea los roles y las dos bases, y les pone su contraseña. Se puede ejecutar siempre.
-- Las contraseñas se leen de archivos con `comando`: nunca pasan por la línea de comandos.
\set ON_ERROR_STOP on
\set migrations_password `cat /run/secrets/postgres_migrations`
\set api_password `cat /run/secrets/postgres_api`
\set worker_password `cat /run/secrets/postgres_worker`

-- Ningún registro de consultas debe guardar una contraseña.
SET log_statement = 'none';
SET log_min_error_statement = 'panic';
SET log_min_duration_statement = -1;

SELECT format('CREATE ROLE %I LOGIN', role_name)
FROM (VALUES ('taskflow_migrations'), ('taskflow_api'), ('taskflow_worker')) AS expected (role_name)
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = role_name)
\gexec

ALTER ROLE taskflow_migrations PASSWORD :'migrations_password';
ALTER ROLE taskflow_api PASSWORD :'api_password' CONNECTION LIMIT 40;
ALTER ROLE taskflow_worker PASSWORD :'worker_password' CONNECTION LIMIT 10;

-- Ninguna consulta de un servicio puede esperar para siempre.
ALTER ROLE taskflow_api SET statement_timeout = '5s';
ALTER ROLE taskflow_api SET lock_timeout = '3s';
ALTER ROLE taskflow_api SET idle_in_transaction_session_timeout = '10s';
-- El turno de publicar vive en una conexión. Si la red la corta sin avisar, PostgreSQL lo nota en un minuto y no en dos
-- horas, y otra copia de la API puede tomarlo.
ALTER ROLE taskflow_api SET tcp_keepalives_idle = '30s';
ALTER ROLE taskflow_api SET tcp_keepalives_interval = '10s';
ALTER ROLE taskflow_api SET tcp_keepalives_count = 3;
-- Un mensaje que se reintenta hace esperar a todos: son tres intentos y cada consulta tiene 5 segundos.
ALTER ROLE taskflow_worker SET statement_timeout = '5s';
ALTER ROLE taskflow_worker SET lock_timeout = '3s';
ALTER ROLE taskflow_worker SET idle_in_transaction_session_timeout = '30s';
ALTER ROLE taskflow_migrations SET statement_timeout = '60s';
ALTER ROLE taskflow_migrations SET lock_timeout = '5s';

SELECT format('CREATE DATABASE %I OWNER taskflow_migrations', database_name)
FROM (VALUES ('taskflow_api'), ('taskflow_worker')) AS expected (database_name)
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = database_name)
\gexec

-- Cada servicio entra solo a su base.
REVOKE ALL ON DATABASE taskflow_api, taskflow_worker, postgres, template1 FROM PUBLIC;
GRANT CONNECT ON DATABASE taskflow_api TO taskflow_api;
GRANT CONNECT ON DATABASE taskflow_worker TO taskflow_worker;

\connect taskflow_api
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO taskflow_migrations;
GRANT USAGE ON SCHEMA public TO taskflow_api;
ALTER DEFAULT PRIVILEGES FOR ROLE taskflow_migrations IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO taskflow_api;
CREATE EXTENSION IF NOT EXISTS pg_stat_statements;

\connect taskflow_worker
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO taskflow_migrations;
GRANT USAGE ON SCHEMA public TO taskflow_worker;
ALTER DEFAULT PRIVILEGES FOR ROLE taskflow_migrations IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO taskflow_worker;
