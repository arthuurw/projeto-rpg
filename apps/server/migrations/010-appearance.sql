-- What the owner chose when creating the character: `{"body", "hair", "skin"}`, each the id of an option of the
-- content. Empty for good for whoever was created without choosing: the looks then come from the id.
ALTER TABLE character ADD COLUMN appearance jsonb;
