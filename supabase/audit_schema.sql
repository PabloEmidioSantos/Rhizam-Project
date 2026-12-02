
-- Read-only schema and onboarding audit.
-- Run in the Supabase SQL Editor before applying a migration.

-- 1. Check expected tables and views
WITH expected(name) AS (
  VALUES
    ('admin_users'),
    ('clients'),
    ('contact_requests'),
    ('projects'),
    ('project_updates'),
    ('contact_request_rate_limits'),
    ('public_projects')
)
SELECT
  expected.name,
  relation.relkind,
  COALESCE(relation.relrowsecurity, false) AS rls_enabled,
  COALESCE(relation.relforcerowsecurity, false) AS rls_forced
FROM expected
LEFT JOIN pg_namespace namespace
  ON namespace.nspname = 'public'
LEFT JOIN pg_class relation
  ON relation.relnamespace = namespace.oid
  AND relation.relname = expected.name
ORDER BY expected.name;

-- 2. Check columns
SELECT
  table_name,
  column_name,
  data_type,
  is_nullable,
  column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN (
    'admin_users',
    'clients',
    'contact_requests',
    'projects',
    'project_updates',
    'contact_request_rate_limits'
  )
ORDER BY table_name, ordinal_position;

-- 3. Check RLS policies
SELECT
  schemaname,
  tablename,
  policyname,
  permissive,
  roles,
  cmd,
  qual,
  with_check
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN (
    'admin_users',
    'clients',
    'contact_requests',
    'projects',
    'project_updates',
    'contact_request_rate_limits'
  )
ORDER BY tablename, policyname;

-- 4. Check functions
SELECT
  namespace.nspname AS schema_name,
  proc.proname AS function_name,
  pg_get_function_identity_arguments(proc.oid) AS arguments,
  proc.prosecdef AS security_definer,
  proc.proconfig AS function_settings,
  pg_get_functiondef(proc.oid) AS definition
FROM pg_proc proc
JOIN pg_namespace namespace
  ON namespace.oid = proc.pronamespace
WHERE namespace.nspname = 'public'
  AND proc.proname IN (
    'is_admin',
    'set_updated_at',
    'consume_contact_request_rate_limit',
    'complete_client_onboarding'
  )
ORDER BY proc.proname;

-- 5. Check triggers
SELECT
  trig.tgname AS trigger_name,
  relation.relname AS table_name,
  pg_get_triggerdef(trig.oid) AS definition
FROM pg_trigger trig
JOIN pg_class relation
  ON relation.oid = trig.tgrelid
JOIN pg_namespace namespace
  ON namespace.oid = relation.relnamespace
WHERE namespace.nspname = 'public'
  AND NOT trig.tgisinternal
  AND relation.relname IN (
    'clients',
    'contact_requests',
    'projects',
    'project_updates'
  )
ORDER BY relation.relname, trig.tgname;

-- 6. Check table permissions
SELECT
  grantee,
  table_name,
  privilege_type
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
  AND table_name IN (
    'admin_users',
    'clients',
    'contact_requests',
    'projects',
    'project_updates',
    'contact_request_rate_limits',
    'public_projects'
  )
ORDER BY table_name, grantee, privilege_type;

-- 7. Check whether the migration ledger exists
SELECT to_regclass('supabase_migrations.schema_migrations') AS migration_ledger;

-- Run this query only if the previous result is not NULL.
SELECT version, name
FROM supabase_migrations.schema_migrations
WHERE version IN ('202611190001', '202612020001')
ORDER BY version;

-- 8. Check client/project constraints and indexes
SELECT
  relation.relname AS table_name,
  constraint_info.conname AS constraint_name,
  constraint_info.contype AS constraint_type,
  pg_get_constraintdef(constraint_info.oid) AS definition
FROM pg_constraint constraint_info
JOIN pg_class relation
  ON relation.oid = constraint_info.conrelid
JOIN pg_namespace namespace
  ON namespace.oid = relation.relnamespace
WHERE namespace.nspname = 'public'
  AND relation.relname IN ('clients', 'projects')
ORDER BY relation.relname, constraint_info.conname;

SELECT
  tablename,
  indexname,
  indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND tablename IN ('clients', 'projects')
ORDER BY tablename, indexname;

-- 9. Check all onboarding function overloads, owner, settings, and effective grants
SELECT
  proc.oid::regprocedure AS function_signature,
  pg_get_function_identity_arguments(proc.oid) AS identity_arguments,
  proc.prosecdef AS security_definer,
  proc.proowner::regrole AS function_owner,
  proc.proconfig AS function_settings,
  COALESCE((
    SELECT bool_or(acl.grantee = 0)
    FROM aclexplode(COALESCE(proc.proacl, acldefault('f', proc.proowner))) acl
    WHERE acl.privilege_type = 'EXECUTE'
  ), false) AS public_has_execute,
  has_function_privilege('anon', proc.oid, 'EXECUTE') AS anon_can_execute,
  has_function_privilege('authenticated', proc.oid, 'EXECUTE') AS authenticated_can_execute,
  has_function_privilege('service_role', proc.oid, 'EXECUTE') AS service_role_can_execute
FROM pg_proc proc
JOIN pg_namespace namespace
  ON namespace.oid = proc.pronamespace
WHERE namespace.nspname = 'public'
  AND proc.proname = 'complete_client_onboarding'
ORDER BY identity_arguments;
