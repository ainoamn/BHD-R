-- Keep live sync covering writes that previously stayed invisible to other sessions:
-- booking files, cheque follow-up, holds, saved roles, and reservation documents.

DO $$
DECLARE
  target text;
  targets text[] := ARRAY[
    'workflow_events',
    'cheque_operations',
    'cheque_return_cases',
    'cheque_deposit_batches',
    'holds',
    'organization_roles',
    'reservation_documents'
  ];
BEGIN
  IF to_regprocedure('live_changes_capture()') IS NULL THEN
    RETURN;
  END IF;

  FOREACH target IN ARRAY targets LOOP
    IF NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = target AND column_name = 'organization_id'
    ) THEN
      CONTINUE;
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = target
        AND column_name = 'id' AND data_type = 'uuid'
    ) THEN
      CONTINUE;
    END IF;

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
END;
$$;
