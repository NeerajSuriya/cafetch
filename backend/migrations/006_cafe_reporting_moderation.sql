CREATE TABLE cafe_users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username TEXT NOT NULL UNIQUE CHECK (btrim(username) <> ''),
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE cafe_user_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES cafe_users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX cafe_user_sessions_expiry_idx ON cafe_user_sessions (expires_at);

CREATE TABLE cafe_user_hides (
  user_id UUID NOT NULL REFERENCES cafe_users(id) ON DELETE CASCADE,
  cafe_branch_id UUID NOT NULL REFERENCES cafe_branches(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, cafe_branch_id)
);

CREATE TABLE cafe_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES cafe_users(id) ON DELETE RESTRICT,
  cafe_branch_id UUID NOT NULL REFERENCES cafe_branches(id) ON DELETE RESTRICT,
  reason TEXT NOT NULL CHECK (reason IN ('not-suitable', 'incorrect-cover', 'incorrect-information', 'permanently-closed', 'other')),
  details TEXT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'dismissed', 'actioned')),
  resolution TEXT NULL,
  resolved_by TEXT NULL,
  resolved_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX cafe_reports_one_pending_per_user_branch_idx
  ON cafe_reports (user_id, cafe_branch_id) WHERE status = 'pending';
CREATE INDEX cafe_reports_pending_branch_idx ON cafe_reports (cafe_branch_id, created_at DESC) WHERE status = 'pending';
CREATE INDEX cafe_reports_user_created_idx ON cafe_reports (user_id, created_at DESC);

CREATE TABLE cafe_moderation_overrides (
  cafe_branch_id UUID PRIMARY KEY REFERENCES cafe_branches(id) ON DELETE CASCADE,
  global_visibility TEXT NOT NULL DEFAULT 'visible' CHECK (global_visibility IN ('visible', 'hidden')),
  cover_photo_id UUID NULL REFERENCES cafe_photos(id) ON DELETE SET NULL,
  decision_note TEXT NULL,
  updated_by TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX cafe_moderation_hidden_idx ON cafe_moderation_overrides (cafe_branch_id) WHERE global_visibility = 'hidden';
