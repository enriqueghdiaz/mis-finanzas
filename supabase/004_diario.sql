-- Mis Finanzas · consulta diaria al banco con la app cerrada
-- Antes, actualiza la función «banco». Después, pega esto en Supabase > SQL Editor > Run. Se puede repetir.
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;
begin;
-- Clave que comparten la base de datos y la función. La app no puede leerla.
create table if not exists public.tareas (nombre text primary key, clave text not null);
alter table public.tareas enable row level security;
revoke all on public.tareas from anon, authenticated, public;
grant select on public.tareas to service_role;
insert into public.tareas (nombre, clave) values ('diaria', gen_random_uuid()::text || gen_random_uuid()::text) on conflict do nothing;

-- Lo justo para que la función guarde los movimientos nuevos
grant select on public.cuentas, public.categorias, public.reglas, public.ajustes to service_role;
grant select, insert, update on public.movimientos to service_role;

create schema if not exists privado;
revoke all on schema privado from public;
create or replace function privado.consulta_diaria() returns bigint language sql set search_path = '' as $$
  select net.http_post(
    url := 'https://ehvjrjaxwutqiqmgfxfy.supabase.co/functions/v1/banco',
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-tarea', (select clave from public.tareas where nombre = 'diaria')),
    timeout_milliseconds := 60000)
$$;
revoke all on function privado.consulta_diaria() from public;
-- 05:17 UTC: las 6:17 en invierno y las 7:17 en verano
select cron.schedule('banco-diario', '17 5 * * *', 'select privado.consulta_diaria()');
commit;

-- Prueba: la lanza ahora mismo. El resultado se mira medio minuto después con:
--   select status_code, content, error_msg from net._http_response order by created desc limit 1;
select privado.consulta_diaria() as prueba_lanzada;
