-- A property or unit can hold more than one active account for the same service.
-- Migration 0065 recreates the one-account unique index on every migrate, so this file
-- drops it again and leaves a plain lookup index in its place.

DROP INDEX IF EXISTS "utility_accounts_scope_unique";

CREATE INDEX IF NOT EXISTS "utility_accounts_scope_idx"
  ON "utility_accounts" (
    "organization_id",
    "property_id",
    COALESCE("unit_id", '00000000-0000-0000-0000-000000000000'::uuid),
    "service_code"
  )
  WHERE "active";
