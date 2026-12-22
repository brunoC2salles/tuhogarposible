// Campañas por zona (ciudad o comunidad) en Meta Ads desde el CRM (22/12/2026).
// Solo toca campañas llamadas "THP Ciudad - <Tipo> - <Ciudad>". Las campañas base solo se copian.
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
    if (body.accion === "listar") {
      return responder(token ? { configurado: true, campanas: await campanasCiudad(token) } : { configurado: false });
    }
    if (!token) return responder({ error: "Falta el secreto META_ADS_TOKEN en Supabase" });

    const { data: config, error: errorConfig } = await db.from("equilibrio_config").select("fase2_activa").eq("id", 1).single();
    if (errorConfig) throw new Error(errorConfig.message);
    // Pausar siempre está permitido; el resto exige la fase 2 activa.
    if (body.accion !== "pausar" && !config.fase2_activa) return responder({ error: "La fase 2 está desactivada" });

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
      return responder({ ok: true, id, nombre });
    }

    if (body.accion === "activar" || body.accion === "pausar") {
      const campana = (await campanasCiudad(token)).find((c) => c.id === body.id);
      if (!campana) return responder({ error: "Solo se pueden cambiar campañas por zona" });
      if (body.accion === "pausar") {
        await meta(token, campana.id, { status: "PAUSED" });
      } else {
        const conjuntos = await todas(token, `${campana.id}/adsets?fields=targeting`);
        if (conjuntos.some((c) => {
          const g = c.targeting?.geo_locations;
          return !g?.cities?.length && !g?.regions?.length;
        })) {
          return responder({ error: "La campaña no está limitada a una zona; revísala en Meta" });
        }
        const anuncios = await todas(token, `${campana.id}/ads?fields=id`);
        for (const o of [...conjuntos, ...anuncios]) await meta(token, o.id, { status: "ACTIVE" });
        await meta(token, campana.id, { status: "ACTIVE" });
      }
      return responder({ ok: true });
    }

    if (body.accion === "sincronizar") {
      const filas = await todas(
        token,
        `act_${CUENTA}/insights?level=campaign&time_increment=1&date_preset=last_30d&fields=campaign_id,campaign_name,spend,actions&limit=500`,
      );
      const registros = filas.flatMap((f) => {
        const tipo = /inversor/i.test(f.campaign_name)
          ? "inversores"
          : /embargad|producto 2/i.test(f.campaign_name) ? "embargados" : null;
        if (!tipo) return [];
        const leads = Number(f.actions?.find((a: any) => a.action_type === "lead")?.value ?? 0);
        return [{
          fecha: f.date_start,
          campaign_id: f.campaign_id,
          campaign_name: f.campaign_name,
          tipo,
          gasto: Number(f.spend),
          leads,
          updated_at: new Date().toISOString(),
        }];
      });
      if (registros.length) {
        const { error } = await db.from("meta_gasto_diario").upsert(registros, { onConflict: "fecha,campaign_id" });
        if (error) throw new Error(error.message);
      }
      return responder({ ok: true, filas: registros.length });
    }

    return responder({ error: "Acción desconocida" }, 400);
  } catch (e) {
    console.error("meta-campanas", e);
    return responder({ error: (e as Error).message });
  }
});
