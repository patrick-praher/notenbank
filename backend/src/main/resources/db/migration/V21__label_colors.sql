-- colours a user chose for genres and tags, JSON array of {kind, name, color}
alter table user_preferences add column label_colors text;
