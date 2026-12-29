-- Meter photos and accounts marked as not present on a property or unit.

ALTER TABLE "utility_accounts"
  ADD COLUMN IF NOT EXISTS "absent" boolean NOT NULL DEFAULT false;

ALTER TABLE "utility_accounts"
  ADD COLUMN IF NOT EXISTS "meter_photo_asset_id" uuid REFERENCES "media_assets"("id");
