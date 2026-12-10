ALTER TABLE cafe_branches
  ADD COLUMN IF NOT EXISTS amenities JSONB NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(amenities) = 'array');
