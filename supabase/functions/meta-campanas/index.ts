// Campañas por zona (ciudad o comunidad) en Meta Ads desde el CRM (22/12/2026).
// Analiza las campañas de la cuenta y permite pausar, activar y cambiar el presupuesto diario.
// Las campañas base solo se copian; las nuevas se llaman "THP Ciudad - <Tipo> - <Zona>".
// Secreto necesario: META_ADS_TOKEN
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.4";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const GRAPH = "https://graph.facebook.com/v25.0";
const CUENTA = "1370317918347137";
const BASE: Record<string, string> = {
  embargados: "120250952583870044", // Nueva embargados
  inversores: "120250952177590044", // Inversores - nuevo
};
const ETIQUETA: Record<string, string> = { embargados: "Embargados", inversores: "Inversores" };
const NOMBRE = /^THP Ciudad - (Embargados|Inversores) - (.+)$/;
const RADIO_KM = 25; // mínimo para la categoría especial de vivienda

const responder = (cuerpo: unknown, status = 200) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { ...cors, "Content-Type": "application/json" } });

async function meta(token: string, ruta: string, datos?: Record<string, unknown>): Promise<any> {
  const url = ruta.startsWith("http") ? ruta : `${GRAPH}/${ruta}`;
  const cuerpo = datos &&
    new URLSearchParams(
      Object.entries(datos).map(([k, v]) => [k, typeof v === "object" ? JSON.stringify(v) : String(v)]),
    );
  const r = await fetch(url, {
    method: datos ? "POST" : "GET",
    headers: { Authorization: `Bearer ${token}` },
    body: cuerpo,
  });
  const json = await r.json();
  if (json.error) throw new Error(json.error.error_user_msg || json.error.message);
  return json;
}

async function todas(token: string, ruta: string): Promise<any[]> {
  const filas: any[] = [];
  let siguiente: string | undefined = ruta;
  while (siguiente) {
    const pagina: any = await meta(token, siguiente);
    filas.push(...(pagina.data ?? []));
    siguiente = pagina.paging?.next;
  }
  return filas;
}

const campanasCiudad = async (token: string) =>
  (await todas(token, `act_${CUENTA}/campaigns?fields=name,status,effective_status&limit=200`))
    .filter((c) => NOMBRE.test(c.name));

const tipoDe = (nombre: string) =>
  /inversor/i.test(nombre) ? "inversores" : /embargad|producto 2/i.test(nombre) ? "embargados" : null;

const todasLasCampanas = (token: string) =>
  todas(
    token,
    `act_${CUENTA}/campaigns?fields=name,status,effective_status,daily_budget,adsets.limit(50){daily_budget}&limit=100`,
  );

// Dónde está el presupuesto diario: en la campaña o en su único conjunto de anuncios.
const presupuestoDe = (c: any): { id: string; valor: number } | null => {
  if (c.daily_budget) return { id: c.id, valor: Number(c.daily_budget) / 100 };
  const conjuntos = c.adsets?.data ?? [];
  return conjuntos.length === 1 && conjuntos[0].daily_budget
    ? { id: conjuntos[0].id, valor: Number(conjuntos[0].daily_budget) / 100 }
    : null;
};

const metricas = async (token: string, desde: string, hasta: string) => {
  const rango = encodeURIComponent(JSON.stringify({ since: desde, until: hasta }));
  const filas = await todas(
    token,
    `act_${CUENTA}/insights?level=campaign&fields=campaign_id,spend,actions,inline_link_click_ctr,cost_per_inline_link_click&time_range=${rango}&limit=500`,
  );
  return new Map(filas.map((f) => [f.campaign_id, {
    gasto: Number(f.spend),
    leads: Number(f.actions?.find((a: any) => a.action_type === "lead")?.value ?? 0),
    ctr: f.inline_link_click_ctr ? Number(f.inline_link_click_ctr) : null,
    cpc: f.cost_per_inline_link_click ? Number(f.cost_per_inline_link_click) : null,
  }]));
};

const hace = (dias: number) => new Date(Date.now() - dias * 864e5).toISOString().slice(0, 10);

// Busca el identificador del formulario en cualquier parte del creativo.
const idsFormulario = (nodo: any, ids = new Set<string>()) => {
  if (nodo && typeof nodo === "object") {
    for (const [k, v] of Object.entries(nodo)) {
      if (k === "lead_gen_form_id") ids.add(String(v));
      else idsFormulario(v, ids);
    }
  }
  return ids;
};

// sms: true pide verificación, false no la pide, null no se pudo comprobar.
async function revisarFormulario(token: string, campanaId: string): Promise<{ sms: boolean | null; detalle: string }> {
  try {
    const anuncios = await todas(token, `${campanaId}/ads?fields=creative%7Bobject_story_spec,asset_feed_spec%7D`);
    const ids = [...idsFormulario(anuncios)];
    if (!ids.length) return { sms: null, detalle: "Meta no devolvió el formulario del anuncio" };
    const nombres: string[] = [];
    for (const id of ids) {
      const ruta = `${id}?fields=name,is_phone_sms_verify_enabled,questions`;
      let f: any;
      try {
        f = await meta(token, ruta);
      } catch (e) {
        const pagina = anuncios[0]?.creative?.object_story_spec?.page_id;
        if (!pagina) throw e;
        const { access_token } = await meta(token, `${pagina}?fields=access_token`);
        if (!access_token) throw e;
        f = await meta(access_token, ruta);
      }
      if (f.is_phone_sms_verify_enabled === true || f.questions?.some((q: any) => q.type === "PHONE_OTP")) {
        return { sms: true, detalle: f.name };
      }
      if (f.is_phone_sms_verify_enabled !== false) return { sms: null, detalle: "Meta no informó si pide SMS" };
      nombres.push(f.name);
    }
    return { sms: false, detalle: nombres.join(", ") };
  } catch (e) {
    return { sms: null, detalle: (e as Error).message };
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const jwt = (req.headers.get("Authorization") ?? "").replace("Bearer ", "");
    const { data: { user } } = await db.auth.getUser(jwt);
    if (!user) return responder({ error: "Sesión no válida" }, 401);
    const { data: esAdmin } = await db.rpc("has_role", { _user_id: user.id, _role: "admin" });
    if (!esAdmin) return responder({ error: "Solo para administradores" }, 403);

    const body = await req.json();
    const token = Deno.env.get("META_ADS_TOKEN");
    if (!token) return responder({ error: "Falta el secreto META_ADS_TOKEN en Supabase" });

    if (body.accion === "analisis") {
      const dias = body.dias === 7 ? 7 : 30;
      const [campanas, actual, anterior] = await Promise.all([
        todasLasCampanas(token),
        metricas(token, hace(dias), hace(1)),
        metricas(token, hace(dias * 2), hace(dias + 1)),
      ]);
      const vacio = { gasto: 0, leads: 0, ctr: null, cpc: null };
      return responder({
        desde: hace(dias),
        hasta: hace(1),
        campanas: campanas
          .map((c) => {
            const p = presupuestoDe(c);
            return {
              id: c.id,
              nombre: c.name,
              estado: c.status,
              estadoEfectivo: c.effective_status,
              tipo: tipoDe(c.name),
              porZona: NOMBRE.test(c.name),
              esBase: Object.values(BASE).includes(c.id),
              visible: c.status === "ACTIVE" || actual.has(c.id) || anterior.has(c.id) || NOMBRE.test(c.name),
              presupuesto: p?.valor ?? null,
              presupuestoEditable: p !== null,
              actual: actual.get(c.id) ?? vacio,
              anterior: anterior.get(c.id) ?? vacio,
            };
          }),
      });
    }

    if (body.accion === "formularios") {
      const [inversores, embargados] = await Promise.all([
        revisarFormulario(token, BASE.inversores),
        revisarFormulario(token, BASE.embargados),
      ]);
      return responder({ inversores, embargados });
    }

    // Crear campañas exige la fase 2 activa.
    if (body.accion === "buscar" || body.accion === "crear") {
      const { data: config, error } = await db.from("equilibrio_config").select("fase2_activa").eq("id", 1).single();
      if (error) throw new Error(error.message);
      if (!config.fase2_activa) return responder({ error: "La fase 2 está desactivada" });
    }

    if (body.accion === "buscar") {
      const q = encodeURIComponent(String(body.q ?? "").slice(0, 80));
      const ambito = body.ambito === "city" ? "city" : "region";
      const r = await meta(token, `search?type=adgeolocation&location_types=%5B%22${ambito}%22%5D&country_code=ES&limit=8&q=${q}`);
      return responder({ ciudades: (r.data ?? []).map((c: any) => ({ key: c.key, nombre: c.name, region: c.region })) });
    }

    if (body.accion === "crear") {
      const { tipo, key, lugar, ambito } = body;
      const presupuesto = Number(body.presupuesto);
      if (!BASE[tipo] || !key || !lugar || !["city", "region"].includes(ambito) || !(presupuesto > 0)) return responder({ error: "Datos incompletos" });
      const nombre = `THP Ciudad - ${ETIQUETA[tipo]} - ${lugar}`;
      if ((await campanasCiudad(token)).some((c) => c.name === nombre)) {
        return responder({ error: `Ya existe la campaña "${nombre}"` });
      }
      // La copia usa el mismo formulario que la base: si pide SMS no se crea.
      const formulario = await revisarFormulario(token, BASE[tipo]);
      if (formulario.sms === true) {
        return responder({ error: `El formulario "${formulario.detalle}" pide verificación por SMS. Cambia el formulario en la campaña base antes de duplicar.` });
      }
      const copia = await meta(token, `${BASE[tipo]}/copies`, { deep_copy: true, status_option: "PAUSED" });
      const id = copia.copied_campaign_id;
      try {
        const campana = await meta(token, `${id}?fields=daily_budget`);
        const conjuntos = await todas(token, `${id}/adsets?fields=daily_budget,targeting`);
        if (conjuntos.length !== 1) throw new Error("La campaña base debe tener un solo conjunto de anuncios");
        const centimos = Math.round(presupuesto * 100);
        const targeting = {
          ...conjuntos[0].targeting,
          geo_locations: ambito === "city"
            ? { cities: [{ key, radius: RADIO_KM, distance_unit: "kilometer" }] }
            : { regions: [{ key }] },
        };
        await meta(token, conjuntos[0].id, {
          name: nombre,
          targeting,
          ...(campana.daily_budget ? {} : { daily_budget: centimos }),
        });
        // El nombre se pone al final: una copia a medias no aparece en el CRM ni se puede activar desde él.
        await meta(token, id, { name: nombre, ...(campana.daily_budget ? { daily_budget: centimos } : {}) });
      } catch (e) {
        throw new Error(`La copia ${id} quedó pausada e incompleta; revísala en Meta. ${(e as Error).message}`);
      }
      return responder({ ok: true, id, nombre, smsComprobado: formulario.sms === false });
    }

    if (["activar", "pausar", "presupuesto"].includes(body.accion)) {
      // Solo campañas de esta cuenta
      const campana = (await todasLasCampanas(token)).find((c) => c.id === body.id);
      if (!campana) return responder({ error: "Campaña no encontrada en la cuenta" });

      if (body.accion === "presupuesto") {
        const valor = Number(body.presupuesto);
        if (!(valor >= 1)) return responder({ error: "Presupuesto no válido" });
        const p = presupuestoDe(campana);
        if (!p) return responder({ error: "Esta campaña reparte el presupuesto en varios conjuntos; cámbialo en Meta" });
        await meta(token, p.id, { daily_budget: Math.round(valor * 100) });
      } else if (body.accion === "pausar") {
        await meta(token, campana.id, { status: "PAUSED" });
      } else {
        // Las copias por zona nacen con todo en pausa; en las demás solo se activa la campaña.
        if (NOMBRE.test(campana.name)) {
          const conjuntos = await todas(token, `${campana.id}/adsets?fields=targeting`);
          if (conjuntos.some((c) => {
            const g = c.targeting?.geo_locations;
            return !g?.cities?.length && !g?.regions?.length;
          })) {
            return responder({ error: "La campaña no está limitada a una zona; revísala en Meta" });
          }
          const anuncios = await todas(token, `${campana.id}/ads?fields=id`);
          for (const o of [...conjuntos, ...anuncios]) await meta(token, o.id, { status: "ACTIVE" });
        }
        await meta(token, campana.id, { status: "ACTIVE" });
      }
      return responder({ ok: true });
    }

    return responder({ error: "Acción desconocida" }, 400);
  } catch (e) {
    console.error("meta-campanas", e);
    return responder({ error: (e as Error).message });
  }
});
