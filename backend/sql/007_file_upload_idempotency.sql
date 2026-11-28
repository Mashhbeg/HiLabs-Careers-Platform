-- Idempotency data for POST /api/v1/files/uploads (24-hour replay window).
ALTER TABLE public.files
  ADD COLUMN IF NOT EXISTS idempotency_key text,
  ADD COLUMN IF NOT EXISTS request_hash text;

CREATE UNIQUE INDEX IF NOT EXISTS files_owner_idempotency_key_unique_idx
  ON public.files (owner_user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- POST /api/v1/students/me/resumes uses the same 24-hour replay rules.
ALTER TABLE public.student_resumes
  ADD COLUMN IF NOT EXISTS idempotency_key text,
  ADD COLUMN IF NOT EXISTS request_hash text;

CREATE UNIQUE INDEX IF NOT EXISTS student_resumes_owner_idempotency_key_unique_idx
  ON public.student_resumes (student_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;
