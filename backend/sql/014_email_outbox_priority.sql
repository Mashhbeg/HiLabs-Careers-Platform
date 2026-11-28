-- Separate security mail from other notifications so verification/invitation
-- messages are always handled first and non-security mail can pause near quota.

ALTER TABLE public.email_outbox
  ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT 'NOTIFICATION'
    CHECK (category IN ('SECURITY', 'NOTIFICATION'));

CREATE INDEX IF NOT EXISTS email_outbox_priority_due_idx
  ON public.email_outbox (category, available_at, created_at)
  WHERE status IN ('PENDING', 'SENDING');

REVOKE ALL ON public.email_outbox FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.email_outbox TO postgres;
