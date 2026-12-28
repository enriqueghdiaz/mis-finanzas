-- Prueba local: simula lo que Supabase ya trae y ataca las tablas como otro usuario y sin sesión
\set ON_ERROR_STOP on
create role anon nologin; create role authenticated nologin;
create schema auth; create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
grant usage on schema auth, public to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
\i supabase/001_base.sql
insert into auth.users values ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000b');
create function pg_temp.falla(q text, esperado text) returns text language plpgsql as $$
begin execute q; raise exception 'DEBIA FALLAR: %', q;
exception when others then if sqlstate <> esperado then raise; end if; return 'ok'; end $$;
grant execute on function pg_temp.falla(text, text) to anon, authenticated;
set role authenticated; set request.uid = '00000000-0000-0000-0000-00000000000a';
select crear_datos_iniciales(); select crear_datos_iniciales();
insert into movimientos (cuenta_id, clave_origen, fecha, concepto, importe) select id, 'k1', '2026-12-01', 'x', -5 from cuentas where nombre = 'Openbank';
do $$ begin assert (select count(*) from categorias) = 20; assert (select count(*) from cuentas) = 3; assert (select count(*) from movimientos) = 1; end $$;
select pg_temp.falla($$insert into movimientos (cuenta_id, clave_origen, fecha, concepto, importe) select id, 'k1', '2026-12-01', 'x', -5 from cuentas limit 1$$, '23505');
select pg_temp.falla($$insert into movimientos (cuenta_id, clave_origen, fecha, concepto, importe) select id, 'k2', '2026-12-01', 'TARJETA 4111111111111111', -5 from cuentas limit 1$$, '23514');
select set_config('t.cuenta', (select id::text from cuentas limit 1), false);
set request.uid = '00000000-0000-0000-0000-00000000000b';
do $$ declare n int; begin
  assert (select count(*) from movimientos) = 0; assert (select count(*) from cuentas) = 0;
  update movimientos set importe = 0; get diagnostics n = row_count; assert n = 0;
  delete from movimientos; get diagnostics n = row_count; assert n = 0; end $$;
select pg_temp.falla($$insert into cuentas (user_id, nombre, banco) values ('00000000-0000-0000-0000-00000000000a', 'z', 'z')$$, '42501');
select pg_temp.falla(format($$insert into movimientos (cuenta_id, clave_origen, fecha, concepto, importe) values (%L, 'k', '2026-12-01', 'x', 1)$$, current_setting('t.cuenta')), '23503');
set role anon; set request.uid = '';
select pg_temp.falla('select * from ' || t, '42501') from unnest(array['cuentas','categorias','movimientos','repartos','reglas','presupuestos','ajustes']) t;
select pg_temp.falla('select crear_datos_iniciales()', '42501');
reset role; delete from auth.users where id = '00000000-0000-0000-0000-00000000000a';
do $$ begin assert (select count(*) from movimientos) = 0; assert (select count(*) from categorias) = 0; end $$;
\echo TODO_OK
