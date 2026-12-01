-- Additive schema for the remaining PRD v4 API routes.

ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS contact_reveal_stage text NOT NULL DEFAULT 'SHORTLISTED'
    CHECK (contact_reveal_stage IN ('APPLIED','SHORTLISTED','INTERVIEW','OFFERED')),
  ADD COLUMN IF NOT EXISTS talent_scope jsonb NOT NULL DEFAULT '{"batchYears":[],"programIds":[],"learnerTypes":[]}'::jsonb
    CHECK (jsonb_typeof(talent_scope)='object'),
  ADD COLUMN IF NOT EXISTS permissions_revision bigint NOT NULL DEFAULT 1
    CHECK (permissions_revision>0);

ALTER TABLE public.student_resumes
  ADD COLUMN IF NOT EXISTS parse_status text NOT NULL DEFAULT 'NOT_STARTED'
    CHECK (parse_status IN ('NOT_STARTED','PROCESSING','COMPLETED','FAILED')),
  ADD COLUMN IF NOT EXISTS parsed_data jsonb
    CHECK (parsed_data IS NULL OR jsonb_typeof(parsed_data)='object'),
  ADD COLUMN IF NOT EXISTS parsed_at timestamptz;

CREATE TABLE IF NOT EXISTS public.student_reapply_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  job_id uuid NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  reason text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 5 AND 1000),
  idempotency_key text NOT NULL CHECK (char_length(idempotency_key) BETWEEN 8 AND 128),
  request_hash text NOT NULL,
  expires_at timestamptz NOT NULL DEFAULT now()+interval '14 days',
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(created_by,idempotency_key)
);
CREATE INDEX IF NOT EXISTS student_reapply_grants_active_idx
  ON public.student_reapply_grants(student_id,job_id,expires_at DESC)
  WHERE used_at IS NULL;
ALTER TABLE public.student_reapply_grants ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS student_reapply_grants_staff ON public.student_reapply_grants;
CREATE POLICY student_reapply_grants_staff ON public.student_reapply_grants FOR ALL
  USING (current_setting('app.role',true) IN ('PORTAL_HR','MASTER_ADMIN'))
  WITH CHECK (current_setting('app.role',true) IN ('PORTAL_HR','MASTER_ADMIN'));
DROP POLICY IF EXISTS student_reapply_grants_student_read ON public.student_reapply_grants;
CREATE POLICY student_reapply_grants_student_read ON public.student_reapply_grants FOR SELECT
  USING (current_setting('app.role',true)='STUDENT' AND student_id=nullif(current_setting('app.user_id',true),'')::uuid);
DROP POLICY IF EXISTS student_reapply_grants_student_use ON public.student_reapply_grants;
CREATE POLICY student_reapply_grants_student_use ON public.student_reapply_grants FOR UPDATE
  USING (current_setting('app.role',true)='STUDENT' AND student_id=nullif(current_setting('app.user_id',true),'')::uuid AND used_at IS NULL AND expires_at>now())
  WITH CHECK (current_setting('app.role',true)='STUDENT' AND student_id=nullif(current_setting('app.user_id',true),'')::uuid AND used_at IS NOT NULL);

CREATE TABLE IF NOT EXISTS public.company_support_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  sender_user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 5000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS company_support_messages_timeline_idx
  ON public.company_support_messages(company_id,created_at,id);
ALTER TABLE public.company_support_messages ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS company_support_messages_read ON public.company_support_messages;
CREATE POLICY company_support_messages_read ON public.company_support_messages FOR SELECT
  USING (
    (current_setting('app.role',true)='COMPANY_USER' AND EXISTS (
      SELECT 1 FROM public.company_memberships m WHERE m.company_id=company_support_messages.company_id
        AND m.user_id=nullif(current_setting('app.user_id',true),'')::uuid
        AND m.status='ACTIVE' AND m.role IN ('COMPANY_ADMIN','COMPANY_HR')))
    OR (current_setting('app.role',true)='PORTAL_HR' AND EXISTS (
      SELECT 1 FROM public.portal_company_assignments a WHERE a.company_id=company_support_messages.company_id
        AND a.staff_user_id=nullif(current_setting('app.user_id',true),'')::uuid))
    OR current_setting('app.role',true)='MASTER_ADMIN'
  );
DROP POLICY IF EXISTS company_support_messages_insert ON public.company_support_messages;
CREATE POLICY company_support_messages_insert ON public.company_support_messages FOR INSERT
  WITH CHECK (
    sender_user_id=nullif(current_setting('app.user_id',true),'')::uuid AND (
      (current_setting('app.role',true)='COMPANY_USER' AND EXISTS (
        SELECT 1 FROM public.company_memberships m WHERE m.company_id=company_support_messages.company_id
          AND m.user_id=sender_user_id AND m.status='ACTIVE' AND m.role IN ('COMPANY_ADMIN','COMPANY_HR')))
      OR (current_setting('app.role',true)='PORTAL_HR' AND EXISTS (
        SELECT 1 FROM public.portal_company_assignments a WHERE a.company_id=company_support_messages.company_id
          AND a.staff_user_id=sender_user_id))
      OR current_setting('app.role',true)='MASTER_ADMIN'
    )
  );

DROP POLICY IF EXISTS application_history_access ON public.application_stage_history;
CREATE POLICY application_history_access ON public.application_stage_history FOR ALL
  USING (EXISTS (SELECT 1 FROM public.job_applications a WHERE a.id=application_id AND (
      (current_setting('app.role',true)='STUDENT' AND a.student_id=nullif(current_setting('app.user_id',true),'')::uuid)
      OR (current_setting('app.role',true)='COMPANY_USER' AND EXISTS (
        SELECT 1 FROM public.company_memberships m WHERE m.company_id=a.company_id
          AND m.user_id=nullif(current_setting('app.user_id',true),'')::uuid AND m.status='ACTIVE'))
      OR (current_setting('app.override_active',true)='true' AND current_setting('app.role',true) IN ('PORTAL_HR','MASTER_ADMIN'))
    )))
  WITH CHECK (
    changed_by=nullif(current_setting('app.user_id',true),'')::uuid AND EXISTS (
      SELECT 1 FROM public.job_applications a WHERE a.id=application_id AND (
        (current_setting('app.role',true)='STUDENT' AND a.student_id=changed_by AND to_stage IN ('APPLIED','WITHDRAWN'))
        OR (current_setting('app.role',true)='COMPANY_USER' AND EXISTS (
          SELECT 1 FROM public.company_memberships m WHERE m.company_id=a.company_id
            AND m.user_id=changed_by AND m.status='ACTIVE'))
        OR (current_setting('app.override_active',true)='true' AND current_setting('app.role',true) IN ('PORTAL_HR','MASTER_ADMIN'))
      )
    )
  );

-- Explicitly scoped override transactions are available only to trusted portal staff.
DROP POLICY IF EXISTS job_applications_access ON public.job_applications;
CREATE POLICY job_applications_access ON public.job_applications FOR ALL
  USING (student_id=nullif(current_setting('app.user_id',true),'')::uuid
    OR (current_setting('app.role',true)='COMPANY_USER' AND EXISTS (
      SELECT 1 FROM public.company_memberships m WHERE m.company_id=job_applications.company_id
        AND m.user_id=nullif(current_setting('app.user_id',true),'')::uuid AND m.status='ACTIVE'))
    OR (current_setting('app.override_active',true)='true' AND current_setting('app.role',true) IN ('PORTAL_HR','MASTER_ADMIN')))
  WITH CHECK (student_id=nullif(current_setting('app.user_id',true),'')::uuid
    OR (current_setting('app.role',true)='COMPANY_USER' AND EXISTS (
      SELECT 1 FROM public.company_memberships m WHERE m.company_id=job_applications.company_id
        AND m.user_id=nullif(current_setting('app.user_id',true),'')::uuid AND m.status='ACTIVE'))
    OR (current_setting('app.override_active',true)='true' AND current_setting('app.role',true) IN ('PORTAL_HR','MASTER_ADMIN')));

DROP POLICY IF EXISTS jobs_company_update ON public.jobs;
CREATE POLICY jobs_company_update ON public.jobs FOR UPDATE
  USING ((current_setting('app.role',true)='COMPANY_USER' AND EXISTS (
      SELECT 1 FROM public.company_memberships m WHERE m.company_id=jobs.company_id
        AND m.user_id=nullif(current_setting('app.user_id',true),'')::uuid AND m.status='ACTIVE'))
    OR (current_setting('app.override_active',true)='true' AND current_setting('app.role',true) IN ('PORTAL_HR','MASTER_ADMIN')))
  WITH CHECK ((current_setting('app.role',true)='COMPANY_USER' AND EXISTS (
      SELECT 1 FROM public.company_memberships m WHERE m.company_id=jobs.company_id
        AND m.user_id=nullif(current_setting('app.user_id',true),'')::uuid AND m.status='ACTIVE'))
    OR (current_setting('app.override_active',true)='true' AND current_setting('app.role',true) IN ('PORTAL_HR','MASTER_ADMIN')));
DROP POLICY IF EXISTS company_memberships_staff_override ON public.company_memberships;
DROP POLICY IF EXISTS company_memberships_staff_read ON public.company_memberships;
CREATE POLICY company_memberships_staff_read ON public.company_memberships FOR SELECT
  USING (current_setting('app.role',true) IN ('PORTAL_HR','MASTER_ADMIN'));
CREATE POLICY company_memberships_staff_override ON public.company_memberships FOR UPDATE
  USING (current_setting('app.override_active',true)='true' AND current_setting('app.role',true) IN ('PORTAL_HR','MASTER_ADMIN'))
  WITH CHECK (current_setting('app.override_active',true)='true' AND current_setting('app.role',true) IN ('PORTAL_HR','MASTER_ADMIN'));

CREATE OR REPLACE FUNCTION public.enforce_job_state_transition()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status=OLD.status THEN RETURN NEW; END IF;
  IF current_setting('app.override_active',true)='true'
     AND current_setting('app.role',true) IN ('PORTAL_HR','MASTER_ADMIN') THEN RETURN NEW; END IF;
  IF OLD.status='DRAFT' AND NEW.status='PUBLISHED' THEN
    IF NEW.application_deadline<=now() THEN RAISE EXCEPTION 'application deadline must be in the future' USING ERRCODE='23514'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.companies c WHERE c.id=NEW.company_id AND c.status='ACTIVE') THEN RAISE EXCEPTION 'company must be active before publishing a job' USING ERRCODE='23514'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.job_skills s WHERE s.job_id=NEW.id) THEN RAISE EXCEPTION 'at least one skill is required before publishing a job' USING ERRCODE='23514'; END IF;
    RETURN NEW;
  END IF;
  IF OLD.status='PUBLISHED' AND NEW.status='CLOSED' THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'invalid job state transition: % -> %',OLD.status,NEW.status USING ERRCODE='23514';
END $$;

CREATE OR REPLACE FUNCTION public.guard_job_application_stage()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE actor_role text := current_setting('app.role',true);
        actor_id uuid := nullif(current_setting('app.user_id',true),'')::uuid;
        override_active boolean := current_setting('app.override_active',true)='true';
        old_rank integer;
        new_rank integer;
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.stage<>'APPLIED' OR NEW.student_id IS DISTINCT FROM actor_id OR actor_role<>'STUDENT' THEN
   RAISE EXCEPTION 'applications must be created by the student at APPLIED stage' USING ERRCODE='42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.jobs j WHERE j.id=NEW.job_id AND j.company_id=NEW.company_id) THEN
   RAISE EXCEPTION 'application company does not match job' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
 END IF;
 IF NEW.stage=OLD.stage THEN RETURN NEW; END IF;
 IF OLD.stage IN ('HIRED','REJECTED','WITHDRAWN') AND NOT override_active THEN
  RAISE EXCEPTION 'application is already terminal' USING ERRCODE='23514';
 END IF;
 IF override_active AND actor_role IN ('PORTAL_HR','MASTER_ADMIN') THEN RETURN NEW; END IF;
 IF actor_role='STUDENT' AND actor_id=OLD.student_id AND NEW.stage='WITHDRAWN' THEN RETURN NEW; END IF;
 IF actor_role<>'COMPANY_USER' OR NOT EXISTS (
  SELECT 1 FROM public.company_memberships m WHERE m.company_id=OLD.company_id AND m.user_id=actor_id AND m.status='ACTIVE'
 ) THEN RAISE EXCEPTION 'only a company member may change the pipeline stage' USING ERRCODE='42501'; END IF;
 IF NEW.stage='REJECTED' THEN RETURN NEW; END IF;
 old_rank := array_position(ARRAY['APPLIED','UNDER_REVIEW','SHORTLISTED','INTERVIEW','OFFERED','HIRED'],OLD.stage);
 new_rank := array_position(ARRAY['APPLIED','UNDER_REVIEW','SHORTLISTED','INTERVIEW','OFFERED','HIRED'],NEW.stage);
 IF new_rank IS NULL OR old_rank IS NULL OR new_rank<=old_rank THEN
  RAISE EXCEPTION 'pipeline stages may only move forward' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='hilabs_app') THEN
    GRANT SELECT,INSERT ON public.student_reapply_grants TO hilabs_app;
    GRANT UPDATE(used_at) ON public.student_reapply_grants TO hilabs_app;
    GRANT SELECT,INSERT ON public.company_support_messages TO hilabs_app;
    GRANT UPDATE(contact_reveal_stage,talent_scope) ON public.companies TO hilabs_app;
    GRANT SELECT,UPDATE ON public.student_resumes TO hilabs_app;
    GRANT UPDATE(stage,revision,updated_at) ON public.job_applications TO hilabs_app;
    GRANT SELECT,INSERT ON public.application_stage_history TO hilabs_app;
  END IF;
END $$;
