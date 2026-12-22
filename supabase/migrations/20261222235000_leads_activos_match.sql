-- Sincronización desde Inmolender (operaciones y respuestas de WhatsApp) para el filtro "Leads activos".
CREATE TABLE public.sync_operaciones (
  id bigserial PRIMARY KEY,
  operacion_id text NOT NULL,
  estado text NOT NULL,
  telefono9 text,
  email text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.sync_whatsapp (
  telefono9 text PRIMARY KEY,
  respondio boolean NOT NULL,
  ultimo_mensaje text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.sync_operaciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sync_whatsapp ENABLE ROW LEVEL SECURITY;
CREATE POLICY "admin lee sync_operaciones" ON public.sync_operaciones FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));
CREATE POLICY "admin lee sync_whatsapp" ON public.sync_whatsapp FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));

-- Embargado activo: operación en curso, o respondió por WhatsApp y no tiene solo operaciones canceladas.
CREATE VIEW public.leads_activos WITH (security_invoker = true) AS
WITH base AS (
  SELECT id, right(regexp_replace(coalesce(telefono,''), '\D', '', 'g'), 9) AS tel, lower(nullif(trim(email),'')) AS mail
  FROM public.leads WHERE stage::text = 'embargados'
), ops AS (
  SELECT b.id,
    bool_or(o.estado IN ('REQUIRED_DOCUMENTATION','WAITING_FOR_PROPOSAL','WAITING_FOR_DECISION','APPRAISAL','WAIT_FEIN','PRESENTED','NOTARY','IN_SIGNATURE','RECORD','STUDY')) AS en_curso,
    bool_and(o.estado = 'CANCELED') AS solo_canceladas
  FROM base b JOIN public.sync_operaciones o
    ON (length(b.tel) = 9 AND o.telefono9 = b.tel) OR o.email = b.mail
  GROUP BY b.id
)
SELECT b.id AS lead_id, CASE WHEN ops.en_curso THEN 'operacion' ELSE 'whatsapp' END AS motivo
FROM base b
LEFT JOIN ops ON ops.id = b.id
LEFT JOIN public.sync_whatsapp w ON length(b.tel) = 9 AND w.telefono9 = b.tel AND w.respondio
WHERE ops.en_curso OR (w.telefono9 IS NOT NULL AND NOT coalesce(ops.solo_canceladas, false));
