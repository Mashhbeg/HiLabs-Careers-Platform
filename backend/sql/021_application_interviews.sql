BEGIN;

CREATE TABLE IF NOT EXISTS public.application_interviews (
  application_id uuid PRIMARY KEY,
  company_id uuid NOT NULL,
  scheduled_at timestamptz NOT NULL,
  time_zone text NOT NULL CHECK (char_length(time_zone) BETWEEN 1 AND 120),
  location text NOT NULL CHECK (char_length(btrim(location)) BETWEEN 1 AND 500),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (application_id, company_id)
    REFERENCES public.job_applications (id, company_id) ON DELETE CASCADE
);

ALTER TABLE public.application_interviews ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS interview_student_read ON public.application_interviews;
CREATE POLICY interview_student_read ON public.application_interviews FOR SELECT
  USING (current_setting('app.role', true) = 'STUDENT' AND EXISTS (
    SELECT 1 FROM public.job_applications a
    WHERE a.id = application_interviews.application_id
      AND a.student_id = nullif(current_setting('app.user_id', true), '')::uuid
  ));

DROP POLICY IF EXISTS interview_company_access ON public.application_interviews;
CREATE POLICY interview_company_access ON public.application_interviews FOR ALL
  USING (current_setting('app.role', true) = 'COMPANY_USER' AND EXISTS (
    SELECT 1 FROM public.company_memberships m JOIN public.companies c ON c.id = m.company_id
    WHERE m.company_id = application_interviews.company_id AND m.status = 'ACTIVE' AND c.status = 'ACTIVE'
      AND m.user_id = nullif(current_setting('app.user_id', true), '')::uuid
  ))
  WITH CHECK (current_setting('app.role', true) = 'COMPANY_USER' AND EXISTS (
    SELECT 1 FROM public.company_memberships m JOIN public.companies c ON c.id = m.company_id
    WHERE m.company_id = application_interviews.company_id AND m.status = 'ACTIVE' AND c.status = 'ACTIVE'
      AND m.user_id = nullif(current_setting('app.user_id', true), '')::uuid
  ));

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hilabs_app') THEN
    GRANT SELECT, INSERT ON public.application_interviews TO hilabs_app;
    GRANT UPDATE (scheduled_at, time_zone, location, updated_at) ON public.application_interviews TO hilabs_app;
  END IF;
END $$;

COMMIT;
