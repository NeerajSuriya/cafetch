CREATE INDEX IF NOT EXISTS cafe_branches_published_rating_idx
  ON cafe_branches (rating_value DESC NULLS LAST, id)
  WHERE status = 'published';

CREATE INDEX IF NOT EXISTS cafe_branches_published_price_idx
  ON cafe_branches (price_level ASC NULLS LAST, id)
  WHERE status = 'published';

CREATE INDEX IF NOT EXISTS cafe_branches_published_parking_idx
  ON cafe_branches (parking_available, id)
  WHERE status = 'published';

CREATE INDEX IF NOT EXISTS cafe_photos_approved_branch_position_idx
  ON cafe_photos (cafe_branch_id, is_primary DESC, position ASC, id)
  WHERE approval_status = 'approved' AND is_usable = TRUE;
