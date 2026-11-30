-- TRUNCATE bypasses RLS; REFERENCES and TRIGGER are not needed by API clients.
-- Remove these privileges from existing public tables without changing SELECT/INSERT/UPDATE/DELETE grants.
REVOKE TRUNCATE, REFERENCES, TRIGGER ON ALL TABLES IN SCHEMA public
FROM anon, authenticated;

-- Prevent future public tables created by the application migration owner from inheriting them.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLES FROM anon, authenticated;
