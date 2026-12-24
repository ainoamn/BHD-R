-- Manual source number on a journal: invoice, quotation, receipt, or any external voucher.
ALTER TABLE "journal_entries" ADD COLUMN IF NOT EXISTS "document_number" varchar(120);

UPDATE "journal_entries"
SET "document_number" = substring("description" from 'INV-[0-9]{4}-[0-9]+')
WHERE "document_number" IS NULL
  AND "description" ~ 'INV-[0-9]{4}-[0-9]+';

UPDATE "journal_entries"
SET "document_number" = substring("description" from 'SCH-[A-Z0-9-]+')
WHERE "document_number" IS NULL
  AND "description" ~ 'SCH-[A-Z0-9-]+';

UPDATE "journal_entries"
SET "document_number" = substring("description" from 'EXP-[A-Z0-9-]+')
WHERE "document_number" IS NULL
  AND "description" ~ 'EXP-[A-Z0-9-]+';

UPDATE "journal_entries"
SET "document_number" = substring("description" from 'ST-[A-Z0-9]+')
WHERE "document_number" IS NULL
  AND "description" ~ 'ST-[A-Z0-9]+';

UPDATE "journal_entries"
SET "document_number" = substring("description" from 'RSV-[A-Z0-9]+')
WHERE "document_number" IS NULL
  AND "description" ~ 'RSV-[A-Z0-9]+';
