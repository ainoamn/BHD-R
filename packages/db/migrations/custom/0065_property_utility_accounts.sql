-- Property service accounts and monthly utility bills.
-- Oman starts with electricity, combined water and sewage, and internet.
-- Water and sewage can be split, and other services such as gas can be added later.

ALTER TABLE "utility_meters" DROP CONSTRAINT IF EXISTS "utility_meters_type_check";
ALTER TABLE "utility_meters"
  ADD CONSTRAINT "utility_meters_type_check"
  CHECK ("utility_type" IN ('electricity', 'water', 'sewage', 'gas', 'internet', 'cooling', 'other'));

CREATE TABLE IF NOT EXISTS "utility_service_types" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id"),
  "code" varchar(40) NOT NULL,
  "name_ar" varchar(120) NOT NULL,
  "name_en" varchar(120) NOT NULL,
  "covers" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "active" boolean NOT NULL DEFAULT true,
  "sort_order" integer NOT NULL DEFAULT 100
);

CREATE UNIQUE INDEX IF NOT EXISTS "utility_service_types_org_code_unique"
  ON "utility_service_types" ("organization_id", "code");
CREATE INDEX IF NOT EXISTS "utility_service_types_org_idx"
  ON "utility_service_types" ("organization_id");

CREATE TABLE IF NOT EXISTS "utility_accounts" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id"),
  "property_id" uuid NOT NULL REFERENCES "properties"("id"),
  "unit_id" uuid REFERENCES "units"("id"),
  "service_code" varchar(40) NOT NULL,
  "account_number" varchar(120),
  "meter_number" varchar(120),
  "provider" varchar(160),
  "billing_mode" varchar(16) NOT NULL DEFAULT 'postpaid',
  "source" varchar(16) NOT NULL DEFAULT 'manual',
  "meter_id" uuid REFERENCES "utility_meters"("id"),
  "currency" varchar(3) NOT NULL DEFAULT 'OMR',
  "minor_unit" integer NOT NULL DEFAULT 3,
  "active" boolean NOT NULL DEFAULT true,
  "notes" text
);

CREATE UNIQUE INDEX IF NOT EXISTS "utility_accounts_scope_unique"
  ON "utility_accounts" (
    "organization_id",
    "property_id",
    COALESCE("unit_id", '00000000-0000-0000-0000-000000000000'::uuid),
    "service_code"
  )
  WHERE "active";
CREATE INDEX IF NOT EXISTS "utility_accounts_org_idx" ON "utility_accounts" ("organization_id");
CREATE INDEX IF NOT EXISTS "utility_accounts_property_idx" ON "utility_accounts" ("property_id");
CREATE INDEX IF NOT EXISTS "utility_accounts_unit_idx" ON "utility_accounts" ("unit_id");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'utility_accounts_mode_check') THEN
    ALTER TABLE "utility_accounts"
      ADD CONSTRAINT "utility_accounts_mode_check"
      CHECK ("billing_mode" IN ('prepaid', 'postpaid'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'utility_accounts_source_check') THEN
    ALTER TABLE "utility_accounts"
      ADD CONSTRAINT "utility_accounts_source_check"
      CHECK ("source" IN ('meter', 'profile', 'manual'));
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "utility_bills" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id"),
  "account_id" uuid NOT NULL REFERENCES "utility_accounts"("id"),
  "period_year" integer NOT NULL,
  "period_month" integer NOT NULL,
  "due_on" date,
  "amount_minor" bigint NOT NULL,
  "paid_minor" bigint NOT NULL DEFAULT 0,
  "previous_reading" varchar(40),
  "current_reading" varchar(40),
  "consumption" varchar(40),
  "notes" text,
  "entered_by_user_id" uuid REFERENCES "users"("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "utility_bills_account_period_unique"
  ON "utility_bills" ("account_id", "period_year", "period_month");
CREATE INDEX IF NOT EXISTS "utility_bills_org_idx" ON "utility_bills" ("organization_id");
CREATE INDEX IF NOT EXISTS "utility_bills_period_idx"
  ON "utility_bills" ("organization_id", "period_year", "period_month");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'utility_bills_period_check') THEN
    ALTER TABLE "utility_bills"
      ADD CONSTRAINT "utility_bills_period_check"
      CHECK ("period_month" BETWEEN 1 AND 12 AND "period_year" BETWEEN 2000 AND 2200);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'utility_bills_amount_check') THEN
    ALTER TABLE "utility_bills"
      ADD CONSTRAINT "utility_bills_amount_check"
      CHECK ("amount_minor" >= 0 AND "paid_minor" >= 0 AND "paid_minor" <= "amount_minor");
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "utility_payments" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id"),
  "bill_id" uuid NOT NULL REFERENCES "utility_bills"("id"),
  "account_id" uuid NOT NULL REFERENCES "utility_accounts"("id"),
  "paid_on" date NOT NULL,
  "amount_minor" bigint NOT NULL,
  "method" varchar(40),
  "reference" varchar(80),
  "notes" text,
  "entered_by_user_id" uuid REFERENCES "users"("id")
);

CREATE INDEX IF NOT EXISTS "utility_payments_org_idx" ON "utility_payments" ("organization_id");
CREATE INDEX IF NOT EXISTS "utility_payments_bill_idx" ON "utility_payments" ("bill_id");
CREATE INDEX IF NOT EXISTS "utility_payments_paid_on_idx"
  ON "utility_payments" ("organization_id", "paid_on");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'utility_payments_amount_check') THEN
    ALTER TABLE "utility_payments"
      ADD CONSTRAINT "utility_payments_amount_check"
      CHECK ("amount_minor" > 0);
  END IF;
END $$;

ALTER TABLE "utility_service_types" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "utility_accounts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "utility_bills" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "utility_payments" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "utility_service_types_tenant" ON "utility_service_types";
CREATE POLICY "utility_service_types_tenant" ON "utility_service_types"
  USING ("organization_id" = NULLIF(current_setting('app.organization_id', true), '')::uuid)
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.organization_id', true), '')::uuid);

DROP POLICY IF EXISTS "utility_accounts_tenant" ON "utility_accounts";
CREATE POLICY "utility_accounts_tenant" ON "utility_accounts"
  USING ("organization_id" = NULLIF(current_setting('app.organization_id', true), '')::uuid)
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.organization_id', true), '')::uuid);

DROP POLICY IF EXISTS "utility_bills_tenant" ON "utility_bills";
CREATE POLICY "utility_bills_tenant" ON "utility_bills"
  USING ("organization_id" = NULLIF(current_setting('app.organization_id', true), '')::uuid)
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.organization_id', true), '')::uuid);

DROP POLICY IF EXISTS "utility_payments_tenant" ON "utility_payments";
CREATE POLICY "utility_payments_tenant" ON "utility_payments"
  USING ("organization_id" = NULLIF(current_setting('app.organization_id', true), '')::uuid)
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.organization_id', true), '')::uuid);

DO $$
DECLARE
  target text;
  targets text[] := ARRAY[
    'utility_service_types',
    'utility_accounts',
    'utility_bills',
    'utility_payments'
  ];
BEGIN
  IF to_regprocedure('live_changes_capture()') IS NULL THEN
    RETURN;
  END IF;
  FOREACH target IN ARRAY targets LOOP
    EXECUTE format(
      'CREATE OR REPLACE TRIGGER live_changes_ins AFTER INSERT ON %I
         REFERENCING NEW TABLE AS new_rows
         FOR EACH STATEMENT EXECUTE FUNCTION live_changes_capture(%L)',
      target, 'id'
    );
    EXECUTE format(
      'CREATE OR REPLACE TRIGGER live_changes_upd AFTER UPDATE ON %I
         REFERENCING NEW TABLE AS new_rows
         FOR EACH STATEMENT EXECUTE FUNCTION live_changes_capture(%L)',
      target, 'id'
    );
    EXECUTE format(
      'CREATE OR REPLACE TRIGGER live_changes_del AFTER DELETE ON %I
         REFERENCING OLD TABLE AS old_rows
         FOR EACH STATEMENT EXECUTE FUNCTION live_changes_capture(%L)',
      target, 'id'
    );
  END LOOP;
END $$;
