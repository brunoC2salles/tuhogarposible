import type { Lead } from '@/types/crm';
import { cidadeNormalizada } from './matchInversores';

// Equilibrio inversores / embargados por ciudad (22/12/2026)
// Cuentan los embargados cualificados (etapa "embargados") y todos los inversores (etapa "inversores").

export type TipoLead = 'inversores' | 'embargados';

// Respuestas libres que no son una ciudad ("en mi casa", "de alquiler"...)
const NO_ES_CIUDAD = /\b(casa|micasa|vivienda|alquiler|familiar|aqui|aki|en ella)\b|^(ella|no se|sur|centro|costa|cualquier inmueble)$/;

export const ciudadDeLead = (lead: Lead): string | null => {
  const c = cidadeNormalizada(lead);
  return c && !NO_ES_CIUDAD.test(c) ? c : null;
};

export interface Balance {
  falta: TipoLead | null;
  cantidad: number;
}

/** ratio = inversores deseados por cada embargado */
export const calcularBalance = (inversores: number, embargados: number, ratio: number): Balance => {
  const ideal = embargados * ratio;
  if (inversores < ideal - 1e-9) return { falta: 'inversores', cantidad: Math.ceil(ideal - inversores - 1e-9) };
  const faltan = Math.floor(inversores / ratio + 1e-9) - embargados;
  return faltan > 0 ? { falta: 'embargados', cantidad: faltan } : { falta: null, cantidad: 0 };
};

export interface FilaCiudad extends Balance {
  clave: string;
  ciudad: string;
  inversores: number;
  embargados: number;
}

export const agruparPorCiudad = (leads: Lead[], ratio: number) => {
  const mapa = new Map<string, { ciudad: string; inversores: number; embargados: number }>();
  const sinCiudad: Lead[] = [];
  leads.forEach(lead => {
    if (lead.stage !== 'inversores' && lead.stage !== 'embargados') return;
    const clave = ciudadDeLead(lead);
    if (!clave) {
      sinCiudad.push(lead);
      return;
    }
    const fila = mapa.get(clave) ?? { ciudad: clave.replace(/(^|\s)\S/g, l => l.toUpperCase()), inversores: 0, embargados: 0 };
    fila[lead.stage as TipoLead] += 1;
    mapa.set(clave, fila);
  });
  const filas: FilaCiudad[] = [...mapa.entries()].map(([clave, f]) => ({
    clave,
    ...f,
    ...calcularBalance(f.inversores, f.embargados, ratio),
  }));
  filas.sort(
    (a, b) => b.inversores + b.embargados - (a.inversores + a.embargados) || a.ciudad.localeCompare(b.ciudad, 'es'),
  );
  return { filas, sinCiudad };
};
