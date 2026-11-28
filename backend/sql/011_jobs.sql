-- P0 job lifecycle and discovery routes from PRD sections 7.7 and 8.9.

CREATE TABLE IF NOT EXISTS public.jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  created_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 3 AND 180),
  description text NOT NULL CHECK (char_length(btrim(description)) BETWEEN 1 AND 20000),
  employment_type text NOT NULL CHECK (employment_type IN ('INTERNSHIP','APPRENTICESHIP','FULL_TIME','PART_TIME','CONTRACT')),
  work_mode text NOT NULL CHECK (work_mode IN ('ONSITE','HYBRID','REMOTE')),
  locations text[] NOT NULL CHECK (cardinality(locations) BETWEEN 1 AND 20),
  openings integer NOT NULL CHECK (openings BETWEEN 1 AND 10000),
  salary jsonb,
  min_experience_months integer NOT NULL DEFAULT 0 CHECK (min_experience_months BETWEEN 0 AND 1200),
  count_internships boolean NOT NULL DEFAULT false,
  eligibility jsonb NOT NULL DEFAULT '{"batchYears":[],"programIds":[],"learnerTypes":[]}'::jsonb,
  application_deadline timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','PUBLISHED','CLOSED')),
  revision bigint NOT NULL DEFAULT 1 CHECK (revision > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS jobs_company_list_idx ON public.jobs(company_id,created_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS jobs_public_search_idx ON public.jobs(status,application_deadline,created_at DESC,id DESC);

CREATE TABLE IF NOT EXISTS public.job_skills (
  job_id uuid NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
  skill_id uuid NOT NULL REFERENCES public.skills(id) ON DELETE RESTRICT,
  mandatory boolean NOT NULL DEFAULT true,
  PRIMARY KEY(job_id,skill_id)
);
CREATE INDEX IF NOT EXISTS job_skills_skill_job_idx ON public.job_skills(skill_id,job_id);

CREATE OR REPLACE FUNCTION public.enforce_job_state_transition()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = OLD.status THEN RETURN NEW; END IF;
  IF OLD.status='DRAFT' AND NEW.status='PUBLISHED' THEN
    IF NEW.application_deadline <= now() THEN
      RAISE EXCEPTION 'application deadline must be in the future' USING ERRCODE='23514';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.companies c WHERE c.id=NEW.company_id AND c.status='ACTIVE') THEN
      RAISE EXCEPTION 'company must be active before publishing a job' USING ERRCODE='23514';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.job_skills s WHERE s.job_id=NEW.id) THEN
      RAISE EXCEPTION 'at least one skill is required before publishing a job' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.status='PUBLISHED' AND NEW.status='CLOSED' THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'invalid job state transition: % -> %', OLD.status, NEW.status USING ERRCODE='23514';
END;
$$;

DROP TRIGGER IF EXISTS jobs_state_transition_guard ON public.jobs;
CREATE TRIGGER jobs_state_transition_guard BEFORE UPDATE OF status ON public.jobs
FOR EACH ROW EXECUTE FUNCTION public.enforce_job_state_transition();

CREATE TABLE IF NOT EXISTS public.job_idempotency_keys (
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  idempotency_key text NOT NULL CHECK (char_length(idempotency_key) BETWEEN 8 AND 128),
  request_hash text NOT NULL,
  response_body jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(user_id,idempotency_key)
);

ALTER TABLE public.jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.job_skills ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.job_idempotency_keys ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS jobs_read_authorized ON public.jobs;
CREATE POLICY jobs_read_authorized ON public.jobs FOR SELECT USING (
  current_setting('app.role',true) IN ('PORTAL_HR','MASTER_ADMIN')
  OR (current_setting('app.role',true)='COMPANY_USER' AND EXISTS (
    SELECT 1 FROM public.company_memberships m WHERE m.company_id=jobs.company_id
      AND m.user_id=nullif(current_setting('app.user_id',true),'')::uuid AND m.status='ACTIVE'))
  OR (current_setting('app.role',true) IN ('STUDENT','COMPANY_USER') AND status='PUBLISHED'
      AND EXISTS (SELECT 1 FROM public.companies c WHERE c.id=jobs.company_id AND c.status='ACTIVE'))
);
DROP POLICY IF EXISTS jobs_company_insert ON public.jobs;
CREATE POLICY jobs_company_insert ON public.jobs FOR INSERT WITH CHECK (
  current_setting('app.role',true)='COMPANY_USER' AND created_by=nullif(current_setting('app.user_id',true),'')::uuid
  AND EXISTS (SELECT 1 FROM public.company_memberships m JOIN public.companies c ON c.id=m.company_id
    WHERE m.company_id=jobs.company_id AND m.user_id=nullif(current_setting('app.user_id',true),'')::uuid
      AND m.status='ACTIVE' AND c.status='ACTIVE'));
DROP POLICY IF EXISTS jobs_company_update ON public.jobs;
CREATE POLICY jobs_company_update ON public.jobs FOR UPDATE USING (
  current_setting('app.role',true)='COMPANY_USER' AND EXISTS (
    SELECT 1 FROM public.company_memberships m WHERE m.company_id=jobs.company_id
      AND m.user_id=nullif(current_setting('app.user_id',true),'')::uuid AND m.status='ACTIVE'))
  WITH CHECK (current_setting('app.role',true)='COMPANY_USER' AND EXISTS (
    SELECT 1 FROM public.company_memberships m WHERE m.company_id=jobs.company_id
      AND m.user_id=nullif(current_setting('app.user_id',true),'')::uuid AND m.status='ACTIVE'));

DROP POLICY IF EXISTS job_skills_read_authorized ON public.job_skills;
CREATE POLICY job_skills_read_authorized ON public.job_skills FOR SELECT USING (
  EXISTS (SELECT 1 FROM public.jobs j WHERE j.id=job_skills.job_id));
DROP POLICY IF EXISTS job_skills_company_manage ON public.job_skills;
CREATE POLICY job_skills_company_manage ON public.job_skills FOR ALL USING (
  current_setting('app.role',true)='COMPANY_USER' AND EXISTS (
    SELECT 1 FROM public.jobs j JOIN public.company_memberships m ON m.company_id=j.company_id
    WHERE j.id=job_skills.job_id AND m.user_id=nullif(current_setting('app.user_id',true),'')::uuid AND m.status='ACTIVE'))
  WITH CHECK (current_setting('app.role',true)='COMPANY_USER' AND EXISTS (
    SELECT 1 FROM public.jobs j JOIN public.company_memberships m ON m.company_id=j.company_id
    WHERE j.id=job_skills.job_id AND m.user_id=nullif(current_setting('app.user_id',true),'')::uuid AND m.status='ACTIVE'));

DROP POLICY IF EXISTS job_idempotency_owner_manage ON public.job_idempotency_keys;
CREATE POLICY job_idempotency_owner_manage ON public.job_idempotency_keys FOR ALL USING (
  user_id=nullif(current_setting('app.user_id',true),'')::uuid)
  WITH CHECK (user_id=nullif(current_setting('app.user_id',true),'')::uuid);

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='hilabs_app') THEN
    GRANT SELECT,INSERT,UPDATE ON public.jobs TO hilabs_app;
    GRANT SELECT,INSERT,UPDATE,DELETE ON public.job_skills TO hilabs_app;
    GRANT SELECT,INSERT,UPDATE,DELETE ON public.job_idempotency_keys TO hilabs_app;
  END IF;
END $$;
