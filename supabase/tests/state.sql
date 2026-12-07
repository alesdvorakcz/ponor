-- The schema of `public` as text, to compare two databases (run.sh: fresh against upgrade, and a
-- database before and after a second paste). Started as #91's throwaway check; #54 added the
-- policies' expressions, column privileges, raw ACLs, function bodies, views, constraints and
-- trigger targets, since #54 changes policies and replaces functions in place. Columns are sorted
-- by name, so a column an `alter table` appended compares equal to one `create table` placed.
select table_name, column_name, data_type, is_nullable, column_default
  from information_schema.columns where table_schema = 'public' order by table_name, column_name;
select tablename, policyname, permissive, cmd, roles, qual, with_check
  from pg_policies where schemaname = 'public' order by 1, 2;
select c.relname, c.relkind, c.relrowsecurity, c.relforcerowsecurity, c.relacl::text, c.reloptions
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relkind in ('r', 'v') order by 1;
select grantee, table_name, privilege_type from information_schema.role_table_grants
 where table_schema = 'public' and grantee in ('anon', 'authenticated') order by 1, 2, 3;
select grantee, table_name, column_name, privilege_type from information_schema.column_privileges
 where table_schema = 'public' and grantee in ('anon', 'authenticated') order by 1, 2, 3, 4;
select c.relname, a.attname, a.attacl::text
  from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and a.attacl is not null order by 1, 2;
select p.proname, pg_get_function_identity_arguments(p.oid), pg_get_function_result(p.oid), p.prosecdef,
       p.provolatile, p.proconfig, p.proacl::text, md5(p.prosrc),
       has_function_privilege('anon', p.oid, 'execute') as anon_exec,
       has_function_privilege('authenticated', p.oid, 'execute') as auth_exec
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' order by 1, 2;
select viewname, md5(definition) from pg_views where schemaname = 'public' order by 1;
select c.conrelid::regclass::text, c.conname, pg_get_constraintdef(c.oid)
  from pg_constraint c join pg_namespace n on n.oid = c.connamespace
 where n.nspname = 'public' order by 1, 2;
select indexname, indexdef from pg_indexes where schemaname = 'public' order by 1;
select tgname, tgrelid::regclass::text, tgfoid::regproc::text, tgenabled, tgtype
  from pg_trigger where not tgisinternal order by 1, 2;
