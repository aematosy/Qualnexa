-- Takes the database of Qualnexa 1.35.0 (schema 11) back to the one of 1.34.x (schema 9).
-- Without it, 1.34.x refuses to start. Run it with the server stopped: docs/PUBLICAR.md.
-- The apps stay connected. What is lost: the history of permissions and the detail of the activity of the apps.
-- 1.34.x has no separate permission for the code: every app that stays connected can ask for it again.
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('qualnexa:migrations', 0));
DO $$ BEGIN
  IF (SELECT max(version) FROM schema_migrations) IS DISTINCT FROM 11 THEN RAISE EXCEPTION 'This is only for schema 11.'; END IF;
END $$;
DROP TABLE app_consents;
DROP TABLE app_grants;
ALTER TABLE app_connections DROP COLUMN grant_id, DROP COLUMN scopes;
DELETE FROM security_events WHERE kind IN ('APP_CONNECTED', 'APP_REFUSED', 'APP_DISCONNECTED', 'APP_ACCESS_CHANGED', 'APP_CALL');
ALTER TABLE security_events DROP COLUMN client, DROP COLUMN operation, DROP COLUMN target, DROP COLUMN scope, DROP COLUMN outcome, DROP COLUMN protocol, DROP COLUMN latency_ms, DROP COLUMN request_id;
DELETE FROM schema_migrations WHERE version IN (10, 11);
COMMIT;
