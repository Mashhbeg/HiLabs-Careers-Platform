-- Company HR invitations, memberships, profiles, and company domains (PRD 3.3 / 7.4).

ALTER TABLE public.company_user_profiles
  ADD COLUMN IF NOT EXISTS designation text,
  ADD COLUMN IF NOT EXISTS phone text;

CREATE TABLE IF NOT EXISTS public.company_hr_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  invited_email text NOT NULL CHECK (invited_email = lower(btrim(invited_email))),
  membership_role text NOT NULL DEFAULT 'COMPANY_HR' CHECK (membership_role = 'COMPANY_HR'),
  pre_approved boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','USED','REVOKED','EXPIRED')),
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  invited_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  used_at timestamptz,
  revoked_at timestamptz
);
CREATE INDEX IF NOT EXISTS company_hr_invitation_list_idx
  ON public.company_hr_invitations (company_id,status,created_at DESC);

CREATE TABLE IF NOT EXISTS public.company_domains (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  domain text NOT NULL,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','VERIFIED','REJECTED')),
  verified_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(company_id,domain)
);

ALTER TABLE public.company_hr_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_domains ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS company_memberships_read ON public.company_memberships;
CREATE POLICY company_memberships_read ON public.company_memberships
  FOR SELECT USING (current_setting('app.role',true) IN ('PORTAL_HR','MASTER_ADMIN','COMPANY_USER'));
DROP POLICY IF EXISTS company_memberships_member_update ON public.company_memberships;
CREATE POLICY company_memberships_member_update ON public.company_memberships
  FOR UPDATE USING (current_setting('app.role',true) IN ('COMPANY_USER','PORTAL_HR','MASTER_ADMIN'))
  WITH CHECK (current_setting('app.role',true) IN ('COMPANY_USER','PORTAL_HR','MASTER_ADMIN'));
DROP POLICY IF EXISTS companies_company_user_read ON public.companies;
CREATE POLICY companies_company_user_read ON public.companies
  FOR SELECT USING (current_setting('app.role',true) IN ('COMPANY_USER','PORTAL_HR','MASTER_ADMIN'));
DROP POLICY IF EXISTS company_hr_invites_member_access ON public.company_hr_invitations;
CREATE POLICY company_hr_invites_member_access ON public.company_hr_invitations
  FOR ALL USING (current_setting('app.role',true) IN ('COMPANY_USER','PORTAL_HR','MASTER_ADMIN'))
  WITH CHECK (current_setting('app.role',true) IN ('COMPANY_USER','PORTAL_HR','MASTER_ADMIN'));
DROP POLICY IF EXISTS company_hr_invites_public_read ON public.company_hr_invitations;
CREATE POLICY company_hr_invites_public_read ON public.company_hr_invitations
  FOR SELECT USING (current_setting('app.role',true) = 'PUBLIC');
DROP POLICY IF EXISTS company_hr_invites_public_update ON public.company_hr_invitations;
CREATE POLICY company_hr_invites_public_update ON public.company_hr_invitations
  FOR UPDATE USING (current_setting('app.role',true) = 'PUBLIC')
  WITH CHECK (current_setting('app.role',true) = 'PUBLIC');
DROP POLICY IF EXISTS company_domains_staff_manage ON public.company_domains;
CREATE POLICY company_domains_staff_manage ON public.company_domains
  FOR ALL USING (current_setting('app.role',true) IN ('PORTAL_HR','MASTER_ADMIN'))
  WITH CHECK (current_setting('app.role',true) IN ('PORTAL_HR','MASTER_ADMIN'));
DROP POLICY IF EXISTS company_domains_member_read ON public.company_domains;
CREATE POLICY company_domains_member_read ON public.company_domains
  FOR SELECT USING (current_setting('app.role',true) IN ('COMPANY_USER','PORTAL_HR','MASTER_ADMIN'));
DROP POLICY IF EXISTS company_domains_public_signup ON public.company_domains;
CREATE POLICY company_domains_public_signup ON public.company_domains
  FOR INSERT WITH CHECK (current_setting('app.role',true) = 'PUBLIC');
DROP POLICY IF EXISTS company_user_profiles_self_update ON public.company_user_profiles;
CREATE POLICY company_user_profiles_self_update ON public.company_user_profiles
  FOR UPDATE USING (user_id = nullif(current_setting('app.user_id',true),'')::uuid)
  WITH CHECK (user_id = nullif(current_setting('app.user_id',true),'')::uuid);

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hilabs_app') THEN
    GRANT SELECT,INSERT,UPDATE ON public.company_hr_invitations TO hilabs_app;
    GRANT SELECT,INSERT,UPDATE ON public.company_domains TO hilabs_app;
    GRANT SELECT,UPDATE ON public.company_user_profiles TO hilabs_app;
    GRANT SELECT,UPDATE ON public.company_memberships TO hilabs_app;
  END IF;
END $$;
