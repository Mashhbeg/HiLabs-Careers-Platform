-- Student education records are owned by the authenticated student user.
CREATE TABLE IF NOT EXISTS public.student_educations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  institution text NOT NULL CHECK (btrim(institution) <> ''),
  degree text,
  field_of_study text,
  start_date date NOT NULL,
  end_date date,
  grade text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT student_educations_date_range_check
    CHECK (end_date IS NULL OR end_date >= start_date)
);

CREATE INDEX IF NOT EXISTS student_educations_student_dates_idx
  ON public.student_educations (student_id, start_date DESC);
