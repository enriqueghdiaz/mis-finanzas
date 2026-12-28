-- Mis Finanzas · huchas
-- Pegar en Supabase > SQL Editor > Run. Se puede repetir sin problema.
begin;
create table if not exists public.huchas (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  nombre text not null check (length(nombre) between 1 and 60),
  icono text not null default '🐷' check (length(icono) <= 16),
  -- meta: con objetivo; recibos: pagos que no llegan todos los meses, fuera del objetivo de ahorro
  tipo text not null default 'meta' check (tipo in ('meta', 'recibos')),
  objetivo numeric(12, 2) not null default 0 check (objetivo >= 0),
  fecha date,
  aporte numeric(12, 2) not null default 0 check (aporte >= 0),
  -- se lleva lo que queda del ahorro después de las demás
  resto boolean not null default false,
  desglose jsonb not null default '[]',
  estado text not null default 'activa' check (estado in ('activa', 'pausada', 'archivada')),
  orden int not null default 100,
  unique (user_id, nombre),
  unique (user_id, id)
);
create table if not exists public.hucha_movs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  hucha_id uuid not null,
  fecha date not null default current_date,
  -- mes del presupuesto al que pertenece
  mes date not null check (extract(day from mes) = 1),
  tipo text not null check (tipo in ('inicial', 'aporte', 'extra', 'retirada')),
  importe numeric(12, 2) not null check (importe <> 0),
  -- en una retirada para un recibo, la categoría que cubre
  categoria_id uuid,
  nota text not null default '',
  creado_en timestamptz not null default now(),
  foreign key (user_id, hucha_id) references public.huchas (user_id, id) on delete cascade,
  foreign key (user_id, categoria_id) references public.categorias (user_id, id)
);
-- el aporte de un mes solo se apunta una vez por hucha
create unique index if not exists hucha_movs_aporte on public.hucha_movs (user_id, hucha_id, mes) where tipo = 'aporte';
create index if not exists hucha_movs_categoria on public.hucha_movs (user_id, categoria_id);

do $$
declare t text;
begin
  foreach t in array array['huchas', 'hucha_movs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated, public', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t and policyname = 'solo lo propio') then
      execute format('create policy "solo lo propio" on public.%I for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
    end if;
  end loop;
end $$;
commit;

-- Comprobación: deben salir 2 filas, con rls = true y anonimo = false
select c.relname as tabla, c.relrowsecurity as rls, has_table_privilege('anon', c.oid, 'select, insert, update, delete') as anonimo
from pg_class c where c.oid in ('public.huchas'::regclass, 'public.hucha_movs'::regclass) order by 1;
