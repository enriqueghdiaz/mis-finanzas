-- Mis Finanzas · conexión automática con el banco
-- Pegar en Supabase > SQL Editor > Run. Se puede repetir sin problema.
begin;
create table if not exists public.conexiones (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  banco text not null,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'activa')),
  state text not null unique,
  session_id text,
  cuentas jsonb not null default '[]',
  cuenta_uid text,
  cabeceras jsonb not null default '[]',
  valida_hasta timestamptz,
  ultima_sync timestamptz,
  creado_en timestamptz not null default now()
);
create index if not exists conexiones_usuario on public.conexiones (user_id, banco);
alter table public.conexiones enable row level security;
-- Solo escribe el servidor. La app puede ver el estado, no los identificadores de la sesión del banco.
revoke all on public.conexiones from anon, authenticated, public;
grant select (id, user_id, banco, estado, valida_hasta, ultima_sync) on public.conexiones to authenticated;
grant select, insert, update, delete on public.conexiones to service_role;
drop policy if exists "ver lo propio" on public.conexiones;
create policy "ver lo propio" on public.conexiones for select to authenticated using ((select auth.uid()) = user_id);

-- Referencia que da el banco a cada movimiento, para no duplicarlo
alter table public.movimientos add column if not exists ref_banco text;
create unique index if not exists movimientos_ref on public.movimientos (user_id, cuenta_id, ref_banco);
commit;

-- Comprobación: debe salir true, false
select c.relrowsecurity as rls, has_table_privilege('authenticated', c.oid, 'insert, update, delete') as la_app_escribe
from pg_class c where c.oid = 'public.conexiones'::regclass;
