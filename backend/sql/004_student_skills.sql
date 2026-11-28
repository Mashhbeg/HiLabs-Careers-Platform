-- Skill catalog and student selections.
-- student_skill_sets.revision is the concurrency version used by the
-- versioned GET/PUT /students/me/skills resource (If-Match / ETag).

CREATE TABLE IF NOT EXISTS public.skills (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 100),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS skills_name_case_insensitive_unique_idx
  ON public.skills (lower(btrim(name)));

CREATE TABLE IF NOT EXISTS public.student_skill_sets (
  student_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  revision bigint NOT NULL DEFAULT 0 CHECK (revision >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.student_skills (
  student_id uuid NOT NULL
    REFERENCES public.student_skill_sets(student_id) ON DELETE CASCADE,
  skill_id uuid NOT NULL
    REFERENCES public.skills(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (student_id, skill_id)
);

CREATE INDEX IF NOT EXISTS student_skills_skill_id_idx
  ON public.student_skills (skill_id, student_id);
