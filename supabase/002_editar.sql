-- Mis Finanzas · concepto propio y marca de corregido a mano
-- Pegar en Supabase > SQL Editor > Run. Se puede repetir sin problema.
alter table public.movimientos
  add column if not exists concepto_propio text not null default '' check (length(concepto_propio) <= 200),
  add column if not exists corregido boolean not null default false;
-- Comprobación: debe salir una fila con 2
select count(*) as columnas_nuevas from information_schema.columns
where table_schema = 'public' and table_name = 'movimientos' and column_name in ('concepto_propio', 'corregido');
