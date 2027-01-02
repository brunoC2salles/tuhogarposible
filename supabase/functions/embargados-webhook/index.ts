// embargados-webhook (20/10/2026, actualizado 03/11/2026, 06/11/2026, 19/12/2026, 21/12/2026, 29/12/2026 y 02/01/2027)
// Recibe de Make los leads del formulario Meta de Embargados y de la web, los cualifica,
// los guarda en el CRM y envia los aptos a la planilla de Inmolender.
// 02/01/2027 (decision de Bruno): apto solo con 4 o mas meses de retraso. Nuevo formulario Meta:
//   nombre, correo, telefono y meses de retraso. Es la UNICA condicion (sin 40 % ni excepcion de ejecucion).
//   Apto -> CRM principal, etapa "embargados" + planilla de Inmolender.
//   No apto (0-3 meses o meses ilegibles) -> CRM principal, etapa "descualificados". NUNCA va a Inmolender.
//   Los datos que no llegan van a la planilla como 0 (texto) o 1 (valor de vivienda, capital pendiente y plazo).
//   La caja neta (admin_settings.embargados_umbral_caja) solo genera alerta si llegan los importes.
// 03/11/2026: los aptos tambien van a la planilla "embargados a inmolender"
//   (Make: "Embargados cualificados a planilla Inmolender", admin_settings.embargados_inmolender_url).
// 06/11/2026: Spoki desactivado (SPOKI_ACTIVO = false): el WhatsApp de bienvenida lo manda Inmolender.
//   Sin correo, a la planilla va CORREO_GENERICO (Inmolender no procesa filas sin correo).
// 09/11/2026: los leads se crean en el CRM principal (tabla leads) con embargado = true (etiqueta "Embargado"),
//   asignados a Albert, con las respuestas del formulario en notas. Se crean aunque el telefono/correo ya exista.
//   embargados_leads se mantiene como registro (duplicados por meta_lead_id).
// 12/11/2026: con edad, plazo = 75 - edad (en años); edad ilegible o fuera de 18-74 -> 20 y nota "Revisar edad".
// Body (form-urlencoded o JSON): secret, meta_lead_id, nombre, email, telefono, meses_retraso,
//   y opcionales importe_inicial, pagado, pendiente, valor_mercado, puede_pagar, situacion, zona, edad, ingresos,
//   campaign_name, form_id, created_time.
// ?dry=1: calcula y devuelve el resultado sin guardar ni enviar.
// 22/11/2026: duplicado por persona: si el mismo telefono (ultimos 9 digitos) o el mismo correo ya entro en
//   embargados_leads en los ultimos 90 dias, se descarta: no se crea ni se envia a Inmolender.

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const H = { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json" };

// 06/11/2026
const SPOKI_ACTIVO = false;
const CORREO_GENERICO = "sincorreo@tuhogarposible.com";
// 09/11/2026: responsable de los embargados en el CRM principal (Albert Puig)
const AGENTE_EMBARGADOS = "de6eade7-9a34-4397-986d-6001d44c5760";
// 12/11/2026: plazo = EDAD_LIMITE - edad; sin edad valida -> PLAZO_DEFECTO (regla del 10/11/2026)
const EDAD_LIMITE = 75;
const PLAZO_DEFECTO = 20;
// 02/01/2027: meses minimos de retraso para ser apto
const MESES_MINIMOS = 4;

// Respuestas del formulario como texto para las notas del lead en el CRM principal
export function notasEmbargado(respuestas: Record<string, unknown>): string {
  const lineas = Object.entries(respuestas)
    .filter(([k, v]) => !k.startsWith("_") && clean(v))
    .map(([k, v]) => `${k}: ${clean(v)}`);
  return ["Lead Embargados", ...lineas].join("\n");
}

async function rest(path: string, init: RequestInit = {}) {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, { ...init, headers: { ...H, ...(init.headers || {}) } });
  const txt = await r.text();
  if (!r.ok) throw new Error(`${r.status} ${path}: ${txt.slice(0, 300)}`);
  return txt ? JSON.parse(txt) : null;
}

const clean = (v: unknown) => String(v ?? "").replace(/[\r\n\t]+/g, " ").trim();

// Importe en texto libre (ES): "150.000 €", "150000", "150k", "150 mil", "1,2 millones", "95.000,50"
export function parseImporte(raw: unknown): number | null {
  let s = clean(raw).toLowerCase();
  if (!s) return null;
  // 27/11/2026: apostrofo como separador de miles ("130'000", "87’000")
  s = s.replace(/(\d)['’´`](?=\d{3}(?!\d))/g, "$1");
  s = s.replace(/euros?|eur|€/g, " ").replace(/aprox(\.|imadamente)?|unos|unas|sobre|alrededor de|cerca de|mas o menos|más o menos/g, " ");
  let mult = 1;
  if (/mill(o|ó)n(es)?|\d\s*m\b/.test(s)) { mult = 1_000_000; s = s.replace(/mill(o|ó)n(es)?|m\b/g, " "); }
  // 16/11/2026: tambien "200mil" (sin espacio)
  else if (/\d\s*mil\b|\bmil\b|\d\s*k\b/.test(s)) { mult = 1_000; s = s.replace(/mil\b|k\b/g, " "); }
  const nums = s.match(/\d[\d.,\s]*\d|\d/g);
  if (!nums || nums.length !== 1) return null; // vacio o varios numeros (rango): no se adivina
  let n = nums[0].replace(/\s+/g, "");
  const hasDot = n.includes("."), hasComma = n.includes(",");
  if (hasDot && hasComma) {
    const dec = n.lastIndexOf(".") > n.lastIndexOf(",") ? "." : ",";
    const thou = dec === "." ? "," : ".";
    n = n.split(thou).join("").replace(dec, ".");
  } else if (hasDot || hasComma) {
    const sep = hasDot ? "." : ",";
    const parts = n.split(sep);
    const miles = parts.length > 1 && parts.slice(1).every((p) => p.length === 3);
    n = miles ? parts.join("") : parts.length === 2 ? `${parts[0]}.${parts[1]}` : "";
  }
  const v = Number(n) * mult;
  return Number.isFinite(v) && n !== "" ? Math.round(v * 100) / 100 : null;
}

// 16/11/2026: valor de mercado escrito en miles ("250" = 250.000 €): por debajo de 1.000 se multiplica por 1.000
export function valorEnMiles(n: number | null): number | null {
  return n !== null && n > 0 && n < 1000 ? n * 1000 : n;
}

// 16/11/2026: valor de mercado. El formulario ofrece rangos ("100.000-200.000", "50.000€ - 100.000€",
// "entre 150.000 y 200.000", "120.000 o 125.000"): se usa el punto medio (decision de Bruno). Cada extremo en miles si es < 1.000.
// 27/11/2026: tambien dos valores separados por "/" ("225000/ 250000") -> punto medio (decision de Bruno).
//   "Más de 500.000" sigue valiendo 500.000 (decision de Bruno).
export function parseValorMercado(raw: unknown): number | null {
  const simple = parseImporte(raw);
  if (simple !== null) return valorEnMiles(simple);
  const s = clean(raw).toLowerCase().replace(/entre|de/g, " ");
  const m = s.match(/^\D*?(\d[\d.,']*(?:\s*(?:mil|k|€|euros?))?)\s*(?:-|–|—|\/|\ba\b|\by\b|\bo\b|hasta)\s*(\d[\d.,']*(?:\s*(?:mil|k|€|euros?))?)\D*$/);
  if (!m) return null;
  const a = valorEnMiles(parseImporte(m[1])), b = valorEnMiles(parseImporte(m[2]));
  if (a === null || b === null || a <= 0 || b <= 0) return null;
  return Math.round(((a + b) / 2) * 100) / 100;
}

// 12/11/2026: edad en texto libre ("45", "45 años", "tengo 45"). Un solo numero entero; si no, null.
export function parseEdad(raw: unknown): number | null {
  const nums = clean(raw).match(/\d+/g);
  if (!nums || nums.length !== 1) return null;
  const e = Number(nums[0]);
  return Number.isInteger(e) ? e : null;
}

// 12/11/2026: plazo en años = 75 - edad, solo con edad entre 18 y 74; si no, plazo por defecto
export function plazoPorEdad(edad: number | null): { plazo: number; valido: boolean } {
  if (edad === null || edad < 18 || edad >= EDAD_LIMITE) return { plazo: PLAZO_DEFECTO, valido: false };
  return { plazo: EDAD_LIMITE - edad, valido: true };
}

// Telefono en formato +34 (misma regla que Make, 16/10/2026)
function telefonoSpoki(x: string): string | null {
  let d = clean(x).replace(/[\s+\-.()]/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (!/^\d+$/.test(d) || d.length < 9) return null;
  if (d.length === 9) d = "34" + d;
  return "+" + d;
}

// Telefono para la planilla de Inmolender: solo digitos con prefijo 34 (igual que "cualificados a inmolender")
function telefonoInmolender(x: string): string {
  let d = clean(x).replace(/[^0-9]/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.length === 9) d = "34" + d;
  return d;
}

// "estoy_en_proceso_de_ejecución_hipotecaria_" (opcion del formulario de la web), sin depender de acentos ni separadores
const norm = (v: unknown) =>
  clean(v).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
export const enEjecucionHipotecaria = (situacion: unknown) =>
  norm(situacion).includes("en proceso de ejecucion hipotecaria");

// 19/12/2026: meses de retraso en texto libre. "3", "3 meses", "2 años" (= 24), "un año" (= 12), "ninguno" (= 0).
// Lo que no se puede leer con seguridad ("muchos", "años", varios numeros, un año tipo "2023") -> null (se descualifica con motivo "Revisar").
const PALABRAS_NUM: Record<string, number> = {
  un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12,
};
export function parseMeses(raw: unknown): number | null {
  const s = norm(raw);
  if (!s) return null;
  if (/^(ninguno|ninguna|no|nada|cero|0)$/.test(s)) return 0;
  const nums = s.match(/\d+/g);
  let n: number | null = null;
  if (nums) {
    if (nums.length === 1) n = Number(nums[0]);
  } else {
    const palabras = s.split(" ").filter((p) => p in PALABRAS_NUM);
    if (palabras.length === 1) n = PALABRAS_NUM[palabras[0]];
  }
  if (n === null || !Number.isFinite(n)) return null;
  const enAnios = /\b(ano|anos)\b/.test(s);
  const meses = enAnios ? n * 12 : n;
  return meses > 240 ? null : meses; // mas de 20 años de retraso = respuesta no fiable (p. ej. "2023")
}

// 22/11/2026: duplicado por persona (regla de 90 dias)
const DIAS_DUPLICADO = 90;
export function ultimos9(x: unknown): string | null {
  const d = clean(x).replace(/[^0-9]/g, "");
  return d.length >= 9 ? d.slice(-9) : null;
}
async function duplicadoPorPersona(telefono: unknown, email: unknown) {
  const tel = ultimos9(telefono);
  const mail = clean(email).toLowerCase();
  const filtros: string[] = [];
  if (tel) filtros.push(`telefono.ilike."*${tel}"`);
  if (mail && mail.includes("@") && mail !== CORREO_GENERICO) filtros.push(`email.ilike."${mail.replace(/"/g, "")}"`);
  if (!filtros.length) return null;
  const desde = new Date(Date.now() - DIAS_DUPLICADO * 864e5).toISOString();
  const ex = await rest(
    `embargados_leads?select=id,stage&created_at=gte.${encodeURIComponent(desde)}` +
      `&or=${encodeURIComponent(`(${filtros.join(",")})`)}&order=created_at.asc&limit=1`,
  );
  return ex.length ? ex[0] : null;
}

// 11/12/2026: horario de envío a Inmolender (el WhatsApp de bienvenida sale en cuanto se crea la tarjeta):
// lunes a sábado, de 8:00 a 20:59 en Madrid. Misma regla que public.thp_en_horario_inmolender.
export function enHorarioInmolender(fecha = new Date()): boolean {
  const partes = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Madrid", weekday: "short", hour: "2-digit", hourCycle: "h23",
  }).formatToParts(fecha);
  const dia = partes.find((p) => p.type === "weekday")?.value;
  const hora = Number(partes.find((p) => p.type === "hour")?.value);
  return dia !== "Sun" && hora >= 8 && hora < 21;
}

const eur = (n: number) => new Intl.NumberFormat("es-ES", { maximumFractionDigits: 0 }).format(n) + " €";

Deno.serve(async (req) => {
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);

  try {
    const dry = new URL(req.url).searchParams.get("dry") === "1";
    // Make envia application/x-www-form-urlencoded (sin escapar JSON a mano); tambien se acepta JSON
    let b: Record<string, unknown>;
    try {
      const ct = req.headers.get("content-type") || "";
      b = ct.includes("application/json")
        ? await req.json()
        : Object.fromEntries(new URLSearchParams(await req.text()));
    } catch { return json({ error: "Body inválido" }, 400); }

    const rows: { key: string; value: string }[] = await rest(
      "admin_settings?select=key,value&key=in.(embargados_webhook_secret,embargados_spoki_url,embargados_spoki_secret,embargados_umbral_caja,embargados_inmolender_url)",
    );
    const cfg = Object.fromEntries(rows.map((r) => [r.key, (r.value || "").trim()]));
    if (!cfg.embargados_webhook_secret || clean(b.secret) !== cfg.embargados_webhook_secret) {
      return json({ error: "No autorizado" }, 401);
    }
    const umbral = Number(cfg.embargados_umbral_caja) || 0.35;

    const nombre = clean(b.nombre) || "Sin nombre";
    const metaId = clean(b.meta_lead_id) || null;

    // Duplicado del mismo lead de Meta: no se vuelve a crear ni a enviar
    if (metaId && !dry) {
      const ex = await rest(`embargados_leads?select=id,stage&meta_lead_id=eq.${encodeURIComponent(metaId)}`);
      if (ex.length) return json({ ok: true, duplicado: true, id: ex[0].id, stage: ex[0].stage });
    }
    // 22/11/2026: misma persona (telefono o correo) en los ultimos 90 dias -> se descarta
    //   Si la comprobacion falla, el lead sigue su curso (no se pierde).
    let errorDuplicado: string | null = null;
    if (!dry) {
      try {
        const dup = await duplicadoPorPersona(b.telefono, b.email);
        if (dup) return json({ ok: true, duplicado: true, motivo: "mismo teléfono o correo", id: dup.id, stage: dup.stage });
      } catch (e) {
        errorDuplicado = String((e as Error).message || e).slice(0, 200);
      }
    }

    const valores = {
      importe_inicial: parseImporte(b.importe_inicial),
      pagado: parseImporte(b.pagado),
      pendiente: parseImporte(b.pendiente),
      valor_mercado: parseValorMercado(b.valor_mercado),
    };

    // 12/11/2026: zona y edad (formulario de la web)
    const zona = clean(b.zona);
    const edadTexto = clean(b.edad);
    const edad = parseEdad(edadTexto);
    const { plazo, valido: edadValida } = plazoPorEdad(edad);

    // Alerta de viabilidad (caja neta): solo si llegan los importes; no descualifica
    let alerta: string | null = null;
    let caja: number | null = null;
    let minimo: number | null = null;
    const vm = valores.valor_mercado, dp = valores.pendiente;
    if (vm !== null && dp !== null && vm > 0) {
      caja = Math.round((vm - dp) * 100) / 100;
      minimo = Math.round(vm * umbral * 100) / 100;
      if (!(caja > minimo)) {
        alerta = `Caja neta ${eur(caja)} no supera el ${Math.round(umbral * 100)} % del valor de mercado (${eur(minimo)})`;
      }
    } else if (clean(b.pendiente) || clean(b.valor_mercado)) {
      alerta = "Revisar: no se pudo leer el importe";
    }
    // 02/01/2027 (decision de Bruno): la unica condicion es tener MESES_MINIMOS (4) o mas meses de retraso
    const meses = parseMeses(b.meses_retraso);
    const cualificado = meses !== null && meses >= MESES_MINIMOS;
    let motivo: string | null = null;
    if (meses === null) motivo = "Revisar: no se pudieron leer los meses de retraso";
    else if (!cualificado) motivo = `Solo ${meses} ${meses === 1 ? "mes" : "meses"} de retraso (mínimo ${MESES_MINIMOS})`;
    const porEjecucion = enEjecucionHipotecaria(b.situacion);

    const respuestas: Record<string, unknown> = {
      "Importe inicial de la hipoteca": clean(b.importe_inicial),
      "Pagado hasta ahora": clean(b.pagado),
      "Capital pendiente": clean(b.pendiente),
      "Meses de retraso": clean(b.meses_retraso),
      "Valor de mercado actual": clean(b.valor_mercado),
    };
    if (clean(b.puede_pagar)) respuestas["¿Puede pagar la hipoteca?"] = clean(b.puede_pagar);
    if (clean(b.situacion)) respuestas["Situación"] = clean(b.situacion);
    if (zona) respuestas["¿Dónde vive actualmente?"] = zona;
    const ingresos = clean(b.ingresos);
    if (ingresos) respuestas["Ingresos del hogar"] = ingresos;
    if (edadTexto) {
      respuestas["Edad"] = edadTexto;
      respuestas["Plazo calculado"] = edadValida ? `${plazo} años (75 - edad)` : `${plazo} años por defecto (Revisar edad)`;
    }
    if (caja !== null && minimo !== null) {
      respuestas["Caja neta estimada"] = eur(caja);
      respuestas[`Umbral ${Math.round(umbral * 100)} %`] = eur(minimo);
    }
    if (meses !== null) respuestas["Meses de retraso (leído)"] = String(meses);
    if (alerta) respuestas["Alertas de viabilidad"] = alerta;
    if (clean(b.campaign_name)) respuestas["Campaña"] = clean(b.campaign_name);

    // 02/01/2027: lo que no llega va a la planilla como "0" (texto) o 1 (valor, capital pendiente y plazo)
    const oCero = (v: unknown) => clean(v) || "0";
    const datosPlanilla = {
      puede_pagar: oCero(b.puede_pagar),
      situacion: oCero(b.situacion),
      importe_inicial: oCero(b.importe_inicial),
      pagado: oCero(b.pagado),
      pendiente: oCero(b.pendiente),
      meses_retraso: oCero(b.meses_retraso),
      valor_mercado: oCero(b.valor_mercado),
      precio_vivienda: valores.valor_mercado || 1,
      max_a_financiar: valores.pendiente || 1,
      zona: zona || "0",
      edad: edad ?? 0,
      plazo: edadTexto ? plazo : 1,
      ingresos: ingresos || "0",
    };

    const resultado = {
      cualificado, por_ejecucion: porEjecucion, motivo, caja_neta: caja, umbral: minimo, valores,
      meses, zona, edad, plazo, ingresos,
    };
    if (dry) return json({ ok: true, dry: true, ...resultado, planilla: datosPlanilla });

    const [lead] = await rest("embargados_leads", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        nombre_completo: nombre,
        telefono: clean(b.telefono) || null,
        email: clean(b.email) || null,
        stage: cualificado ? "contactado" : "descualificados",
        cualificado,
        motivo_descualificacion: motivo,
        respuestas: {
          ...respuestas,
          _valores: { ...valores, edad, plazo, meses, ingresos },
          _meta: { form_id: clean(b.form_id), created_time: clean(b.created_time) },
        },
        source: "meta_ads",
        meta_lead_id: metaId,
      }),
    });

    // 19/12/2026: todos los leads (aptos y descualificados) van al CRM principal con la etiqueta Embargado:
    //   apto -> etapa "embargados"; no apto -> etapa "descualificados". No bloquea el resto.
    //   Con embargado = true el CRM nunca los manda a Inmolender (triggers notify_*).
    let crm: unknown = null;
    try {
      const notas = notasEmbargado(respuestas) + (motivo ? `\nMotivo de descualificación: ${motivo}` : "");
      const [l] = await rest("leads", {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({
          nombre_completo: nombre,
          telefono: clean(b.telefono) || "",
          email: clean(b.email) || "",
          stage: cualificado ? "embargados" : "descualificados",
          source: "meta_ads",
          agente_asignado_id: AGENTE_EMBARGADOS,
          embargado: true,
          embargados_lead_id: lead.id,
          zona_interes: zona || null,
          ciudad_interes: zona || null,
          notas,
        }),
      });
      crm = { id: l.id };
    } catch (e) {
      crm = { error: String((e as Error).message || e) };
      await rest(`embargados_leads?id=eq.${lead.id}`, {
        method: "PATCH",
        body: JSON.stringify({ notas: `CRM principal no creado: ${String((e as Error).message || e).slice(0, 200)}` }),
      }).catch(() => {});
    }

    let spoki: unknown = SPOKI_ACTIVO ? null : { omitido: "Spoki desactivado (06/11/2026)" };
    if (cualificado && SPOKI_ACTIVO) {
      const phone = telefonoSpoki(clean(b.telefono));
      if (!phone || !cfg.embargados_spoki_url || !cfg.embargados_spoki_secret) {
        spoki = { error: !phone ? "teléfono no válido" : "Spoki sin configurar" };
        await rest(`embargados_leads?id=eq.${lead.id}`, {
          method: "PATCH",
          body: JSON.stringify({ notas: `Spoki no enviado: ${(spoki as any).error}` }),
        });
      } else {
        const first = nombre.split(/\s+/)[0] || "";
        const sp = await fetch(cfg.embargados_spoki_url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: AbortSignal.timeout(30000),
          body: JSON.stringify({
            secret: cfg.embargados_spoki_secret,
            phone,
            first_name: first,
            last_name: nombre.slice(first.length).trim(),
            email: clean(b.email),
            custom_fields: { CONTACT_NAME: nombre },
          }),
        });
        const txt = (await sp.text()).slice(0, 300);
        spoki = { status: sp.status, respuesta: txt };
        await rest(`embargados_leads?id=eq.${lead.id}`, {
          method: "PATCH",
          body: JSON.stringify(sp.ok
            ? { spoki_enviado_at: new Date().toISOString() }
            : { notas: `Spoki error ${sp.status}: ${txt}` }),
        });
      }
    }

    // 03/11/2026: apto -> planilla "embargados a inmolender" (independiente de Spoki)
    // 11/12/2026: solo se envía en horario (lunes a sábado, 8:00-21:00 de Madrid) y si no hay cola.
    //   Si no, queda en cola (embargados_leads.inmolender_pendiente) y la manda el cron
    //   "embargados-cola-inmolender-5min" (public.enviar_cola_embargados_inmolender), de uno en uno cada 5 minutos.
    // 19/12/2026: los descualificados (cualificado = false) nunca llegan aqui.
    let inmolender: unknown = null;
    if (cualificado && cfg.embargados_inmolender_url) {
      const payload = {
        nombre,
        telefono: telefonoInmolender(clean(b.telefono)),
        correo: clean(b.email) || CORREO_GENERICO,
        ...datosPlanilla,
        lead_id: lead.id,
      };
      let enCola = !enHorarioInmolender();
      if (!enCola) {
        try {
          const cola = await rest("embargados_leads?select=id&inmolender_pendiente=eq.true&limit=1");
          enCola = cola.length > 0;
        } catch { enCola = false; }
      }
      if (enCola) {
        try {
          await rest(`embargados_leads?id=eq.${lead.id}`, {
            method: "PATCH",
            body: JSON.stringify({
              inmolender_payload: payload,
              inmolender_pendiente: true,
              inmolender_encolado_at: new Date().toISOString(),
            }),
          });
          inmolender = { encolado: true };
        } catch (e) {
          inmolender = { error: `No se pudo encolar: ${String((e as Error).message || e).slice(0, 200)}` };
        }
      } else {
        try {
          const r = await fetch(cfg.embargados_inmolender_url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: AbortSignal.timeout(20000),
            body: JSON.stringify(payload),
          });
          inmolender = { status: r.status };
          await rest(`embargados_leads?id=eq.${lead.id}`, {
            method: "PATCH",
            body: JSON.stringify({ inmolender_payload: payload, inmolender_enviado_at: new Date().toISOString() }),
          }).catch(() => {});
        } catch (e) {
          inmolender = { error: String(e) };
        }
      }
    }

    return json({ ok: true, id: lead.id, stage: lead.stage, ...resultado, crm, spoki, inmolender, error_duplicado: errorDuplicado });
  } catch (e) {
    return json({ error: String((e as Error).message || e) }, 500);
  }
});
