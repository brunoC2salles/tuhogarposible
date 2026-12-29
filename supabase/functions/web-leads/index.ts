// web-leads (20/12/2026, v4; 29/12/2026, v5)
// v5: "ingresos" viaja en su propio campo; se elimina la pregunta sobre vender la vivienda.
// Recibe los formularios de la web tuhogarposible.com y los reenvia a los webhooks que ya existen:
//   tipo = "inversor"   -> inversores-webhook  (CRM, etapa "inversores")
//   tipo = "embargado" -> embargados-webhook  (cualificacion + CRM + Inmolender si es apto)
// El secreto se lee de admin_settings en el servidor; nunca llega al navegador.
// v4: el honeypot (hp_ref) ya NO descarta leads: el navegador lo rellenaba en envios reales.
//     Solo se registra en el log el valor recibido para diagnosticar. Proteccion = telefono valido + regla de duplicados de los webhooks.

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const H = { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json" };

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type, authorization, apikey, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const clean = (v: unknown, max = 300) => String(v ?? "").replace(/[\r\n\t]+/g, " ").trim().slice(0, max);

const CAMPOS_INVERSOR = ["nombre", "email", "telefono", "zona", "ahorros"];
const CAMPOS_EMBARGADO = [
  "nombre", "email", "telefono", "importe_inicial", "pagado", "pendiente", "meses_retraso",
  "valor_mercado", "puede_pagar", "situacion", "zona", "edad", "ingresos",
];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);

  try {
    const b = await req.json().catch(() => null) as Record<string, unknown> | null;
    if (!b) return json({ error: "Body inválido" }, 400);
    if (clean(b.hp_ref) || clean(b.website)) {
      console.log(`web-leads: honeypot recibido (no se descarta) hp_ref="${clean(b.hp_ref, 40)}" website="${clean(b.website, 40)}"`);
    }

    const tipo = clean(b.tipo);
    if (tipo !== "inversor" && tipo !== "embargado") return json({ error: "Tipo inválido" }, 400);
    if (!clean(b.nombre) || clean(b.telefono).replace(/\D/g, "").length < 9) {
      return json({ error: "Nombre y teléfono son obligatorios" }, 400);
    }

    const r = await fetch(`${SB_URL}/rest/v1/admin_settings?select=value&key=eq.embargados_webhook_secret`, { headers: H });
    const rows = await r.json();
    const secret = String(rows?.[0]?.value ?? "").trim();
    if (!secret) return json({ error: "Configuración incompleta" }, 500);

    const campos = tipo === "inversor" ? CAMPOS_INVERSOR : CAMPOS_EMBARGADO;
    const payload: Record<string, string> = {
      secret,
      meta_lead_id: `web_${crypto.randomUUID()}`,
      campaign_name: "Web tuhogarposible.com",
    };
    for (const c of campos) payload[c] = clean(b[c]);

    const destino = tipo === "inversor" ? "inversores-webhook" : "embargados-webhook";
    const res = await fetch(`${SB_URL}/functions/v1/${destino}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${SB_KEY}`, apikey: SB_KEY },
      body: JSON.stringify(payload),
    });
    const txt = await res.text();
    console.log(`web-leads: ${destino} -> ${res.status} ${txt.slice(0, 200)}`);
    if (!res.ok) return json({ error: "No se pudo registrar" }, 502);
    return json({ ok: true });
  } catch (e) {
    console.log(`web-leads: error ${String((e as Error).message || e)}`);
    return json({ error: "Error interno" }, 500);
  }
});
