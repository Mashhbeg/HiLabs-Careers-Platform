-- Additive P0 platform features: candidate discovery, notifications, preferences,
-- password recovery, and portal administration.

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS public.portal_staff_profiles (
  user_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  full_name text NOT NULL CHECK (char_length(btrim(full_name)) BETWEEN 2 AND 160),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.student_preferences (
  user_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  preferences jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(preferences) = 'object'),
  revision bigint NOT NULL DEFAULT 1 CHECK (revision > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  event_type text NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notifications_user_unread_idx
  ON public.notifications(user_id, created_at DESC) WHERE read_at IS NULL;
CREATE INDEX IF NOT EXISTS notifications_user_recent_idx
  ON public.notifications(user_id, created_at DESC, id DESC);

-- Emit in-app notifications inside controlled database triggers. This lets the
-- student/company actor write its application without needing permission to
-- insert notification rows for another user.
CREATE OR REPLACE FUNCTION public.notify_company_of_application()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  INSERT INTO public.notifications(user_id,event_type,title,body,payload)
  SELECT m.user_id,'APPLICATION_RECEIVED','New job application',
         'A student applied to '||j.title,
         jsonb_build_object('applicationId',NEW.id::text,'jobId',j.id::text,'companyId',j.company_id::text)
  FROM public.company_memberships m
  JOIN public.jobs j ON j.company_id=m.company_id AND j.id=NEW.job_id
  LEFT JOIN public.student_preferences p ON p.user_id=m.user_id
  WHERE m.status='ACTIVE' AND COALESCE((p.preferences->>'inApp')::boolean,true) IS TRUE;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS job_application_notify_company ON public.job_applications;
CREATE TRIGGER job_application_notify_company AFTER INSERT ON public.job_applications
FOR EACH ROW EXECUTE FUNCTION public.notify_company_of_application();

CREATE OR REPLACE FUNCTION public.notify_student_of_application_stage()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF NEW.stage IS DISTINCT FROM OLD.stage THEN
    INSERT INTO public.notifications(user_id,event_type,title,body,payload)
    SELECT NEW.student_id,'APPLICATION_STAGE_CHANGED','Application update',
           'Your application status changed to '||NEW.stage,
           jsonb_build_object('applicationId',NEW.id::text,'stage',NEW.stage)
    FROM public.student_preferences p
    WHERE p.user_id=NEW.student_id AND COALESCE((p.preferences->>'inApp')::boolean,true) IS TRUE;
    IF NOT FOUND THEN
      INSERT INTO public.notifications(user_id,event_type,title,body,payload)
      SELECT NEW.student_id,'APPLICATION_STAGE_CHANGED','Application update',
             'Your application status changed to '||NEW.stage,
             jsonb_build_object('applicationId',NEW.id::text,'stage',NEW.stage)
      WHERE NOT EXISTS (SELECT 1 FROM public.student_preferences p WHERE p.user_id=NEW.student_id)
        OR COALESCE((SELECT (p.preferences->>'inApp')::boolean FROM public.student_preferences p WHERE p.user_id=NEW.student_id),true) IS TRUE;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS job_application_notify_student ON public.job_applications;
CREATE TRIGGER job_application_notify_student AFTER UPDATE OF stage ON public.job_applications
FOR EACH ROW WHEN (OLD.stage IS DISTINCT FROM NEW.stage)
EXECUTE FUNCTION public.notify_student_of_application_stage();

CREATE TABLE IF NOT EXISTS public.password_reset_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS password_reset_tokens_active_idx
  ON public.password_reset_tokens(user_id, expires_at DESC) WHERE used_at IS NULL;

CREATE TABLE IF NOT EXISTS public.portal_company_assignments (
  company_id uuid PRIMARY KEY REFERENCES public.companies(id) ON DELETE CASCADE,
  staff_user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  assigned_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.platform_settings (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  settings jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(settings) = 'object'),
  revision bigint NOT NULL DEFAULT 1 CHECK (revision > 0),
  updated_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.platform_settings(singleton, settings)
VALUES (true, '{}'::jsonb) ON CONFLICT (singleton) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.platform_audit_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  action text NOT NULL,
  subject_type text NOT NULL,
  subject_id text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS platform_audit_log_recent_idx
  ON public.platform_audit_log(created_at DESC, id DESC);

ALTER TABLE public.student_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.portal_staff_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.password_reset_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.portal_company_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_audit_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS student_preferences_self ON public.student_preferences;
CREATE POLICY student_preferences_self ON public.student_preferences FOR ALL
  USING (user_id = nullif(current_setting('app.user_id', true), '')::uuid)
  WITH CHECK (user_id = nullif(current_setting('app.user_id', true), '')::uuid);
DROP POLICY IF EXISTS portal_staff_profiles_staff ON public.portal_staff_profiles;
CREATE POLICY portal_staff_profiles_staff ON public.portal_staff_profiles FOR ALL
  USING (current_setting('app.role', true) IN ('PORTAL_HR','MASTER_ADMIN'))
  WITH CHECK (current_setting('app.role', true) IN ('PORTAL_HR','MASTER_ADMIN'));
DROP POLICY IF EXISTS notifications_self ON public.notifications;
CREATE POLICY notifications_self ON public.notifications FOR ALL
  USING (user_id = nullif(current_setting('app.user_id', true), '')::uuid)
  WITH CHECK (user_id = nullif(current_setting('app.user_id', true), '')::uuid);
DROP POLICY IF EXISTS password_reset_service ON public.password_reset_tokens;
CREATE POLICY password_reset_service ON public.password_reset_tokens FOR ALL
  USING (current_setting('app.role', true) IN ('PUBLIC','PORTAL_HR','MASTER_ADMIN','STUDENT','COMPANY_USER'))
  WITH CHECK (current_setting('app.role', true) IN ('PUBLIC','PORTAL_HR','MASTER_ADMIN','STUDENT','COMPANY_USER'));
DROP POLICY IF EXISTS users_portal_staff_manage ON public.users;
CREATE POLICY users_portal_staff_manage ON public.users FOR ALL
  USING (current_setting('app.role', true) IN ('PORTAL_HR','MASTER_ADMIN'))
  WITH CHECK (current_setting('app.role', true) IN ('PORTAL_HR','MASTER_ADMIN'));
DROP POLICY IF EXISTS portal_assignments_staff ON public.portal_company_assignments;
CREATE POLICY portal_assignments_staff ON public.portal_company_assignments FOR ALL
  USING (current_setting('app.role', true) IN ('PORTAL_HR','MASTER_ADMIN'))
  WITH CHECK (current_setting('app.role', true) IN ('PORTAL_HR','MASTER_ADMIN'));
DROP POLICY IF EXISTS platform_settings_staff ON public.platform_settings;
CREATE POLICY platform_settings_staff ON public.platform_settings FOR ALL
  USING (current_setting('app.role', true) IN ('PORTAL_HR','MASTER_ADMIN'))
  WITH CHECK (current_setting('app.role', true) IN ('PORTAL_HR','MASTER_ADMIN'));
DROP POLICY IF EXISTS platform_audit_staff ON public.platform_audit_log;
CREATE POLICY platform_audit_staff ON public.platform_audit_log FOR ALL
  USING (current_setting('app.role', true) IN ('PORTAL_HR','MASTER_ADMIN'))
  WITH CHECK (current_setting('app.role', true) IN ('PORTAL_HR','MASTER_ADMIN'));

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hilabs_app') THEN
    GRANT SELECT, INSERT, UPDATE ON public.student_preferences TO hilabs_app;
    GRANT SELECT, INSERT, UPDATE ON public.portal_staff_profiles TO hilabs_app;
    GRANT SELECT, INSERT, UPDATE ON public.notifications TO hilabs_app;
    GRANT SELECT, INSERT, UPDATE ON public.password_reset_tokens TO hilabs_app;
    GRANT SELECT, INSERT, UPDATE ON public.portal_company_assignments TO hilabs_app;
    GRANT SELECT, INSERT, UPDATE ON public.platform_settings TO hilabs_app;
    GRANT SELECT, INSERT ON public.platform_audit_log TO hilabs_app;
    GRANT USAGE, SELECT ON SEQUENCE public.platform_audit_log_id_seq TO hilabs_app;
    GRANT SELECT, INSERT, UPDATE ON public.users TO hilabs_app;
    GRANT SELECT, UPDATE ON public.refresh_sessions TO hilabs_app;
  END IF;
END $$;
