-- What search compares: lower case, accents folded, apostrophes dropped, other
-- punctuation turned to single spaces, and a space at each end, so that
-- `LIKE '% harry%'` means "a word starting with harry".
--
-- Built from immutable functions only, because the indexes below need it; the
-- `unaccent` extension is not immutable. The explicit collation matters: this
-- database is in the C locale, whose lower() leaves "É" as it is. Search calls the same function on the
-- typed text, so the two sides cannot drift.
CREATE FUNCTION search_key(value text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
RETURN ' ' || btrim(regexp_replace(
  translate(
    replace(replace(replace(lower(value COLLATE "pg_c_utf8"), 'ß', 'ss'), 'æ', 'ae'), 'œ', 'oe'),
    'áàâäãåāăąéèêëēěęíìîïīıóòôöõøōőúùûüūůűçćčñńňšśžźżłďťřğşýÿ-–—‐:;.,!?¡¿/\&()[]"“”«»·…_+*#%''’‘`',
    'aaaaaaaaaeeeeeeeiiiiiioooooooouuuuuuucccnnnsszzzldtrgsyy                               '
  ), ' +', ' ', 'g')) || ' ';

-- The role's 15 s statement timeout cancelled the first index on production,
-- in a parallel build that takes 3 s without workers.
SET statement_timeout = 0;
SET max_parallel_maintenance_workers = 0;

CREATE INDEX "Movie_title_search" ON "Movie" USING GIN (search_key("title") gin_trgm_ops);
CREATE INDEX "Movie_originalTitle_search" ON "Movie" USING GIN (search_key("originalTitle") gin_trgm_ops);
CREATE INDEX "Person_name_search" ON "Person" USING GIN (search_key("name") gin_trgm_ops);

RESET max_parallel_maintenance_workers;
RESET statement_timeout;
