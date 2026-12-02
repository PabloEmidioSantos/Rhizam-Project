
-- Read-only schema audit.
-- Run in the Supabase SQL Editor before the incremental migration.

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
    'consume_contact_request_rate_limit'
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
