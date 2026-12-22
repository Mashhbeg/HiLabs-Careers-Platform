BEGIN;

CREATE TABLE IF NOT EXISTS public.application_offers (
  application_id uuid PRIMARY KEY,
  company_id uuid NOT NULL,
  start_date date NOT NULL,
  details text NOT NULL CHECK (char_length(btrim(details)) BETWEEN 1 AND 4000),
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'ACCEPTED', 'DECLINED')),
  sent_at timestamptz NOT NULL DEFAULT now(),
  responded_at timestamptz,
  CHECK ((status = 'PENDING') = (responded_at IS NULL)),
  FOREIGN KEY (application_id, company_id)
    REFERENCES public.job_applications (id, company_id) ON DELETE CASCADE
);

ALTER TABLE public.application_offers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS offer_read ON public.application_offers;
CREATE POLICY offer_read ON public.application_offers FOR SELECT USING (
  (current_setting('app.role', true) = 'STUDENT' AND EXISTS (
    SELECT 1 FROM public.job_applications a
    WHERE a.id = application_offers.application_id
      AND a.student_id = nullif(current_setting('app.user_id', true), '')::uuid
  )) OR
  (current_setting('app.role', true) = 'COMPANY_USER' AND EXISTS (
    SELECT 1 FROM public.company_memberships m JOIN public.companies c ON c.id = m.company_id
    WHERE m.company_id = application_offers.company_id AND m.status = 'ACTIVE' AND c.status = 'ACTIVE'
      AND m.user_id = nullif(current_setting('app.user_id', true), '')::uuid
  ))
);

DROP POLICY IF EXISTS offer_company_insert ON public.application_offers;
CREATE POLICY offer_company_insert ON public.application_offers FOR INSERT WITH CHECK (
  current_setting('app.role', true) = 'COMPANY_USER' AND status = 'PENDING' AND EXISTS (
    SELECT 1 FROM public.company_memberships m JOIN public.companies c ON c.id = m.company_id
    WHERE m.company_id = application_offers.company_id AND m.status = 'ACTIVE' AND c.status = 'ACTIVE'
      AND m.user_id = nullif(current_setting('app.user_id', true), '')::uuid
  )
);

DROP POLICY IF EXISTS offer_student_update ON public.application_offers;
CREATE POLICY offer_student_update ON public.application_offers FOR UPDATE
  USING (current_setting('app.role', true) = 'STUDENT' AND status = 'PENDING' AND EXISTS (
    SELECT 1 FROM public.job_applications a WHERE a.id = application_offers.application_id
      AND a.student_id = nullif(current_setting('app.user_id', true), '')::uuid AND a.stage = 'OFFERED'
  ))
  WITH CHECK (current_setting('app.role', true) = 'STUDENT' AND status IN ('ACCEPTED', 'DECLINED') AND EXISTS (
    SELECT 1 FROM public.job_applications a WHERE a.id = application_offers.application_id
      AND a.student_id = nullif(current_setting('app.user_id', true), '')::uuid AND a.stage = 'OFFERED'
  ));

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hilabs_app') THEN
    GRANT SELECT, INSERT ON public.application_offers TO hilabs_app;
    GRANT UPDATE (status, responded_at) ON public.application_offers TO hilabs_app;
  END IF;
END $$;

COMMIT;
