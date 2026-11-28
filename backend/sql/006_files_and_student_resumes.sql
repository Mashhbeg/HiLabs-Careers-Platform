-- Shared uploaded-file metadata and student resume records.
-- The PRD specifies the file lifecycle and resume APIs, but not the exact
-- database schema. This migration uses one files table for the supported
-- file purposes and a separate student_resumes table for resume selection.

CREATE TABLE IF NOT EXISTS public.files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (
    purpose IN ('RESUME', 'PROFILE_PHOTO', 'COMPANY_LOGO', 'ALLOWLIST_CSV')
  ),
  filename text NOT NULL CHECK (char_length(btrim(filename)) BETWEEN 1 AND 255),
  content_type text NOT NULL CHECK (btrim(content_type) <> ''),
  size_bytes bigint NOT NULL CHECK (size_bytes > 0),
  storage_key text NOT NULL UNIQUE CHECK (btrim(storage_key) <> ''),
  status text NOT NULL DEFAULT 'PENDING' CHECK (
    status IN ('PENDING', 'READY', 'REJECTED')
  ),
  virus_scan_status text NOT NULL DEFAULT 'PENDING' CHECK (
    virus_scan_status IN ('PENDING', 'CLEAN', 'INFECTED', 'ERROR')
  ),
  upload_expires_at timestamptz,
  uploaded_at timestamptz,
  scan_completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS files_owner_purpose_created_idx
  ON public.files (owner_user_id, purpose, created_at DESC);

CREATE INDEX IF NOT EXISTS files_pending_scan_idx
  ON public.files (created_at)
  WHERE status = 'PENDING' AND virus_scan_status = 'PENDING';

CREATE TABLE IF NOT EXISTS public.student_resumes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  file_id uuid NOT NULL UNIQUE REFERENCES public.files(id) ON DELETE RESTRICT,
  is_current boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS student_resumes_student_created_idx
  ON public.student_resumes (student_id, created_at DESC, id DESC);

CREATE UNIQUE INDEX IF NOT EXISTS student_resumes_one_current_per_student_idx
  ON public.student_resumes (student_id)
  WHERE is_current;
