-- Cheque CMS foundation: hold/replace ops, custody & lineage, deposit batches, bounce catalog.

ALTER TYPE "cheque_review_status" ADD VALUE IF NOT EXISTS 'on_hold';

DO $$
BEGIN
  ALTER TYPE "cheque_operation_type" ADD VALUE IF NOT EXISTS 'hold';
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$
BEGIN
  ALTER TYPE "cheque_operation_type" ADD VALUE IF NOT EXISTS 'release_hold';
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$
BEGIN
  ALTER TYPE "cheque_operation_type" ADD VALUE IF NOT EXISTS 'replace';
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "cheques"
  ADD COLUMN IF NOT EXISTS "internal_ref" varchar(40),
  ADD COLUMN IF NOT EXISTS "purpose" varchar(80),
  ADD COLUMN IF NOT EXISTS "custody_location" varchar(120),
  ADD COLUMN IF NOT EXISTS "hold_until" date,
  ADD COLUMN IF NOT EXISTS "replaces_cheque_id" uuid REFERENCES "cheques"("id"),
  ADD COLUMN IF NOT EXISTS "replaced_by_cheque_id" uuid REFERENCES "cheques"("id"),
  ADD COLUMN IF NOT EXISTS "deposit_batch_id" uuid;

CREATE UNIQUE INDEX IF NOT EXISTS "cheques_org_internal_ref_unique"
  ON "cheques" ("organization_id", "internal_ref")
  WHERE "internal_ref" IS NOT NULL;

CREATE INDEX IF NOT EXISTS "cheques_replaces_idx" ON "cheques" ("replaces_cheque_id");
CREATE INDEX IF NOT EXISTS "cheques_hold_until_idx" ON "cheques" ("organization_id", "hold_until");

CREATE TABLE IF NOT EXISTS "cheque_bounce_reasons" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL,
  "organization_id" uuid REFERENCES "organizations"("id"),
  "code" varchar(40) NOT NULL,
  "label_ar" varchar(160) NOT NULL,
  "label_en" varchar(160) NOT NULL,
  "active" boolean NOT NULL DEFAULT true,
  "sort_order" integer NOT NULL DEFAULT 100
);

CREATE UNIQUE INDEX IF NOT EXISTS "cheque_bounce_reasons_system_code_unique"
  ON "cheque_bounce_reasons" ("code")
  WHERE "organization_id" IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "cheque_bounce_reasons_org_code_unique"
  ON "cheque_bounce_reasons" ("organization_id", "code")
  WHERE "organization_id" IS NOT NULL;

INSERT INTO "cheque_bounce_reasons" ("code", "label_ar", "label_en", "sort_order")
SELECT v.code, v.label_ar, v.label_en, v.sort_order
FROM (
  VALUES
    ('insufficient_funds', 'عدم كفاية الرصيد', 'Insufficient funds', 10),
    ('account_closed', 'الحساب مغلق', 'Account closed', 20),
    ('signature', 'التوقيع غير مطابق', 'Signature mismatch', 30),
    ('amount_mismatch', 'اختلاف المبلغ كتابةً ورقماً', 'Amount words/figures mismatch', 40),
    ('alteration', 'تعديل غير معتمد على الشيك', 'Unauthorised alteration', 50),
    ('stop_payment', 'طلب إيقاف دفع الشيك', 'Stop-payment order', 60),
    ('post_dated', 'شيك بتاريخ مستقبلي', 'Post-dated', 70),
    ('stale', 'شيك منتهي المدة', 'Stale / expired', 80),
    ('technical', 'خطأ فني أو بيانات غير صحيحة', 'Technical / data error', 90),
    ('other', 'سبب آخر', 'Other', 100)
) AS v(code, label_ar, label_en, sort_order)
WHERE NOT EXISTS (
  SELECT 1 FROM "cheque_bounce_reasons" r
  WHERE r."organization_id" IS NULL AND r."code" = v.code
);

CREATE TABLE IF NOT EXISTS "cheque_deposit_batches" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id"),
  "reference" varchar(64) NOT NULL,
  "bank_name" varchar(160),
  "bank_account_memo" varchar(160),
  "deposited_on" date NOT NULL,
  "cheque_count" integer NOT NULL DEFAULT 0,
  "total_minor" bigint NOT NULL DEFAULT 0,
  "currency" varchar(3) NOT NULL DEFAULT 'OMR',
  "status" varchar(24) NOT NULL DEFAULT 'submitted',
  "notes" text,
  "actor_user_id" uuid REFERENCES "users"("id"),
  "receipt_media_id" uuid REFERENCES "media_assets"("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "cheque_deposit_batches_org_ref_unique"
  ON "cheque_deposit_batches" ("organization_id", "reference");
CREATE INDEX IF NOT EXISTS "cheque_deposit_batches_org_date_idx"
  ON "cheque_deposit_batches" ("organization_id", "deposited_on");

CREATE TABLE IF NOT EXISTS "cheque_deposit_batch_items" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id"),
  "batch_id" uuid NOT NULL REFERENCES "cheque_deposit_batches"("id") ON DELETE CASCADE,
  "cheque_id" uuid NOT NULL REFERENCES "cheques"("id") ON DELETE CASCADE,
  "amount_minor" bigint NOT NULL,
  "currency" varchar(3) NOT NULL DEFAULT 'OMR'
);

CREATE UNIQUE INDEX IF NOT EXISTS "cheque_deposit_batch_items_cheque_unique"
  ON "cheque_deposit_batch_items" ("cheque_id");
CREATE INDEX IF NOT EXISTS "cheque_deposit_batch_items_batch_idx"
  ON "cheque_deposit_batch_items" ("batch_id");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'cheques_deposit_batch_fk'
  ) THEN
    ALTER TABLE "cheques"
      ADD CONSTRAINT "cheques_deposit_batch_fk"
      FOREIGN KEY ("deposit_batch_id") REFERENCES "cheque_deposit_batches"("id");
  END IF;
END $$;

ALTER TABLE "cheque_deposit_batches" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "cheque_deposit_batch_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "cheque_bounce_reasons" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "cheque_deposit_batches_tenant" ON "cheque_deposit_batches";
CREATE POLICY "cheque_deposit_batches_tenant" ON "cheque_deposit_batches"
  USING ("organization_id" = NULLIF(current_setting('app.organization_id', true), '')::uuid)
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.organization_id', true), '')::uuid);

DROP POLICY IF EXISTS "cheque_deposit_batch_items_tenant" ON "cheque_deposit_batch_items";
CREATE POLICY "cheque_deposit_batch_items_tenant" ON "cheque_deposit_batch_items"
  USING ("organization_id" = NULLIF(current_setting('app.organization_id', true), '')::uuid)
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.organization_id', true), '')::uuid);

DROP POLICY IF EXISTS "cheque_bounce_reasons_read" ON "cheque_bounce_reasons";
CREATE POLICY "cheque_bounce_reasons_read" ON "cheque_bounce_reasons"
  FOR SELECT
  USING (
    "organization_id" IS NULL
    OR "organization_id" = NULLIF(current_setting('app.organization_id', true), '')::uuid
  );

DROP POLICY IF EXISTS "cheque_bounce_reasons_write" ON "cheque_bounce_reasons";
CREATE POLICY "cheque_bounce_reasons_write" ON "cheque_bounce_reasons"
  FOR ALL
  USING ("organization_id" = NULLIF(current_setting('app.organization_id', true), '')::uuid)
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.organization_id', true), '')::uuid);
