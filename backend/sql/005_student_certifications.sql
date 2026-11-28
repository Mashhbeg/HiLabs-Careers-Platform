-- Certification records owned by the authenticated student.
-- Field contract assumption: name, issuing organization, issue/expiry dates,
-- and optional credential ID/URL. The PRD lists the CRUD routes but refers
-- certification fields to an earlier contract that is not present in this repo.
CREATE TABLE IF NOT EXISTS public.student_certifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 200),
  issuing_organization text NOT NULL
    CHECK (char_length(btrim(issuing_organization)) BETWEEN 1 AND 200),
  issue_date date NOT NULL,
  expiration_date date,
  credential_id text,
  credential_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT student_certifications_date_range_check
    CHECK (expiration_date IS NULL OR expiration_date >= issue_date)
);

CREATE INDEX IF NOT EXISTS student_certifications_student_dates_idx
  ON public.student_certifications (student_id, issue_date DESC, created_at DESC, id DESC);
