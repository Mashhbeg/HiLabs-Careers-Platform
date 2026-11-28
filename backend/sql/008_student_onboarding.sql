-- Student onboarding, allowlist import, and program catalog (PRD sections 3.1 and 3.6).

CREATE TABLE IF NOT EXISTS public.programs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code = upper(btrim(code)) AND char_length(code) BETWEEN 2 AND 40),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 160),
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'COMPLETED')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.student_allowlist_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE CHECK (email = lower(btrim(email))),
  first_name text,
  last_name text,
  college text,
  batch_year integer CHECK (batch_year IS NULL OR batch_year BETWEEN 2000 AND 2200),
  roll_number text,
  learner_type text NOT NULL DEFAULT 'PLACEMENT_SUPPORT'
    CHECK (learner_type IN ('ENROLLED', 'PLACEMENT_SUPPORT')),
  program_id uuid REFERENCES public.programs(id) ON DELETE RESTRICT,
  cohort text,
  status text NOT NULL DEFAULT 'AVAILABLE'
    CHECK (status IN ('AVAILABLE', 'CLAIMED', 'REVOKED')),
  claimed_user_id uuid UNIQUE REFERENCES public.users(id) ON DELETE SET NULL,
  revoked_at timestamptz,
  revoked_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  revocation_reason text,
  created_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((learner_type = 'ENROLLED' AND program_id IS NOT NULL) OR
         (learner_type = 'PLACEMENT_SUPPORT' AND program_id IS NULL))
);

CREATE INDEX IF NOT EXISTS student_allowlist_filter_idx
  ON public.student_allowlist_entries (status, learner_type, created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS public.student_registration_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  allowlist_entry_id uuid NOT NULL REFERENCES public.student_allowlist_entries(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS student_registration_tokens_active_idx
  ON public.student_registration_tokens (allowlist_entry_id, expires_at DESC)
  WHERE used_at IS NULL;

CREATE TABLE IF NOT EXISTS public.student_email_imports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  file_id uuid NOT NULL REFERENCES public.files(id) ON DELETE RESTRICT,
  imported_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'PROCESSING'
    CHECK (status IN ('PROCESSING', 'COMPLETED', 'FAILED')),
  total_rows integer NOT NULL DEFAULT 0 CHECK (total_rows >= 0),
  added integer NOT NULL DEFAULT 0 CHECK (added >= 0),
  duplicates integer NOT NULL DEFAULT 0 CHECK (duplicates >= 0),
  invalid integer NOT NULL DEFAULT 0 CHECK (invalid >= 0),
  errors jsonb NOT NULL DEFAULT '[]'::jsonb,
  error_message text,
  idempotency_key text,
  request_hash text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS student_email_imports_owner_created_idx
  ON public.student_email_imports (imported_by, created_at DESC, id DESC);
CREATE UNIQUE INDEX IF NOT EXISTS student_email_imports_owner_idempotency_idx
  ON public.student_email_imports (imported_by, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

ALTER TABLE public.student_profiles
  ADD COLUMN IF NOT EXISTS learner_type text,
  ADD COLUMN IF NOT EXISTS program_id uuid REFERENCES public.programs(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS cohort text,
  ADD COLUMN IF NOT EXISTS batch_year integer;

-- Policies use transaction-local application identity set by DatabaseService.
ALTER TABLE public.programs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_allowlist_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_registration_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_email_imports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS programs_read_signed_in ON public.programs;
CREATE POLICY programs_read_signed_in ON public.programs
  FOR SELECT USING (current_setting('app.role', true) IN
    ('STUDENT', 'PORTAL_HR', 'MASTER_ADMIN', 'COMPANY_USER'));

DROP POLICY IF EXISTS programs_read_public ON public.programs;
CREATE POLICY programs_read_public ON public.programs
  FOR SELECT USING (true);

DROP POLICY IF EXISTS programs_manage_hr ON public.programs;
CREATE POLICY programs_manage_hr ON public.programs
  FOR ALL USING (current_setting('app.role', true) IN ('PORTAL_HR', 'MASTER_ADMIN'))
  WITH CHECK (current_setting('app.role', true) IN ('PORTAL_HR', 'MASTER_ADMIN'));

DROP POLICY IF EXISTS allowlist_staff_manage ON public.student_allowlist_entries;
CREATE POLICY allowlist_staff_manage ON public.student_allowlist_entries
  FOR ALL USING (current_setting('app.role', true) IN ('PORTAL_HR', 'MASTER_ADMIN'))
  WITH CHECK (current_setting('app.role', true) IN ('PORTAL_HR', 'MASTER_ADMIN'));

DROP POLICY IF EXISTS allowlist_public_signup ON public.student_allowlist_entries;
CREATE POLICY allowlist_public_signup ON public.student_allowlist_entries
  FOR SELECT USING (current_setting('app.role', true) = 'PUBLIC');

DROP POLICY IF EXISTS allowlist_public_claim ON public.student_allowlist_entries;
CREATE POLICY allowlist_public_claim ON public.student_allowlist_entries
  FOR UPDATE USING (current_setting('app.role', true) = 'PUBLIC')
  WITH CHECK (current_setting('app.role', true) = 'PUBLIC'
    AND status = 'CLAIMED' AND claimed_user_id IS NOT NULL);

DROP POLICY IF EXISTS registration_tokens_service ON public.student_registration_tokens;
CREATE POLICY registration_tokens_service ON public.student_registration_tokens
  FOR ALL USING (current_setting('app.role', true) IN ('PUBLIC', 'PORTAL_HR', 'MASTER_ADMIN'))
  WITH CHECK (current_setting('app.role', true) IN ('PUBLIC', 'PORTAL_HR', 'MASTER_ADMIN'));

-- Completing a one-time registration is the only public account-creation path.
DROP POLICY IF EXISTS users_public_verified_student_signup ON public.users;
CREATE POLICY users_public_verified_student_signup ON public.users
  FOR INSERT WITH CHECK (current_setting('app.role', true) = 'PUBLIC'
    AND role = 'STUDENT' AND email_verified_at IS NOT NULL);

DROP POLICY IF EXISTS student_profile_signup_insert ON public.student_profiles;
CREATE POLICY student_profile_signup_insert ON public.student_profiles
  FOR INSERT WITH CHECK (current_setting('app.role', true) = 'PUBLIC'
    AND user_id IS NOT NULL);

DROP POLICY IF EXISTS email_imports_staff_read ON public.student_email_imports;
CREATE POLICY email_imports_staff_read ON public.student_email_imports
  FOR SELECT USING (current_setting('app.role', true) IN ('PORTAL_HR', 'MASTER_ADMIN'));

DROP POLICY IF EXISTS email_imports_staff_write ON public.student_email_imports;
CREATE POLICY email_imports_staff_write ON public.student_email_imports
  FOR INSERT WITH CHECK (current_setting('app.role', true) IN ('PORTAL_HR', 'MASTER_ADMIN'));

DROP POLICY IF EXISTS email_imports_worker_update ON public.student_email_imports;
CREATE POLICY email_imports_worker_update ON public.student_email_imports
  FOR UPDATE USING (current_setting('app.role', true) IN ('PORTAL_HR', 'MASTER_ADMIN'))
  WITH CHECK (current_setting('app.role', true) IN ('PORTAL_HR', 'MASTER_ADMIN'));

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hilabs_app') THEN
    GRANT SELECT, INSERT, UPDATE ON public.programs TO hilabs_app;
    GRANT SELECT, INSERT, UPDATE ON public.student_allowlist_entries TO hilabs_app;
    GRANT SELECT, INSERT, UPDATE ON public.student_registration_tokens TO hilabs_app;
    GRANT SELECT, INSERT, UPDATE ON public.student_email_imports TO hilabs_app;
    GRANT INSERT ON public.users TO hilabs_app;
    GRANT INSERT ON public.student_profiles TO hilabs_app;
  END IF;
END $$;
