-- Company onboarding, invitation, approval, and activation flows (PRD 3.2 / 8.5).

CREATE TABLE IF NOT EXISTS public.companies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 200),
  website text NOT NULL,
  location text NOT NULL,
  linkedin_url text,
  gstin text,
  email_domains text[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'PENDING_ADMIN'
    CHECK (status IN ('PENDING_ADMIN', 'IN_REVIEW', 'ACTIVE', 'REJECTED', 'SUSPENDED')),
  verification_checklist jsonb NOT NULL DEFAULT '{}'::jsonb,
  verification_note text,
  decided_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.company_registration_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  proposed_company_name text NOT NULL,
  contact_email text NOT NULL CHECK (contact_email = lower(btrim(contact_email))),
  pre_approved boolean NOT NULL DEFAULT false,
  note text,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'USED', 'REVOKED', 'EXPIRED')),
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  created_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  used_at timestamptz,
  revoked_at timestamptz
);
CREATE INDEX IF NOT EXISTS company_registration_invitations_list_idx
  ON public.company_registration_invitations (status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.company_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  user_id uuid NOT NULL UNIQUE REFERENCES public.users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('COMPANY_ADMIN', 'COMPANY_HR')),
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('PENDING', 'ACTIVE', 'REJECTED', 'DEACTIVATED')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(company_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.company_user_profiles (
  user_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  full_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.company_account_activations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  requires_password boolean NOT NULL DEFAULT true,
  activation_status text NOT NULL DEFAULT 'IN_REVIEW'
    CHECK (activation_status IN ('IN_REVIEW', 'ACTIVE')),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.companies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_registration_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_account_activations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS companies_staff_manage ON public.companies;
CREATE POLICY companies_staff_manage ON public.companies
  FOR ALL USING (current_setting('app.role', true) IN ('PORTAL_HR', 'MASTER_ADMIN'))
  WITH CHECK (current_setting('app.role', true) IN ('PORTAL_HR', 'MASTER_ADMIN'));
DROP POLICY IF EXISTS companies_public_signup ON public.companies;
CREATE POLICY companies_public_signup ON public.companies
  FOR INSERT WITH CHECK (current_setting('app.role', true) = 'PUBLIC');
DROP POLICY IF EXISTS companies_public_activation_read ON public.companies;
CREATE POLICY companies_public_activation_read ON public.companies
  FOR SELECT USING (current_setting('app.role', true) = 'PUBLIC');
DROP POLICY IF EXISTS company_invites_staff_manage ON public.company_registration_invitations;
CREATE POLICY company_invites_staff_manage ON public.company_registration_invitations
  FOR ALL USING (current_setting('app.role', true) IN ('PORTAL_HR', 'MASTER_ADMIN'))
  WITH CHECK (current_setting('app.role', true) IN ('PORTAL_HR', 'MASTER_ADMIN'));
DROP POLICY IF EXISTS company_invites_public_read ON public.company_registration_invitations;
CREATE POLICY company_invites_public_read ON public.company_registration_invitations
  FOR SELECT USING (current_setting('app.role', true) = 'PUBLIC');
DROP POLICY IF EXISTS company_invites_public_update ON public.company_registration_invitations;
CREATE POLICY company_invites_public_update ON public.company_registration_invitations
  FOR UPDATE USING (current_setting('app.role', true) = 'PUBLIC')
  WITH CHECK (current_setting('app.role', true) = 'PUBLIC');
DROP POLICY IF EXISTS company_memberships_signup ON public.company_memberships;
CREATE POLICY company_memberships_signup ON public.company_memberships
  FOR INSERT WITH CHECK (current_setting('app.role', true) = 'PUBLIC'
    OR current_setting('app.role', true) IN ('PORTAL_HR', 'MASTER_ADMIN'));
DROP POLICY IF EXISTS company_user_profiles_signup ON public.company_user_profiles;
CREATE POLICY company_user_profiles_signup ON public.company_user_profiles
  FOR INSERT WITH CHECK (current_setting('app.role', true) = 'PUBLIC'
    OR current_setting('app.role', true) IN ('PORTAL_HR', 'MASTER_ADMIN'));
DROP POLICY IF EXISTS company_user_profiles_public_activation_read ON public.company_user_profiles;
CREATE POLICY company_user_profiles_public_activation_read ON public.company_user_profiles
  FOR SELECT USING (current_setting('app.role', true) = 'PUBLIC');
DROP POLICY IF EXISTS company_activations_public_manage ON public.company_account_activations;
CREATE POLICY company_activations_public_manage ON public.company_account_activations
  FOR ALL USING (current_setting('app.role', true) = 'PUBLIC')
  WITH CHECK (current_setting('app.role', true) = 'PUBLIC');

DROP POLICY IF EXISTS users_public_company_signup ON public.users;
CREATE POLICY users_public_company_signup ON public.users
  FOR INSERT WITH CHECK (current_setting('app.role', true) = 'PUBLIC'
    AND role = 'COMPANY_USER');
DROP POLICY IF EXISTS users_staff_company_signup ON public.users;
CREATE POLICY users_staff_company_signup ON public.users
  FOR INSERT WITH CHECK (current_setting('app.role', true) IN ('PORTAL_HR', 'MASTER_ADMIN')
    AND role = 'COMPANY_USER');
DROP POLICY IF EXISTS users_public_company_activation ON public.users;
CREATE POLICY users_public_company_activation ON public.users
  FOR UPDATE USING (current_setting('app.role', true) = 'PUBLIC')
  WITH CHECK (role = 'COMPANY_USER');

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hilabs_app') THEN
    GRANT SELECT, INSERT, UPDATE ON public.companies TO hilabs_app;
    GRANT SELECT, INSERT, UPDATE ON public.company_registration_invitations TO hilabs_app;
    GRANT SELECT, INSERT, UPDATE ON public.company_memberships TO hilabs_app;
    GRANT SELECT, INSERT, UPDATE ON public.company_user_profiles TO hilabs_app;
    GRANT SELECT, INSERT, UPDATE ON public.company_account_activations TO hilabs_app;
    GRANT INSERT, UPDATE ON public.users TO hilabs_app;
  END IF;
END $$;
