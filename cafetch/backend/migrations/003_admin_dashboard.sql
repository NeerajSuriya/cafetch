ALTER TABLE cafe_photos
  ADD COLUMN IF NOT EXISTS photo_category TEXT
    CHECK (photo_category IS NULL OR photo_category IN ('interior', 'exterior', 'seating', 'food', 'drinks', 'other')),
  ADD COLUMN IF NOT EXISTS usage_permission_status TEXT NOT NULL DEFAULT 'unverified'
    CHECK (usage_permission_status IN ('unverified', 'personal-development', 'public-release', 'denied')),
  ADD COLUMN IF NOT EXISTS usage_permission_evidence TEXT,
  ADD COLUMN IF NOT EXISTS reviewed_by TEXT,
  ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;

ALTER TABLE cafe_branch_tags
  ADD COLUMN IF NOT EXISTS evidence_note TEXT,
  ADD COLUMN IF NOT EXISTS evidence_url TEXT,
  ADD COLUMN IF NOT EXISTS assigned_by TEXT,
  ADD COLUMN IF NOT EXISTS assigned_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS admin_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash TEXT NOT NULL UNIQUE,
  csrf_token TEXT NOT NULL,
  username TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS admin_sessions_expiry_idx ON admin_sessions (expires_at);

CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id UUID NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS admin_audit_logs_created_at_idx
  ON admin_audit_logs (created_at DESC);

INSERT INTO editorial_tags (slug, label) VALUES
  ('cozy', 'Cozy'),
  ('aesthetic', 'Aesthetic'),
  ('work-friendly', 'Work-friendly'),
  ('date-spot', 'Date spot'),
  ('outdoor', 'Outdoor')
ON CONFLICT (slug) DO NOTHING;
