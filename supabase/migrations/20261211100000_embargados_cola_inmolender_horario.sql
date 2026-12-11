-- 11/12/2026: los embargados aptos solo se envían a la planilla de Inmolender (Make) de lunes a sábado, de 8:00 a 21:00 (Madrid).
-- Fuera de ese horario (o si ya hay cola) quedan en cola y salen de uno en uno cada 5 minutos dentro del horario.
alter table public.embargados_leads
  add column if not exists inmolender_payload jsonb,
  add column if not exists inmolender_pendiente boolean not null default false,
  add column if not exists inmolender_encolado_at timestamptz,
  add column if not exists inmolender_enviado_at timestamptz,
  add column if not exists inmolender_request_id bigint;

create index if not exists embargados_leads_inmolender_pendiente_idx
  on public.embargados_leads (inmolender_encolado_at) where inmolender_pendiente;

create or replace function public.thp_en_horario_inmolender(ts timestamptz default now())
returns boolean language sql stable as $$
  select extract(isodow from (ts at time zone 'Europe/Madrid')) between 1 and 6
     and extract(hour from (ts at time zone 'Europe/Madrid')) between 8 and 20;
$$;

create or replace function public.enviar_cola_embargados_inmolender()
returns void language plpgsql security definer set search_path = public as $$
declare
  v_url text;
  v_id uuid;
  v_payload jsonb;
  v_req bigint;
begin
  if not public.thp_en_horario_inmolender(now()) then return; end if;
  select trim(value) into v_url from public.admin_settings where key = 'embargados_inmolender_url';
  if v_url is null or v_url = '' then return; end if;
  select id, inmolender_payload into v_id, v_payload
    from public.embargados_leads
   where inmolender_pendiente
   order by inmolender_encolado_at nulls last, created_at
   limit 1
   for update skip locked;
  if v_id is null then return; end if;
  select net.http_post(
    url := v_url,
    body := v_payload,
    headers := '{"Content-Type":"application/json"}'::jsonb,
    timeout_milliseconds := 20000
  ) into v_req;
  update public.embargados_leads
     set inmolender_pendiente = false,
         inmolender_enviado_at = now(),
         inmolender_request_id = v_req
   where id = v_id;
end;
$$;

revoke all on function public.enviar_cola_embargados_inmolender() from public, anon, authenticated;

select cron.schedule('embargados-cola-inmolender-5min', '*/5 * * * *', $$select public.enviar_cola_embargados_inmolender();$$);
