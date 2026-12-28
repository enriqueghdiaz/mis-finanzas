-- Mis Finanzas · base de datos inicial
-- Pegar entero en Supabase > SQL Editor > Run. Si algo falla, no se aplica nada.
-- Cada fila pertenece a un usuario y solo ese usuario puede verla o cambiarla.
begin;

create table public.cuentas (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  nombre text not null check (length(nombre) between 1 and 60),
  banco text not null,
  -- cobro que abre el mes de esta cuenta
  calendario text not null default 'nomina' check (calendario in ('nomina', 'edenred')),
  archivada boolean not null default false,
  creado_en timestamptz not null default now(),
  unique (user_id, nombre),
  unique (user_id, id)
);

create table public.categorias (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  nombre text not null check (length(nombre) between 1 and 60),
  grupo text not null check (grupo in ('Ingresos', 'Fijos', 'Día a día', 'Estilo de vida', 'Internos')),
  orden int not null default 0,
  archivada boolean not null default false,
  unique (user_id, nombre),
  unique (user_id, id)
);

create table public.movimientos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  cuenta_id uuid not null,
  categoria_id uuid,
  -- identifica el movimiento en el extracto: importar dos veces no duplica
  clave_origen text not null,
  origen text not null default 'extracto' check (origen in ('extracto', 'banco', 'manual')),
  fecha date not null,
  fecha_compra date,
  concepto text not null,
  quien text not null default '',
  nota text not null default '',
  operacion text not null default 'otro',
  importe numeric(12, 2) not null,
  saldo numeric(12, 2),
  subcategoria text not null default '',
  confianza text not null default 'revisar' check (confianza in ('alta', 'media', 'revisar')),
  pareja_clave text,
  creado_en timestamptz not null default now(),
  -- ningún número de tarjeta completo, aunque falle la limpieza de la app
  check (concepto !~ '\d{15,}'),
  unique (user_id, clave_origen),
  unique (user_id, id),
  foreign key (user_id, cuenta_id) references public.cuentas (user_id, id),
  foreign key (user_id, categoria_id) references public.categorias (user_id, id)
);
create index movimientos_fecha on public.movimientos (user_id, fecha desc);
create index movimientos_cuenta on public.movimientos (user_id, cuenta_id);
create index movimientos_categoria on public.movimientos (user_id, categoria_id);

-- Reparto opcional de un movimiento entre categorías (por ejemplo, el efectivo)
create table public.repartos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  movimiento_id uuid not null,
  categoria_id uuid not null,
  importe numeric(12, 2) not null,
  nota text not null default '',
  foreign key (user_id, movimiento_id) references public.movimientos (user_id, id) on delete cascade,
  foreign key (user_id, categoria_id) references public.categorias (user_id, id)
);
create index repartos_movimiento on public.repartos (user_id, movimiento_id);
create index repartos_categoria on public.repartos (user_id, categoria_id);

-- Reglas aprendidas de tus correcciones
create table public.reglas (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  patron text not null check (length(patron) between 1 and 200),
  operacion text,
  importe_min numeric(12, 2),
  categoria_id uuid not null,
  subcategoria text not null default '',
  orden int not null default 100,
  foreign key (user_id, categoria_id) references public.categorias (user_id, id) on delete cascade
);
create index reglas_categoria on public.reglas (user_id, categoria_id);

create table public.presupuestos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  mes date not null check (extract(day from mes) = 1),
  categoria_id uuid not null,
  importe numeric(12, 2) not null default 0,
  formula text not null default '',
  nota text not null default '',
  desglose jsonb not null default '[]',
  unique (user_id, mes, categoria_id),
  foreign key (user_id, categoria_id) references public.categorias (user_id, id)
);
create index presupuestos_categoria on public.presupuestos (user_id, categoria_id);

create table public.ajustes (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  datos jsonb not null default '{}'
);

-- Acceso: nada para quien no ha iniciado sesión; cada usuario, solo lo suyo
do $$
declare t text;
begin
  foreach t in array array['cuentas', 'categorias', 'movimientos', 'repartos', 'reglas', 'presupuestos', 'ajustes'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, public', t);
    execute format('revoke all on public.%I from authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('create policy "solo lo propio" on public.%I for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
  end loop;
end $$;

-- La app la llama la primera vez que entras. Repetirla no duplica nada.
create function public.crear_datos_iniciales() returns void
language sql security invoker set search_path = '' as $$
  insert into public.cuentas (nombre, banco, calendario) values
    ('Openbank', 'Openbank', 'nomina'), ('MyInvestor', 'MyInvestor', 'nomina'), ('Edenred', 'Edenred', 'edenred')
  on conflict do nothing;
  insert into public.categorias (nombre, grupo, orden) values
    ('Nómina', 'Ingresos', 10), ('Dietas', 'Ingresos', 20), ('Otros ingresos', 'Ingresos', 30),
    ('Casa', 'Fijos', 40), ('Transporte', 'Fijos', 50), ('Seguros', 'Fijos', 60),
    ('Suscripciones y cuotas', 'Fijos', 70), ('Préstamos y deudas', 'Fijos', 80),
    ('Supermercado', 'Día a día', 90), ('Salud', 'Día a día', 100), ('Formación', 'Día a día', 110),
    ('Restaurantes', 'Estilo de vida', 120), ('Ocio', 'Estilo de vida', 130), ('Viajes', 'Estilo de vida', 140),
    ('Compras', 'Estilo de vida', 150), ('Regalos y donaciones', 'Estilo de vida', 160),
    ('Efectivo', 'Estilo de vida', 170), ('Otros', 'Estilo de vida', 180),
    ('Reembolso', 'Internos', 190), ('Interno', 'Internos', 200)
  on conflict do nothing;
$$;
revoke all on function public.crear_datos_iniciales() from public, anon;
grant execute on function public.crear_datos_iniciales() to authenticated;

commit;

-- Comprobación: deben salir 7 filas, todas con rls = true y anonimo = false
select c.relname as tabla, c.relrowsecurity as rls,
       has_table_privilege('anon', c.oid, 'select, insert, update, delete') as anonimo
from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' order by 1;
