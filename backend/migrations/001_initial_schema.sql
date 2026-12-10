CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE OR REPLACE FUNCTION is_valid_chennai_opening_hours(hours JSONB)
RETURNS BOOLEAN
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  day_name TEXT;
  day_value JSONB;
  period_value JSONB;
  day_status TEXT;
  opens_at TEXT;
  closes_at TEXT;
  closes_next_day BOOLEAN;
BEGIN
  IF hours IS NULL THEN
    RETURN TRUE;
  END IF;

  IF jsonb_typeof(hours) IS DISTINCT FROM 'object' THEN
    RETURN FALSE;
  END IF;

  IF NOT (hours ?& ARRAY['timezone', 'days'])
    OR (SELECT count(*) FROM jsonb_object_keys(hours)) <> 2 THEN
    RETURN FALSE;
  END IF;

  IF jsonb_typeof(hours->'timezone') IS DISTINCT FROM 'string'
    OR hours->>'timezone' IS DISTINCT FROM 'Asia/Kolkata' THEN
    RETURN FALSE;
  END IF;

  IF jsonb_typeof(hours->'days') IS DISTINCT FROM 'object' THEN
    RETURN FALSE;
  END IF;

  IF NOT ((hours->'days') ?& ARRAY[
      'monday',
      'tuesday',
      'wednesday',
      'thursday',
      'friday',
      'saturday',
      'sunday'
    ])
    OR (SELECT count(*) FROM jsonb_object_keys(hours->'days')) <> 7 THEN
    RETURN FALSE;
  END IF;

  FOREACH day_name IN ARRAY ARRAY[
    'monday',
    'tuesday',
    'wednesday',
    'thursday',
    'friday',
    'saturday',
    'sunday'
  ] LOOP
    day_value := hours->'days'->day_name;

    IF jsonb_typeof(day_value) IS DISTINCT FROM 'object' THEN
      RETURN FALSE;
    END IF;

    IF NOT (day_value ?& ARRAY['status', 'periods'])
      OR (SELECT count(*) FROM jsonb_object_keys(day_value)) <> 2 THEN
      RETURN FALSE;
    END IF;

    IF jsonb_typeof(day_value->'status') IS DISTINCT FROM 'string'
      OR jsonb_typeof(day_value->'periods') IS DISTINCT FROM 'array' THEN
      RETURN FALSE;
    END IF;

    day_status := day_value->>'status';

    IF day_status IS NOT DISTINCT FROM 'open' THEN
      IF jsonb_array_length(day_value->'periods') = 0 THEN
        RETURN FALSE;
      END IF;
    ELSIF day_status IS NOT DISTINCT FROM 'closed'
      OR day_status IS NOT DISTINCT FROM 'unknown' THEN
      IF jsonb_array_length(day_value->'periods') <> 0 THEN
        RETURN FALSE;
      END IF;
    ELSE
      RETURN FALSE;
    END IF;

    FOR period_value IN
      SELECT value
      FROM jsonb_array_elements(day_value->'periods')
    LOOP
      IF jsonb_typeof(period_value) IS DISTINCT FROM 'object' THEN
        RETURN FALSE;
      END IF;

      IF NOT (period_value ?& ARRAY['opens', 'closes', 'closesNextDay'])
        OR (SELECT count(*) FROM jsonb_object_keys(period_value)) <> 3 THEN
        RETURN FALSE;
      END IF;

      IF jsonb_typeof(period_value->'opens') IS DISTINCT FROM 'string'
        OR jsonb_typeof(period_value->'closes') IS DISTINCT FROM 'string'
        OR jsonb_typeof(period_value->'closesNextDay') IS DISTINCT FROM 'boolean' THEN
        RETURN FALSE;
      END IF;

      opens_at := period_value->>'opens';
      closes_at := period_value->>'closes';
      closes_next_day := (period_value->>'closesNextDay')::BOOLEAN;

      IF opens_at IS NULL
        OR closes_at IS NULL
        OR closes_next_day IS NULL
        OR opens_at !~ '^(?:[01][0-9]|2[0-3]):[0-5][0-9]$'
        OR closes_at !~ '^(?:[01][0-9]|2[0-3]):[0-5][0-9]$' THEN
        RETURN FALSE;
      END IF;

      IF (closes_at > opens_at AND closes_next_day)
        OR (closes_at <= opens_at AND NOT closes_next_day) THEN
        RETURN FALSE;
      END IF;
    END LOOP;
  END LOOP;

  RETURN TRUE;
END;
$$;

CREATE TABLE cafes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (btrim(name) <> ''),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE cafe_branches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cafe_id UUID NOT NULL REFERENCES cafes(id) ON DELETE RESTRICT,
  branch_name TEXT NULL CHECK (branch_name IS NULL OR btrim(branch_name) <> ''),
  address TEXT NOT NULL CHECK (btrim(address) <> ''),
  area TEXT NULL CHECK (area IS NULL OR btrim(area) <> ''),
  city TEXT NOT NULL CHECK (btrim(city) <> ''),
  latitude NUMERIC(9, 6) NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude NUMERIC(9, 6) NULL CHECK (longitude BETWEEN -180 AND 180),
  coordinate_source TEXT NULL CHECK (coordinate_source IS NULL OR btrim(coordinate_source) <> ''),
  coordinates_verified_at TIMESTAMPTZ NULL,
  rating_value NUMERIC(2, 1) NULL CHECK (rating_value BETWEEN 0 AND 5),
  review_count INTEGER NULL CHECK (review_count >= 0),
  rating_source TEXT NULL CHECK (rating_source IS NULL OR btrim(rating_source) <> ''),
  rating_verified_at TIMESTAMPTZ NULL,
  price_level SMALLINT NULL CHECK (price_level BETWEEN 1 AND 4),
  cost_for_two_inr INTEGER NULL CHECK (cost_for_two_inr >= 0),
  parking_available BOOLEAN NULL,
  opening_hours JSONB NULL CHECK (is_valid_chennai_opening_hours(opening_hours)),
  catalog_source_name TEXT NULL CHECK (catalog_source_name IS NULL OR btrim(catalog_source_name) <> ''),
  catalog_source_location_id TEXT NULL CHECK (catalog_source_location_id IS NULL OR btrim(catalog_source_location_id) <> ''),
  catalog_source_url TEXT NULL CHECK (catalog_source_url IS NULL OR btrim(catalog_source_url) <> ''),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  editorial_summary TEXT NULL,
  featured BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (
    (latitude IS NULL
      AND longitude IS NULL
      AND coordinate_source IS NULL
      AND coordinates_verified_at IS NULL)
    OR
    (latitude IS NOT NULL
      AND longitude IS NOT NULL
      AND coordinate_source IS NOT NULL)
  ),
  CHECK (
    (rating_value IS NULL
      AND rating_source IS NULL
      AND rating_verified_at IS NULL)
    OR
    (rating_value IS NOT NULL
      AND rating_source IS NOT NULL)
  )
);

CREATE TABLE cafe_photos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cafe_branch_id UUID NOT NULL REFERENCES cafe_branches(id) ON DELETE RESTRICT,
  image_url TEXT NOT NULL CHECK (btrim(image_url) <> ''),
  thumbnail_url TEXT NULL,
  source_name TEXT NOT NULL CHECK (btrim(source_name) <> ''),
  source_photo_id TEXT NULL,
  source_url TEXT NOT NULL CHECK (btrim(source_url) <> ''),
  attribution_text TEXT NULL,
  attribution_url TEXT NULL,
  license_text TEXT NULL,
  license_url TEXT NULL,
  approval_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (approval_status IN ('pending', 'approved', 'rejected')),
  is_usable BOOLEAN NOT NULL DEFAULT FALSE,
  approved_at TIMESTAMPTZ NULL,
  approval_notes TEXT NULL,
  position SMALLINT NOT NULL DEFAULT 0 CHECK (position >= 0),
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (
    (approval_status = 'approved' AND approved_at IS NOT NULL)
    OR
    (approval_status <> 'approved' AND approved_at IS NULL)
  ),
  CHECK (
    NOT is_primary
    OR (approval_status = 'approved' AND is_usable = TRUE)
  )
);

CREATE TABLE editorial_tags (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  label TEXT NOT NULL UNIQUE CHECK (btrim(label) <> '')
);

CREATE TABLE cafe_branch_tags (
  cafe_branch_id UUID NOT NULL REFERENCES cafe_branches(id) ON DELETE CASCADE,
  editorial_tag_id UUID NOT NULL REFERENCES editorial_tags(id) ON DELETE RESTRICT,
  PRIMARY KEY (cafe_branch_id, editorial_tag_id)
);

CREATE INDEX cafe_branches_cafe_id_idx ON cafe_branches (cafe_id);

CREATE INDEX cafe_branches_published_city_area_idx
  ON cafe_branches (city, area, id)
  WHERE status = 'published';

CREATE UNIQUE INDEX cafe_branches_source_location_idx
  ON cafe_branches (catalog_source_name, catalog_source_location_id)
  WHERE catalog_source_name IS NOT NULL
    AND catalog_source_location_id IS NOT NULL;

CREATE INDEX cafe_photos_branch_position_idx
  ON cafe_photos (cafe_branch_id, position);

CREATE UNIQUE INDEX cafe_photos_one_primary_per_branch_idx
  ON cafe_photos (cafe_branch_id)
  WHERE is_primary;

CREATE UNIQUE INDEX cafe_photos_source_photo_idx
  ON cafe_photos (source_name, source_photo_id)
  WHERE source_photo_id IS NOT NULL;

CREATE INDEX cafe_branch_tags_tag_branch_idx
  ON cafe_branch_tags (editorial_tag_id, cafe_branch_id);

CREATE OR REPLACE FUNCTION assert_published_branch_requirements(target_branch_id UUID)
RETURNS VOID
LANGUAGE plpgsql
AS $$
DECLARE
  branch_status TEXT;
  branch_latitude NUMERIC(9, 6);
  branch_longitude NUMERIC(9, 6);
  branch_coordinate_source TEXT;
  branch_coordinates_verified_at TIMESTAMPTZ;
BEGIN
  SELECT
    status,
    latitude,
    longitude,
    coordinate_source,
    coordinates_verified_at
  INTO
    branch_status,
    branch_latitude,
    branch_longitude,
    branch_coordinate_source,
    branch_coordinates_verified_at
  FROM cafe_branches
  WHERE id = target_branch_id
  FOR UPDATE;

  IF NOT FOUND OR branch_status <> 'published' THEN
    RETURN;
  END IF;

  IF branch_latitude IS NULL
    OR branch_longitude IS NULL
    OR branch_coordinate_source IS NULL
    OR branch_coordinates_verified_at IS NULL THEN
    RAISE EXCEPTION
      'Published cafe branch % requires verified latitude and longitude',
      target_branch_id;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM cafe_photos
    WHERE cafe_branch_id = target_branch_id
      AND approval_status = 'approved'
      AND is_usable = TRUE
  ) THEN
    RAISE EXCEPTION
      'Published cafe branch % requires at least one approved usable photo',
      target_branch_id;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION enforce_published_branch_requirements()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_TABLE_NAME = 'cafe_branches' THEN
    IF TG_OP = 'DELETE' THEN
      PERFORM assert_published_branch_requirements(OLD.id);
    ELSE
      PERFORM assert_published_branch_requirements(NEW.id);
    END IF;

  ELSIF TG_OP = 'INSERT' THEN
    PERFORM assert_published_branch_requirements(NEW.cafe_branch_id);

  ELSIF TG_OP = 'DELETE' THEN
    PERFORM assert_published_branch_requirements(OLD.cafe_branch_id);

  ELSE
    IF OLD.cafe_branch_id < NEW.cafe_branch_id THEN
      PERFORM assert_published_branch_requirements(OLD.cafe_branch_id);
      PERFORM assert_published_branch_requirements(NEW.cafe_branch_id);
    ELSIF OLD.cafe_branch_id > NEW.cafe_branch_id THEN
      PERFORM assert_published_branch_requirements(NEW.cafe_branch_id);
      PERFORM assert_published_branch_requirements(OLD.cafe_branch_id);
    ELSE
      PERFORM assert_published_branch_requirements(OLD.cafe_branch_id);
    END IF;
  END IF;

  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER published_branch_requirements_on_branch_change
AFTER INSERT OR UPDATE OF
  status,
  latitude,
  longitude,
  coordinate_source,
  coordinates_verified_at
  OR DELETE
ON cafe_branches
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION enforce_published_branch_requirements();

CREATE CONSTRAINT TRIGGER published_branch_requirements_on_photo_change
AFTER INSERT OR UPDATE OF
  cafe_branch_id,
  approval_status,
  is_usable
  OR DELETE
ON cafe_photos
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION enforce_published_branch_requirements();
