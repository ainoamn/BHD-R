-- Phone joins the property service meters. Water and sewage stay combinable from site admin.

ALTER TABLE "utility_meters" DROP CONSTRAINT IF EXISTS "utility_meters_type_check";
ALTER TABLE "utility_meters"
  ADD CONSTRAINT "utility_meters_type_check"
  CHECK ("utility_type" IN ('electricity', 'water', 'sewage', 'gas', 'internet', 'phone', 'cooling', 'other'));
