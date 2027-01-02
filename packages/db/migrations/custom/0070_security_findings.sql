-- Site-admin vulnerability register. Additive. Findings are defensive notes only.

CREATE TABLE IF NOT EXISTS security_findings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  check_key varchar(80) NOT NULL,
  title_ar varchar(200) NOT NULL,
  title_en varchar(200) NOT NULL,
  severity varchar(16) NOT NULL,
  status varchar(24) NOT NULL DEFAULT 'open',
  category varchar(40) NOT NULL,
  detail_ar text NOT NULL DEFAULT '',
  detail_en text NOT NULL DEFAULT '',
  evidence varchar(240) NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES users(id),
  CONSTRAINT security_findings_check_key_unique UNIQUE (check_key),
  CONSTRAINT security_findings_severity_check
    CHECK (severity IN ('critical', 'high', 'medium', 'low', 'info')),
  CONSTRAINT security_findings_status_check
    CHECK (status IN ('open', 'in_progress', 'fixed', 'accepted', 'false_positive'))
);

CREATE INDEX IF NOT EXISTS security_findings_status_idx
  ON security_findings (status, severity, last_seen_at DESC);

CREATE TABLE IF NOT EXISTS security_finding_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  finding_id uuid NOT NULL REFERENCES security_findings(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  actor_user_id uuid REFERENCES users(id),
  event varchar(32) NOT NULL,
  from_status varchar(24),
  to_status varchar(24),
  note text NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS security_finding_events_finding_idx
  ON security_finding_events (finding_id, created_at DESC);
