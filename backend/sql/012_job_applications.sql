-- Student applications, recruiter pipeline, notes, and saved jobs (PRD P0).
CREATE TABLE IF NOT EXISTS public.job_applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES public.jobs(id) ON DELETE RESTRICT,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  student_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  resume_id uuid REFERENCES public.student_resumes(id) ON DELETE RESTRICT,
  cover_letter text CHECK (cover_letter IS NULL OR char_length(cover_letter) <= 5000),
  student_snapshot jsonb NOT NULL,
  qualification text NOT NULL CHECK (qualification IN ('QUALIFIED','NOT_QUALIFIED')),
  qualification_reasons text[] NOT NULL DEFAULT '{}',
  stage text NOT NULL DEFAULT 'APPLIED' CHECK (stage IN ('APPLIED','UNDER_REVIEW','SHORTLISTED','INTERVIEW','OFFERED','HIRED','REJECTED','WITHDRAWN')),
  revision bigint NOT NULL DEFAULT 1 CHECK (revision > 0),
  idempotency_key text NOT NULL CHECK (char_length(idempotency_key) BETWEEN 8 AND 128),
  request_hash text NOT NULL,
  applied_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(id, company_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS job_applications_idempotency_idx ON public.job_applications(student_id,idempotency_key);
CREATE INDEX IF NOT EXISTS job_applications_student_idx ON public.job_applications(student_id, applied_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS job_applications_company_job_idx ON public.job_applications(company_id, job_id, applied_at DESC, id DESC);
CREATE UNIQUE INDEX IF NOT EXISTS job_applications_one_open_idx ON public.job_applications(student_id, job_id)
  WHERE stage NOT IN ('HIRED','REJECTED','WITHDRAWN');

CREATE TABLE IF NOT EXISTS public.application_stage_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES public.job_applications(id) ON DELETE CASCADE,
  changed_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  from_stage text,
  to_stage text NOT NULL CHECK (to_stage IN ('APPLIED','UNDER_REVIEW','SHORTLISTED','INTERVIEW','OFFERED','HIRED','REJECTED','WITHDRAWN')),
  reason_code text,
  message_to_candidate text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS application_stage_history_app_idx ON public.application_stage_history(application_id, created_at, id);

CREATE TABLE IF NOT EXISTS public.application_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 5000),
  idempotency_key text NOT NULL CHECK (char_length(idempotency_key) BETWEEN 8 AND 128),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(application_id, company_id) REFERENCES public.job_applications(id, company_id) ON DELETE CASCADE,
  UNIQUE(author_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS application_notes_app_idx ON public.application_notes(application_id, created_at, id);

CREATE TABLE IF NOT EXISTS public.student_saved_jobs (
  student_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  job_id uuid NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(student_id, job_id)
);

CREATE OR REPLACE FUNCTION public.guard_job_application_stage()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE actor_role text := current_setting('app.role',true);
        actor_id uuid := nullif(current_setting('app.user_id',true),'')::uuid;
DECLARE old_rank integer;
DECLARE new_rank integer;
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
 IF OLD.stage IN ('HIRED','REJECTED','WITHDRAWN') THEN
  RAISE EXCEPTION 'application is already terminal' USING ERRCODE='23514';
 END IF;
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
DROP TRIGGER IF EXISTS job_application_stage_guard ON public.job_applications;
CREATE TRIGGER job_application_stage_guard BEFORE INSERT OR UPDATE OF stage ON public.job_applications
 FOR EACH ROW EXECUTE FUNCTION public.guard_job_application_stage();

ALTER TABLE public.job_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.application_stage_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.application_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_saved_jobs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS job_applications_access ON public.job_applications;
CREATE POLICY job_applications_access ON public.job_applications FOR ALL
 USING (student_id=nullif(current_setting('app.user_id',true),'')::uuid
   OR (current_setting('app.role',true)='COMPANY_USER' AND EXISTS (
     SELECT 1 FROM public.company_memberships m WHERE m.company_id=job_applications.company_id
       AND m.user_id=nullif(current_setting('app.user_id',true),'')::uuid AND m.status='ACTIVE')))
 WITH CHECK (student_id=nullif(current_setting('app.user_id',true),'')::uuid
   OR (current_setting('app.role',true)='COMPANY_USER' AND EXISTS (
     SELECT 1 FROM public.company_memberships m WHERE m.company_id=job_applications.company_id
       AND m.user_id=nullif(current_setting('app.user_id',true),'')::uuid AND m.status='ACTIVE')));
DROP POLICY IF EXISTS application_history_access ON public.application_stage_history;
CREATE POLICY application_history_access ON public.application_stage_history FOR ALL
 USING (EXISTS (SELECT 1 FROM public.job_applications a WHERE a.id=application_id))
 WITH CHECK (changed_by=nullif(current_setting('app.user_id',true),'')::uuid AND EXISTS (
   SELECT 1 FROM public.job_applications a WHERE a.id=application_id AND
     ((current_setting('app.role',true)='STUDENT' AND a.student_id=changed_by AND to_stage IN ('APPLIED','WITHDRAWN')) OR
      (current_setting('app.role',true)='COMPANY_USER' AND EXISTS (SELECT 1 FROM public.company_memberships m WHERE m.company_id=a.company_id AND m.user_id=changed_by AND m.status='ACTIVE')))));
DROP POLICY IF EXISTS application_notes_company_access ON public.application_notes;
CREATE POLICY application_notes_company_access ON public.application_notes FOR ALL
 USING (current_setting('app.role',true)='COMPANY_USER' AND EXISTS (
   SELECT 1 FROM public.company_memberships m WHERE m.company_id=application_notes.company_id
     AND m.user_id=nullif(current_setting('app.user_id',true),'')::uuid AND m.status='ACTIVE'))
 WITH CHECK (current_setting('app.role',true)='COMPANY_USER' AND author_id=nullif(current_setting('app.user_id',true),'')::uuid AND EXISTS (
   SELECT 1 FROM public.company_memberships m WHERE m.company_id=application_notes.company_id
     AND m.user_id=nullif(current_setting('app.user_id',true),'')::uuid AND m.status='ACTIVE'));
DROP POLICY IF EXISTS student_saved_jobs_access ON public.student_saved_jobs;
CREATE POLICY student_saved_jobs_access ON public.student_saved_jobs FOR ALL
 USING (student_id=nullif(current_setting('app.user_id',true),'')::uuid)
 WITH CHECK (student_id=nullif(current_setting('app.user_id',true),'')::uuid);

DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='hilabs_app') THEN
  GRANT SELECT,INSERT ON public.job_applications TO hilabs_app;
  REVOKE UPDATE ON public.job_applications FROM hilabs_app;
  GRANT UPDATE(stage,revision,updated_at) ON public.job_applications TO hilabs_app;
  GRANT SELECT,INSERT ON public.application_stage_history TO hilabs_app;
  GRANT SELECT,INSERT,DELETE ON public.application_notes TO hilabs_app;
  GRANT SELECT,INSERT,DELETE ON public.student_saved_jobs TO hilabs_app;
 END IF;
END $$;
