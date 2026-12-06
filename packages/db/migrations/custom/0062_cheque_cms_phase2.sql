-- Cheque CMS phase 2: partial collect after bounce, follow-up cases.

DO $$
BEGIN
  ALTER TYPE "cheque_operation_type" ADD VALUE IF NOT EXISTS 'partial_collect';
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$
BEGIN
  ALTER TYPE "cheque_operation_type" ADD VALUE IF NOT EXISTS 'follow_up';
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "cheque_return_cases" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id"),
  "cheque_id" uuid NOT NULL REFERENCES "cheques"("id") ON DELETE CASCADE,
  "status" varchar(24) NOT NULL DEFAULT 'open',
  "bounce_reason" varchar(80),
  "bank_fee_minor" bigint NOT NULL DEFAULT 0,
  "penalty_minor" bigint NOT NULL DEFAULT 0,
  "collected_minor" bigint NOT NULL DEFAULT 0,
  "currency" varchar(3) NOT NULL DEFAULT 'OMR',
  "next_follow_up_on" date,
  "assignee_user_id" uuid REFERENCES "users"("id"),
  "last_contact_at" timestamptz,
  "last_contact_note" text,
  "closed_at" timestamptz,
  "notes" text
);

CREATE UNIQUE INDEX IF NOT EXISTS "cheque_return_cases_open_cheque_unique"
  ON "cheque_return_cases" ("cheque_id")
  WHERE "status" = 'open';
CREATE INDEX IF NOT EXISTS "cheque_return_cases_org_status_idx"
  ON "cheque_return_cases" ("organization_id", "status", "next_follow_up_on");

ALTER TABLE "cheque_return_cases" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "cheque_return_cases_tenant" ON "cheque_return_cases";
CREATE POLICY "cheque_return_cases_tenant" ON "cheque_return_cases"
  USING ("organization_id" = NULLIF(current_setting('app.organization_id', true), '')::uuid)
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.organization_id', true), '')::uuid);
