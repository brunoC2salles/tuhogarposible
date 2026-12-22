-- Equilibrio regional inversores / embargados (22/12/2026)
create table public.equilibrio_config (
  id smallint primary key default 1 check (id = 1),
  inversores_por_embargado numeric not null default 1 check (inversores_por_embargado > 0),
  fase2_activa boolean not null default false,
  updated_at timestamptz not null default now()
);
insert into public.equilibrio_config (id) values (1);

create table public.equilibrio_sugerencias (
  id uuid primary key default gen_random_uuid(),
  ciudad text not null,
  tipo_falta text not null check (tipo_falta in ('inversores','embargados')),
  cantidad_falta integer not null,
  periodo_dias integer not null,
  presupuesto_dia numeric,
  estado text not null check (estado in ('aprobada','rechazada','aplicada')),
  created_at timestamptz not null default now()
);

create table public.meta_gasto_diario (
  fecha date not null,
  campaign_id text not null,
  campaign_name text not null,
  tipo text not null check (tipo in ('inversores','embargados')),
  gasto numeric not null,
  leads integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (fecha, campaign_id)
);

alter table public.equilibrio_config enable row level security;
alter table public.equilibrio_sugerencias enable row level security;
alter table public.meta_gasto_diario enable row level security;
create policy "admin equilibrio_config" on public.equilibrio_config for all
  using (has_role(auth.uid(), 'admin'::user_role)) with check (has_role(auth.uid(), 'admin'::user_role));
create policy "admin equilibrio_sugerencias" on public.equilibrio_sugerencias for all
  using (has_role(auth.uid(), 'admin'::user_role)) with check (has_role(auth.uid(), 'admin'::user_role));
create policy "admin meta_gasto_diario" on public.meta_gasto_diario for all
  using (has_role(auth.uid(), 'admin'::user_role)) with check (has_role(auth.uid(), 'admin'::user_role));
