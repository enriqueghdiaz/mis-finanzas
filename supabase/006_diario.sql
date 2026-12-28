-- Mis Finanzas · devoluciones unidas a su gasto y gastos apuntados a mano
-- Pegar en Supabase > SQL Editor > Run. Se puede repetir sin problema.
begin;
alter table public.movimientos add column if not exists reembolso_de uuid;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'movimientos_reembolso' and conrelid = 'public.movimientos'::regclass) then
    alter table public.movimientos add constraint movimientos_reembolso foreign key (user_id, reembolso_de)
      references public.movimientos (user_id, id) on delete set null (reembolso_de);
    alter table public.movimientos add constraint movimientos_reembolso_otro check (reembolso_de is distinct from id);
  end if;
end $$;
create index if not exists movimientos_reembolso_de on public.movimientos (user_id, reembolso_de);
commit;

-- Comprobación: debe salir 1
select count(*) as columna_nueva from information_schema.columns where table_schema = 'public' and table_name = 'movimientos' and column_name = 'reembolso_de';
