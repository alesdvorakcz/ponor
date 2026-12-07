-- Every row of every table in `public` (and the fake auth.users) as one hash per table, so run.sh can
-- show that a second paste of a block changed no row and no stamp. Read with psql (\gexec).
select format('select %L as table_name, count(*) as row_count, md5(coalesce(string_agg(x::text, %L order by x::text), %L)) as rows_md5 from %I.%I as x',
              schemaname || '.' || tablename, '|', '', schemaname, tablename)
  from pg_tables where schemaname in ('public', 'auth') order by schemaname, tablename
\gexec
