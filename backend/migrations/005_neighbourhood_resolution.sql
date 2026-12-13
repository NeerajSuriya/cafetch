ALTER TABLE cafe_branches
  ADD COLUMN source_locality TEXT NULL
    CHECK (source_locality IS NULL OR btrim(source_locality) <> ''),
  ADD COLUMN neighbourhood_candidate TEXT NULL
    CHECK (neighbourhood_candidate IS NULL OR btrim(neighbourhood_candidate) <> ''),
  ADD COLUMN canonical_neighbourhood TEXT NULL
    CHECK (canonical_neighbourhood IS NULL OR btrim(canonical_neighbourhood) <> ''),
  ADD COLUMN locality_confidence TEXT NULL
    CHECK (locality_confidence IN ('high', 'medium', 'low')),
  ADD COLUMN locality_verification_status TEXT NOT NULL DEFAULT 'unverified'
    CHECK (locality_verification_status IN (
      'unverified',
      'proposed',
      'source_agreement',
      'ambiguous',
      'manually_verified',
      'disputed'
    )),
  ADD COLUMN locality_evidence JSONB NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(locality_evidence) = 'array'),
  ADD COLUMN locality_resolver_version TEXT NULL
    CHECK (locality_resolver_version IS NULL OR btrim(locality_resolver_version) <> ''),
  ADD COLUMN locality_boundary_dataset_version TEXT NULL
    CHECK (
      locality_boundary_dataset_version IS NULL
      OR btrim(locality_boundary_dataset_version) <> ''
    ),
  ADD COLUMN locality_verified_at TIMESTAMPTZ NULL,
  ADD COLUMN locality_verification_method TEXT NULL
    CHECK (locality_verification_method IS NULL OR btrim(locality_verification_method) <> '');

UPDATE cafe_branches
SET source_locality = area
WHERE source_locality IS NULL;

CREATE INDEX cafe_branches_published_canonical_neighbourhood_idx
  ON cafe_branches (city, canonical_neighbourhood, id)
  WHERE status = 'published' AND canonical_neighbourhood IS NOT NULL;
