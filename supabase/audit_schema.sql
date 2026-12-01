-- Read-only schema audit. Run in the Supabase SQL editor before the incremental migration.

with expected(name) as (
  values
    ('admin_users'),
    ('clients'),
    ('contact_requests'),
    ('projects'),
    ('project_updates'),
    ('contact_request_rate_limits'),
    ('public_projects')
)
select
  expected.name,
  relation.relkind,
  coalesce(relation.relrowsecurity, false) as rls_enabled,
  coalesce(relation.relforcerowsecurity, false) as rls_forced
from expected
left join pg_namespace namespace on namespace.nspname = 'public'
left join pg_class relation
  on relation.relnamespace = namespace.oid
  and relation.relname = expected.name
order by expected.name;

select table_name, column_name, data_type, is_nullable, column_default
from information_schema.columns
where table_schema = 'public'
  and table_name in (
    'admin_users', 'clients', 'contact_requests', 'projects',
    'project_updates', 'contact_request_rate_limits'
  )
order by table_name, ordinal_position;

select schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
from pg_policies
where schemaname = 'public'
  and tablename in (
    'admin_users', 'clients', 'contact_requests', 'projects',
    'project_updates', 'contact_request_rate_limits'
  )
order by tablename, policyname;

select
  namespace.nspname as schema_name,
  proc.proname as function_name,
  pg_get_function_identity_arguments(proc.oid) as arguments,
  proc.prosecdef as security_definer,
  proc.proconfig as function_settings,
  pg_get_functiondef(proc.oid) as definition
from pg_proc proc
join pg_namespace namespace on namespace.oid = proc.pronamespace
where namespace.nspname = 'public'
  and proc.proname in ('is_admin', 'set_updated_at', 'consume_contact_request_rate_limit')
order by proc.proname;

select
  trig.tgname as trigger_name,
  relation.relname as table_name,
  pg_get_triggerdef(trig.oid) as definition
from pg_trigger trig
join pg_class relation on relation.oid = trig.tgrelid
join pg_namespace namespace on namespace.oid = relation.relnamespace
where namespace.nspname = 'public'
  and not trig.tgisinternal
  and relation.relname in ('clients', 'contact_requests', 'projects', 'project_updates')
order by relation.relname, trigger.tgname;

select
  grantee, table_name, privilege_type
from information_schema.role_table_grants
where table_schema = 'public'
  and table_name in (
    'admin_users', 'clients', 'contact_requests', 'projects',
    'project_updates', 'contact_request_rate_limits', 'public_projects'
  )
order by table_name, grantee, privilege_type;
