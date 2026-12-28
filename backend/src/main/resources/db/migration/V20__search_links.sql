-- own search sites of a user (#88), JSON array of {name, url}
alter table user_preferences add column search_links text;
