-- Work history records are owned by the authenticated student user.
CREATE TABLE IF NOT EXISTS public.student_experiences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  company_name text NOT NULL CHECK (btrim(company_name) <> ''),
  job_title text NOT NULL CHECK (btrim(job_title) <> ''),
  employment_type text NOT NULL CHECK (
    employment_type IN (
      'FULL_TIME',
      'PART_TIME',
      'CONTRACT',
      'INTERNSHIP',
      'APPRENTICESHIP',
      'FREELANCE',
      'SELF_EMPLOYED',
      'OTHER'
    )
  ),
  location text,
  start_date date NOT NULL,
  end_date date,
  is_current boolean NOT NULL DEFAULT false,
  description text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT student_experiences_date_range_check
    CHECK (end_date IS NULL OR end_date >= start_date),
  CONSTRAINT student_experiences_current_dates_check
    CHECK (
      (is_current AND end_date IS NULL)
      OR (NOT is_current AND end_date IS NOT NULL)
    )
);

CREATE INDEX IF NOT EXISTS student_experiences_student_dates_idx
  ON public.student_experiences (student_id, start_date DESC, created_at DESC, id DESC);
