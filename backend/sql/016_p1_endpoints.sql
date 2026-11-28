-- Additive PRD P1 endpoint support. Existing P0 tables and request contracts stay intact.

ALTER TABLE public.refresh_sessions
  ADD COLUMN IF NOT EXISTS user_agent text,
  ADD COLUMN IF NOT EXISTS ip_address inet;

ALTER TABLE public.application_notes
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE TABLE IF NOT EXISTS public.notification_preferences (
  user_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  preferences jsonb NOT NULL DEFAULT '{"email":true,"inApp":true,"jobAlerts":true,"applicationUpdates":true,"productUpdates":false}'::jsonb
    CHECK (jsonb_typeof(preferences)='object'),
  revision bigint NOT NULL DEFAULT 1 CHECK (revision>0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.notification_preferences ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS notification_preferences_self ON public.notification_preferences;
CREATE POLICY notification_preferences_self ON public.notification_preferences FOR ALL
  USING (user_id=nullif(current_setting('app.user_id',true),'')::uuid)
  WITH CHECK (user_id=nullif(current_setting('app.user_id',true),'')::uuid);

CREATE TABLE IF NOT EXISTS public.job_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  job_id uuid NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  invited_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  message text CHECK (message IS NULL OR char_length(message)<=1000),
  status text NOT NULL DEFAULT 'SENT' CHECK (status IN ('SENT','VIEWED','APPLIED','DISMISSED')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(job_id,student_id)
);
ALTER TABLE public.job_invitations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS job_invitations_company_member ON public.job_invitations;
CREATE POLICY job_invitations_company_member ON public.job_invitations FOR ALL
  USING ((current_setting('app.role',true)='COMPANY_USER' AND EXISTS (
    SELECT 1 FROM public.company_memberships m WHERE m.company_id=job_invitations.company_id
      AND m.user_id=nullif(current_setting('app.user_id',true),'')::uuid AND m.status='ACTIVE'))
    OR student_id=nullif(current_setting('app.user_id',true),'')::uuid)
  WITH CHECK ((current_setting('app.role',true)='COMPANY_USER' AND invited_by=nullif(current_setting('app.user_id',true),'')::uuid
    AND EXISTS (SELECT 1 FROM public.company_memberships m WHERE m.company_id=job_invitations.company_id
      AND m.user_id=nullif(current_setting('app.user_id',true),'')::uuid AND m.status='ACTIVE'))
    OR student_id=nullif(current_setting('app.user_id',true),'')::uuid);

DROP POLICY IF EXISTS jobs_company_delete_draft ON public.jobs;
CREATE POLICY jobs_company_delete_draft ON public.jobs FOR DELETE USING (
  current_setting('app.role',true)='COMPANY_USER' AND status='DRAFT' AND EXISTS (
    SELECT 1 FROM public.company_memberships m WHERE m.company_id=jobs.company_id
      AND m.user_id=nullif(current_setting('app.user_id',true),'')::uuid AND m.status='ACTIVE'));

DROP POLICY IF EXISTS company_domains_company_admin_insert ON public.company_domains;
CREATE POLICY company_domains_company_admin_insert ON public.company_domains FOR INSERT WITH CHECK (
  current_setting('app.role',true)='COMPANY_USER' AND EXISTS (
    SELECT 1 FROM public.company_memberships m WHERE m.company_id=company_domains.company_id
      AND m.user_id=nullif(current_setting('app.user_id',true),'')::uuid AND m.status='ACTIVE' AND m.role='COMPANY_ADMIN'));
DROP POLICY IF EXISTS company_domains_company_admin_delete ON public.company_domains;
CREATE POLICY company_domains_company_admin_delete ON public.company_domains FOR DELETE USING (
  current_setting('app.role',true)='COMPANY_USER' AND EXISTS (
    SELECT 1 FROM public.company_memberships m WHERE m.company_id=company_domains.company_id
      AND m.user_id=nullif(current_setting('app.user_id',true),'')::uuid AND m.status='ACTIVE' AND m.role='COMPANY_ADMIN'));

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='hilabs_app') THEN
    GRANT SELECT,UPDATE ON public.refresh_sessions TO hilabs_app;
    GRANT SELECT,INSERT,UPDATE ON public.notification_preferences TO hilabs_app;
    GRANT SELECT,INSERT,UPDATE,DELETE ON public.job_invitations TO hilabs_app;
    GRANT UPDATE,DELETE ON public.application_notes TO hilabs_app;
    GRANT DELETE ON public.jobs TO hilabs_app;
    GRANT INSERT,DELETE ON public.company_domains TO hilabs_app;
    GRANT UPDATE ON public.company_memberships TO hilabs_app;
    GRANT UPDATE ON public.student_profiles TO hilabs_app;
    GRANT UPDATE ON public.users TO hilabs_app;
    GRANT INSERT ON public.student_allowlist_entries TO hilabs_app;
    GRANT UPDATE ON public.programs TO hilabs_app;
    GRANT UPDATE ON public.company_registration_invitations TO hilabs_app;
    GRANT INSERT,UPDATE ON public.notifications TO hilabs_app;
  END IF;
END $$;
