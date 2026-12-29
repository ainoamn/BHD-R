-- One bill per account and month, with edit history and an optional attachment.

ALTER TABLE "utility_bills"
  ADD COLUMN IF NOT EXISTS "attachment_asset_id" uuid REFERENCES "media_assets"("id");

CREATE TABLE IF NOT EXISTS "utility_bill_revisions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id"),
  "bill_id" uuid NOT NULL REFERENCES "utility_bills"("id"),
  "account_id" uuid NOT NULL REFERENCES "utility_accounts"("id"),
  "changed_by_user_id" uuid REFERENCES "users"("id"),
  "action" varchar(20) NOT NULL,
  "previous_amount_minor" bigint,
  "amount_minor" bigint NOT NULL,
  "snapshot" jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS "utility_bill_revisions_bill_idx"
  ON "utility_bill_revisions" ("bill_id", "created_at");
CREATE INDEX IF NOT EXISTS "utility_bill_revisions_account_idx"
  ON "utility_bill_revisions" ("account_id", "created_at");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'utility_bill_revisions_action_check') THEN
    ALTER TABLE "utility_bill_revisions"
      ADD CONSTRAINT "utility_bill_revisions_action_check"
      CHECK ("action" IN ('created', 'updated'));
  END IF;
END $$;

ALTER TABLE "utility_bill_revisions" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "utility_bill_revisions_tenant" ON "utility_bill_revisions";
CREATE POLICY "utility_bill_revisions_tenant" ON "utility_bill_revisions"
  USING ("organization_id" = NULLIF(current_setting('app.organization_id', true), '')::uuid)
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.organization_id', true), '')::uuid);

DO $$
BEGIN
  IF to_regprocedure('live_changes_capture()') IS NULL THEN
    RETURN;
  END IF;
  EXECUTE '
    CREATE OR REPLACE TRIGGER live_changes_ins AFTER INSERT ON utility_bill_revisions
      REFERENCING NEW TABLE AS new_rows
      FOR EACH STATEMENT EXECUTE FUNCTION live_changes_capture(''id'')';
  EXECUTE '
    CREATE OR REPLACE TRIGGER live_changes_upd AFTER UPDATE ON utility_bill_revisions
      REFERENCING NEW TABLE AS new_rows
      FOR EACH STATEMENT EXECUTE FUNCTION live_changes_capture(''id'')';
END $$;
