BEGIN;

CREATE OR REPLACE FUNCTION public.complete_client_onboarding(
  p_auth_user_id uuid,
  p_name text,
  p_email text,
  p_company text,
  p_project_title text,
  p_description text
)
RETURNS TABLE (client_id uuid, project_id uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_client_id uuid;
  v_project_id uuid;
  v_project_client_id uuid;
BEGIN
  IF p_auth_user_id IS NULL
    OR p_name IS NULL
    OR char_length(btrim(p_name)) NOT BETWEEN 2 AND 160
    OR p_email IS NULL
    OR char_length(btrim(p_email)) NOT BETWEEN 3 AND 254
    OR btrim(p_email) !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    OR p_company IS NULL
    OR char_length(btrim(p_company)) NOT BETWEEN 2 AND 160
    OR p_project_title IS NULL
    OR char_length(btrim(p_project_title)) NOT BETWEEN 2 AND 180
    OR p_description IS NULL
    OR char_length(btrim(p_description)) NOT BETWEEN 20 AND 5000 THEN
    RAISE EXCEPTION 'Invalid client onboarding data'
      USING ERRCODE = '22023';
  END IF;

  SELECT clients.id
  INTO v_client_id
  FROM public.clients
  WHERE clients.auth_user_id = p_auth_user_id;

  IF v_client_id IS NULL THEN
    SELECT clients.id
    INTO v_client_id
    FROM public.clients
    WHERE lower(clients.email) = lower(btrim(p_email))
      AND clients.auth_user_id IS NULL
    FOR UPDATE;
  END IF;

  IF v_client_id IS NOT NULL THEN
    UPDATE public.clients
    SET auth_user_id = p_auth_user_id,
        company = COALESCE(NULLIF(btrim(company), ''), btrim(p_company))
    WHERE id = v_client_id
      AND auth_user_id IS NULL
    RETURNING id INTO v_client_id;
  ELSE
    INSERT INTO public.clients (auth_user_id, name, email, company)
    VALUES (
      p_auth_user_id,
      btrim(p_name),
      lower(btrim(p_email)),
      btrim(p_company)
    )
    ON CONFLICT (auth_user_id) DO NOTHING
    RETURNING id INTO v_client_id;
  END IF;

  SELECT clients.id
  INTO v_client_id
  FROM public.clients
  WHERE clients.auth_user_id = p_auth_user_id;

  IF v_client_id IS NULL THEN
    RAISE EXCEPTION 'Client profile could not be created';
  END IF;

  v_project_id := p_auth_user_id;

  INSERT INTO public.projects (
    id,
    client_id,
    title,
    description,
    status,
    progress,
    is_portfolio
  )
  VALUES (
    v_project_id,
    v_client_id,
    btrim(p_project_title),
    btrim(p_description),
    'review',
    0,
    false
  )
  ON CONFLICT (id) DO NOTHING;

  SELECT projects.client_id
  INTO v_project_client_id
  FROM public.projects
  WHERE projects.id = v_project_id;

  IF v_project_client_id IS DISTINCT FROM v_client_id THEN
    RAISE EXCEPTION 'Onboarding project id is already assigned to another client'
      USING ERRCODE = '23505';
  END IF;

  RETURN QUERY SELECT v_client_id, v_project_id;
END;
$$;

REVOKE ALL ON FUNCTION public.complete_client_onboarding(uuid, text, text, text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.complete_client_onboarding(uuid, text, text, text, text, text)
  TO service_role;

COMMIT;
