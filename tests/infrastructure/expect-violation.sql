-- Ayudas de las pruebas de restricciones. Viven en el esquema temporal y desaparecen al cerrar la conexión.
\set ON_ERROR_STOP on
CREATE TEMP TABLE covered (name text PRIMARY KEY);

-- Ejecuta una sentencia y exige que falle por esa restricción y no por otra. El último dato es la regla que demuestra.
CREATE FUNCTION pg_temp.expect_violation(expected text, statement text, rule text DEFAULT '')
RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  violated text;
BEGIN
  BEGIN
    EXECUTE statement;
  EXCEPTION WHEN integrity_constraint_violation THEN
    GET STACKED DIAGNOSTICS violated = CONSTRAINT_NAME;
  END;
  IF violated IS DISTINCT FROM expected THEN
    RAISE EXCEPTION 'expected %, got %', expected, coalesce(violated, 'no error');
  END IF;
  INSERT INTO covered VALUES (expected) ON CONFLICT DO NOTHING;
  RETURN 'ok    ' || ltrim(rule || ' ') || expected;
END
$$;

CREATE FUNCTION pg_temp.expect_rows(description text, expected text, actual text)
RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  IF actual IS DISTINCT FROM expected THEN
    RAISE EXCEPTION '%: expected %, got %', description, expected, actual;
  END IF;
  RETURN 'ok    ' || description;
END
$$;

-- Un CHECK, un UNIQUE o una clave foránea sin prueba hace fallar esta función.
CREATE FUNCTION pg_temp.expect_all_covered() RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  missing text;
BEGIN
  SELECT string_agg(name, ', ' ORDER BY name) INTO missing
  FROM (
    SELECT conname::text AS name FROM pg_constraint
    WHERE connamespace = 'public'::regnamespace AND contype IN ('c', 'u', 'f')
    UNION
    SELECT i.indexrelid::regclass::text FROM pg_index AS i
    INNER JOIN pg_class AS c ON i.indexrelid = c.oid
    WHERE c.relnamespace = 'public'::regnamespace AND i.indisunique AND NOT i.indisprimary
    EXCEPT
    SELECT name FROM covered
  ) AS untested;
  IF missing IS NOT NULL THEN
    RAISE EXCEPTION 'constraints without a test: %', missing;
  END IF;
  RETURN 'ok    every rule has a test';
END
$$;
