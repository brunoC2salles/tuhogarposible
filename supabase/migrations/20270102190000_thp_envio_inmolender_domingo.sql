-- 02/01/2027 (decision de Bruno): enviar a Inmolender también los domingos, 8:00-20:59 Madrid.
-- La función embargados-webhook sigue encolando los leads del domingo (su regla interna no cambia);
-- el cron embargados-cola-inmolender-5min usa esta función y los envía en la siguiente vuelta.
create or replace function public.thp_en_horario_inmolender(ts timestamp with time zone default now())
 returns boolean
 language sql
 stable
as $function$
  select extract(hour from (ts at time zone 'Europe/Madrid')) between 8 and 20;
$function$;
