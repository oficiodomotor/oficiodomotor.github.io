-- PostgreSQL grants EXECUTE on new functions to PUBLIC by default.
-- A schema-specific default ACL cannot remove this global grant. Revoke it
-- globally for functions created by the application migration owner (postgres).
-- New RPCs and policy helper functions must receive explicit EXECUTE grants.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres
REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

-- The service_role API key needs application DML only where explicitly granted.
-- Table-maintenance and structural privileges are not needed by Edge Functions.
REVOKE TRUNCATE, REFERENCES, TRIGGER, MAINTAIN
ON ALL TABLES IN SCHEMA public
FROM service_role;

-- Keep future application tables equally restricted without changing the
-- existing SELECT/INSERT/UPDATE/DELETE grants for service_role.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
REVOKE TRUNCATE, REFERENCES, TRIGGER, MAINTAIN
ON TABLES FROM service_role;
