ALTER TABLE views ADD COLUMN real_views INTEGER NOT NULL DEFAULT 0;
UPDATE views SET real_views = views;

ALTER TABLE tag_views ADD COLUMN real_views INTEGER NOT NULL DEFAULT 0;
UPDATE tag_views SET real_views = views;
