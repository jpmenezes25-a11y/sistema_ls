BEGIN;
CREATE TABLE IF NOT EXISTS ls_finance.daily_email_summaries (
  summary_date date PRIMARY KEY,
  status text NOT NULL CHECK (status IN ('sending','sent','failed','uncertain')),
  attempt_id uuid NOT NULL,
  attempted_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  message_id text,
  error_code text
);
REVOKE ALL ON ls_finance.daily_email_summaries FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='ls_api') THEN
    GRANT SELECT,INSERT,UPDATE ON ls_finance.daily_email_summaries TO ls_api;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='bpo_app') THEN
    GRANT SELECT,INSERT,UPDATE ON ls_finance.daily_email_summaries TO bpo_app;
  END IF;
END $$;
COMMIT;
