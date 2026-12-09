ALTER TABLE cafe_branches
  ADD COLUMN publication_policy TEXT NOT NULL DEFAULT 'public-release'
    CHECK (publication_policy IN ('personal-development', 'public-release'));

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
  branch_publication_policy TEXT;
BEGIN
  SELECT
    status,
    latitude,
    longitude,
    coordinate_source,
    coordinates_verified_at,
    publication_policy
  INTO
    branch_status,
    branch_latitude,
    branch_longitude,
    branch_coordinate_source,
    branch_coordinates_verified_at,
    branch_publication_policy
  FROM cafe_branches
  WHERE id = target_branch_id
  FOR UPDATE;

  IF NOT FOUND OR branch_status <> 'published' THEN
    RETURN;
  END IF;

  IF branch_latitude IS NULL
    OR branch_longitude IS NULL
    OR branch_coordinate_source IS NULL
    OR (
      branch_coordinates_verified_at IS NULL
      AND NOT (
        branch_publication_policy = 'personal-development'
        AND branch_coordinate_source = 'indiarestros'
      )
    ) THEN
    RAISE EXCEPTION
      'Published cafe branch % requires coordinates; public release also requires independent verification',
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

DROP TRIGGER IF EXISTS published_branch_requirements_on_branch_change ON cafe_branches;

CREATE CONSTRAINT TRIGGER published_branch_requirements_on_branch_change
AFTER INSERT OR UPDATE OF
  status,
  publication_policy,
  latitude,
  longitude,
  coordinate_source,
  coordinates_verified_at
  OR DELETE
ON cafe_branches
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION enforce_published_branch_requirements();
