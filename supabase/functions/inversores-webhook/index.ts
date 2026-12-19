// inversores-webhook (19/12/2026)
// Recibe de Make los leads del formulario Meta "inversores deciembre" (2221976338671813),
// los guarda en el CRM principal (tabla leads) en la etapa "inversores". Solo CRM: sin Inmolender, sin WhatsApp.
// Body (form-urlencoded o JSON): secret, meta_lead_id, nombre, email, telefono, ahorros, zona,
//   y opcionales campaign_name, form_id, created_time.
// Duplicado por persona (regla de 90 dias): mismo telefono (ultimos 9 digitos) o mismo correo ya entro como
//   inversor en los ultimos 90 dias, o mismo meta_lead_id -> se descarta (no se crea ningun lead).
// ?dry=1: devuelve el resultado sin guardar.

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const H = { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json" };

// Responsable de los leads de embargados e inversores en el CRM principal (Albert Puig)
const AGENTE_ASIGNADO = "de6eade7-9a34-4397-986d-6001d44c5760";
const DIAS_DUPLICADO = 90;

async function rest(path: string, init: RequestInit = {}) {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, { ...init, headers: { ...H, ...(init.headers || {}) } });
  const txt = await r.text();
  if (!r.ok) throw new Error(`${r.status} ${path}: ${txt.slice(0, 300)}`);
  return txt ? JSON.parse(txt) : null;
}

const clean = (v: unknown) => String(v ?? "").replace(/[\r\n\t]+/g, " ").trim();

export function ultimos9(x: unknown): string | null {
  const d = clean(x).replace(/[^0-9]/g, "");
  return d.length >= 9 ? d.slice(-9) : null;
}

async function duplicado(telefono: unknown, email: unknown, metaId: string | null) {
  const tel = ultimos9(telefono);
  const mail = clean(email).toLowerCase();
  const filtros: string[] = [];
  if (tel) filtros.push(`telefono.ilike."*${tel}"`);
  if (mail && mail.includes("@")) filtros.push(`email.ilike."${mail.replace(/"/g, "")}"`);
  if (metaId) filtros.push(`notas.ilike."*Meta lead id: ${metaId.replace(/["*]/g, "")}*"`);
  if (!filtros.length) return null;
  const desde = new Date(Date.now() - DIAS_DUPLICADO * 864e5).toISOString();
  const ex = await rest(
    `leads?select=id,stage&stage=eq.inversores&created_at=gte.${encodeURIComponent(desde)}` +
      `&or=${encodeURIComponent(`(${filtros.join(",")})`)}&order=created_at.asc&limit=1`,
  );
  return ex.length ? ex[0] : null;
}

Deno.serve(async (req) => {
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);

  try {
    const dry = new URL(req.url).searchParams.get("dry") === "1";
    let b: Record<string, unknown>;
    try {
      const ct = req.headers.get("content-type") || "";
      b = ct.includes("application/json")
        ? await req.json()
        : Object.fromEntries(new URLSearchParams(await req.text()));
    } catch { return json({ error: "Body inválido" }, 400); }

    const rows: { key: string; value: string }[] = await rest(
      "admin_settings?select=key,value&key=in.(embargados_webhook_secret)",
    );
    const cfg = Object.fromEntries(rows.map((r) => [r.key, (r.value || "").trim()]));
    if (!cfg.embargados_webhook_secret || clean(b.secret) !== cfg.embargados_webhook_secret) {
      return json({ error: "No autorizado" }, 401);
    }

    const nombre = clean(b.nombre) || "Sin nombre";
    const metaId = clean(b.meta_lead_id) || null;
    const zona = clean(b.zona);
    const ahorros = clean(b.ahorros);

    const lineas = ["Lead Inversor"];
    if (ahorros) lineas.push(`Ahorros: ${ahorros}`);
    if (zona) lineas.push(`Zona donde quiere invertir: ${zona}`);
    if (clean(b.campaign_name)) lineas.push(`Campaña: ${clean(b.campaign_name)}`);
    if (metaId) lineas.push(`Meta lead id: ${metaId}`);
    const notas = lineas.join("\n");

    if (dry) return json({ ok: true, dry: true, nombre, zona, ahorros, notas });

    // Si la comprobacion falla, el lead sigue su curso (no se pierde).
    let errorDuplicado: string | null = null;
    try {
      const dup = await duplicado(b.telefono, b.email, metaId);
      if (dup) return json({ ok: true, duplicado: true, motivo: "mismo teléfono, correo o lead de Meta", id: dup.id });
    } catch (e) {
      errorDuplicado = String((e as Error).message || e).slice(0, 200);
    }

    const [lead] = await rest("leads", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        nombre_completo: nombre,
        telefono: clean(b.telefono),
        email: clean(b.email),
        stage: "inversores",
        source: "meta_ads",
        agente_asignado_id: AGENTE_ASIGNADO,
        embargado: false,
        zona_interes: zona || null,
        ciudad_interes: zona || null,
        notas,
      }),
    });

    return json({ ok: true, id: lead.id, stage: lead.stage, error_duplicado: errorDuplicado });
  } catch (e) {
    return json({ error: String((e as Error).message || e) }, 500);
  }
});
