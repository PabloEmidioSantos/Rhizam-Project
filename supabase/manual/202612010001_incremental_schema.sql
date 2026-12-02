
BEGIN;

-- =========================================================
-- 1. EXTENSOES
-- =========================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;


-- =========================================================
-- 2. TABELAS PRINCIPAIS
-- =========================================================

CREATE TABLE IF NOT EXISTS public.admin_users (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  granted_at timestamptz NOT NULL DEFAULT now(),
  granted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS public.clients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id uuid UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 160),
  email text NOT NULL CHECK (char_length(btrim(email)) BETWEEN 3 AND 254),
  company text CHECK (company IS NULL OR char_length(company) <= 160),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE RESTRICT,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 2 AND 180),
  description text CHECK (description IS NULL OR char_length(description) <= 5000),
  public_summary text CHECK (public_summary IS NULL OR char_length(public_summary) <= 1000),
  status text NOT NULL DEFAULT 'planning'
    CHECK (status IN ('planning', 'in_progress', 'review', 'completed', 'paused')),
  progress integer NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
  is_portfolio boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (NOT is_portfolio OR public_summary IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS public.project_updates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 2 AND 180),
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 3 AND 5000),
  is_visible_to_client boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.contact_request_rate_limits (
  visitor_fingerprint text PRIMARY KEY
    CHECK (visitor_fingerprint ~ '^[0-9a-f]{64}$'),
  window_started_at timestamptz NOT NULL DEFAULT now(),
  request_count integer NOT NULL DEFAULT 1
    CHECK (request_count > 0)
);


-- =========================================================
-- 3. COMPATIBILIDADE COM contact_requests EXISTENTE
-- IMPORTANTE: PRESERVA O ID BIGINT E OS REGISTROS EXISTENTES
-- =========================================================

ALTER TABLE public.contact_requests
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'new';

ALTER TABLE public.contact_requests
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.contact_requests'::regclass
      AND conname = 'contact_requests_status_check'
  ) THEN
    ALTER TABLE public.contact_requests
      ADD CONSTRAINT contact_requests_status_check
      CHECK (status IN ('new', 'contacted', 'qualified', 'closed', 'spam'));
  END IF;
END;
$$;


-- =========================================================
-- 4. INDICES
-- =========================================================

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_index AS index_info
    JOIN pg_attribute AS column_info
      ON column_info.attrelid = index_info.indrelid
      AND column_info.attname = 'auth_user_id'
      AND NOT column_info.attisdropped
    WHERE index_info.indrelid = 'public.clients'::regclass
      AND index_info.indisunique
      AND index_info.indisvalid
      AND index_info.indnkeyatts = 1
      AND index_info.indkey[0] = column_info.attnum
      AND index_info.indexprs IS NULL
      AND index_info.indpred IS NULL
  ) THEN
    EXECUTE 'CREATE UNIQUE INDEX clients_auth_user_id_unique ON public.clients(auth_user_id)';
  END IF;
END;
$$;

CREATE UNIQUE INDEX IF NOT EXISTS clients_email_lower_unique
  ON public.clients(lower(email));

CREATE INDEX IF NOT EXISTS clients_created_at_idx
  ON public.clients(created_at DESC);

CREATE INDEX IF NOT EXISTS contact_requests_status_created_idx
  ON public.contact_requests(status, created_at DESC);

CREATE INDEX IF NOT EXISTS projects_client_created_idx
  ON public.projects(client_id, created_at DESC);

CREATE INDEX IF NOT EXISTS projects_portfolio_idx
  ON public.projects(created_at DESC)
  WHERE is_portfolio AND status = 'completed';

CREATE INDEX IF NOT EXISTS project_updates_project_created_idx
  ON public.project_updates(project_id, created_at DESC);


-- =========================================================
-- 5. FUNCAO DE ATUALIZACAO AUTOMATICA
-- =========================================================

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;


-- =========================================================
-- 6. FUNCAO DE VERIFICACAO DE ADMINISTRADOR
-- =========================================================

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.admin_users
    WHERE user_id = (SELECT auth.uid())
  );
$$;


-- =========================================================
-- 7. FUNCAO DE LIMITE DE ENVIOS DO FORMULARIO
-- =========================================================

CREATE OR REPLACE FUNCTION public.consume_contact_request_rate_limit(
  p_visitor_fingerprint text,
  p_max_requests integer DEFAULT 5,
  p_window_seconds integer DEFAULT 3600
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  current_count integer;
BEGIN
  IF p_visitor_fingerprint !~ '^[0-9a-f]{64}$'
    OR p_max_requests < 1
    OR p_window_seconds < 1
    OR p_window_seconds > 86400 THEN
    RAISE EXCEPTION 'Invalid rate limit parameters';
  END IF;

  DELETE FROM public.contact_request_rate_limits
  WHERE window_started_at < now() - interval '2 days';

  INSERT INTO public.contact_request_rate_limits AS current_limit
    (visitor_fingerprint, window_started_at, request_count)
  VALUES
    (p_visitor_fingerprint, now(), 1)
  ON CONFLICT (visitor_fingerprint) DO UPDATE
  SET
    window_started_at = CASE
      WHEN now() - current_limit.window_started_at
        >= make_interval(secs => p_window_seconds)
      THEN now()
      ELSE current_limit.window_started_at
    END,
    request_count = CASE
      WHEN now() - current_limit.window_started_at
        >= make_interval(secs => p_window_seconds)
      THEN 1
      ELSE current_limit.request_count + 1
    END
  RETURNING request_count INTO current_count;

  RETURN current_count <= p_max_requests;
END;
$$;


-- =========================================================
-- 8. TRIGGERS
-- =========================================================

DO $$
DECLARE
  target_table text;
  trigger_name text;
BEGIN
  FOREACH target_table IN ARRAY ARRAY[
    'clients',
    'contact_requests',
    'projects',
    'project_updates'
  ]
  LOOP
    trigger_name := target_table || '_set_updated_at';

    IF NOT EXISTS (
      SELECT 1
      FROM pg_trigger
      WHERE tgname = trigger_name
        AND tgrelid = format('public.%I', target_table)::regclass
        AND NOT tgisinternal
    ) THEN
      EXECUTE format(
        'CREATE TRIGGER %I
         BEFORE UPDATE ON public.%I
         FOR EACH ROW
         EXECUTE FUNCTION public.set_updated_at()',
        trigger_name,
        target_table
      );
    END IF;
  END LOOP;
END;
$$;


-- =========================================================
-- 9. ROW LEVEL SECURITY
-- =========================================================

ALTER TABLE public.admin_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contact_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_updates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contact_request_rate_limits ENABLE ROW LEVEL SECURITY;


-- =========================================================
-- 10. SUBSTITUICAO DAS POLITICAS EXISTENTES
-- =========================================================

-- Substitui apenas politicas mantidas por este script. Politicas desconhecidas
-- exigem revisao manual, pois politicas permissivas sao combinadas com OR.
DO $$
DECLARE
  unexpected_policies text;
BEGIN
  SELECT string_agg(format('%I.%I', policy_row.tablename, policy_row.policyname), ', ')
  INTO unexpected_policies
  FROM pg_policies AS policy_row
  WHERE policy_row.schemaname = 'public'
    AND policy_row.tablename IN (
      'admin_users',
      'clients',
      'contact_requests',
      'contact_request_rate_limits',
      'projects',
      'project_updates'
    )
    AND (policy_row.tablename, policy_row.policyname) NOT IN (
      ('admin_users', 'Users can read their own administrator assignment'),
      ('clients', 'Admins manage clients'),
      ('clients', 'Clients can read their own profile'),
      ('contact_requests', 'Admins manage contact requests'),
      ('projects', 'Clients read their own projects'),
      ('projects', 'Admins manage projects'),
      ('project_updates', 'Clients read updates shared with them'),
      ('project_updates', 'Admins manage project updates')
    );

  IF unexpected_policies IS NOT NULL THEN
    RAISE EXCEPTION 'Unexpected RLS policies require manual review: %', unexpected_policies
      USING ERRCODE = '55000';
  END IF;
END;
$$;

DROP POLICY IF EXISTS "Users can read their own administrator assignment" ON public.admin_users;
DROP POLICY IF EXISTS "Admins manage clients" ON public.clients;
DROP POLICY IF EXISTS "Clients can read their own profile" ON public.clients;
DROP POLICY IF EXISTS "Admins manage contact requests" ON public.contact_requests;
DROP POLICY IF EXISTS "Clients read their own projects" ON public.projects;
DROP POLICY IF EXISTS "Admins manage projects" ON public.projects;
DROP POLICY IF EXISTS "Clients read updates shared with them" ON public.project_updates;
DROP POLICY IF EXISTS "Admins manage project updates" ON public.project_updates;






-- =========================================================
-- 11. POLITICAS DE ADMINISTRADORES
-- =========================================================

CREATE POLICY "Users can read their own administrator assignment"
ON public.admin_users
FOR SELECT
TO authenticated
USING (user_id = (SELECT auth.uid()));

CREATE POLICY "Admins manage clients"
ON public.clients
FOR ALL
TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

CREATE POLICY "Clients can read their own profile"
ON public.clients
FOR SELECT
TO authenticated
USING (auth_user_id = (SELECT auth.uid()));

CREATE POLICY "Admins manage contact requests"
ON public.contact_requests
FOR ALL
TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());


-- =========================================================
-- 12. POLITICAS DE PROJETOS
-- =========================================================

CREATE POLICY "Clients read their own projects"
ON public.projects
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.clients
    WHERE clients.id = projects.client_id
      AND clients.auth_user_id = (SELECT auth.uid())
  )
);

CREATE POLICY "Admins manage projects"
ON public.projects
FOR ALL
TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());


-- =========================================================
-- 13. POLITICAS DE ATUALIZACOES
-- =========================================================

CREATE POLICY "Clients read updates shared with them"
ON public.project_updates
FOR SELECT
TO authenticated
USING (
  is_visible_to_client
  AND EXISTS (
    SELECT 1
    FROM public.projects
    JOIN public.clients ON clients.id = projects.client_id
    WHERE projects.id = project_updates.project_id
      AND clients.auth_user_id = (SELECT auth.uid())
  )
);

CREATE POLICY "Admins manage project updates"
ON public.project_updates
FOR ALL
TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());


-- =========================================================
-- 14. PERMISSOES
-- =========================================================

REVOKE ALL ON public.admin_users,
  public.clients,
  public.contact_requests,
  public.projects,
  public.project_updates,
  public.contact_request_rate_limits
FROM anon, authenticated;

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

GRANT SELECT ON public.admin_users TO authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE
ON public.clients,
   public.contact_requests,
   public.projects,
   public.project_updates
TO authenticated;

GRANT ALL PRIVILEGES
ON public.admin_users,
   public.clients,
   public.contact_requests,
   public.projects,
   public.project_updates,
   public.contact_request_rate_limits
TO service_role;

REVOKE ALL ON FUNCTION public.is_admin()
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.is_admin()
TO authenticated;

REVOKE ALL ON FUNCTION public.consume_contact_request_rate_limit(text, integer, integer)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.consume_contact_request_rate_limit(text, integer, integer)
TO service_role;


-- =========================================================
-- 15. VIEW DE PROJETOS PUBLICOS
-- =========================================================

CREATE OR REPLACE VIEW public.public_projects
WITH (security_barrier = true)
AS
SELECT
  id,
  title,
  public_summary,
  created_at
FROM public.projects
WHERE is_portfolio
  AND status = 'completed'
  AND public_summary IS NOT NULL;

REVOKE ALL ON public.public_projects FROM PUBLIC;

GRANT SELECT ON public.public_projects TO anon, authenticated;


-- =========================================================
-- 16. FINALIZACAO
-- =========================================================

COMMIT;
