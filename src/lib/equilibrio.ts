import type { Lead } from '@/types/crm';
import { textoDeLead, zonaDeLead } from './zonas';

// Equilibrio inversores / embargados por zona (22/12/2026)
// Cuentan los embargados cualificados (etapa "embargados") y todos los inversores (etapa "inversores").

export type TipoLead = 'inversores' | 'embargados';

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

export interface Municipio {
  nombre: string;
  inversores: number;
  embargados: number;
}

export interface FilaZona extends Balance {
  zona: string;
  inversores: number;
  embargados: number;
  municipios: Municipio[];
}

export const agruparPorZona = (leads: Lead[], ratio: number) => {
  const mapa = new Map<string, { inversores: number; embargados: number; municipios: Map<string, Municipio> }>();
  const sinZona: Lead[] = [];
  leads.forEach(lead => {
    if (lead.stage !== 'inversores' && lead.stage !== 'embargados') return;
    const zona = zonaDeLead(lead);
    if (!zona) {
      sinZona.push(lead);
      return;
    }
    const tipo = lead.stage as TipoLead;
    const fila = mapa.get(zona) ?? { inversores: 0, embargados: 0, municipios: new Map<string, Municipio>() };
    const texto = textoDeLead(lead);
    const clave = texto.toLowerCase();
    const municipio = fila.municipios.get(clave) ?? { nombre: texto, inversores: 0, embargados: 0 };
    municipio[tipo] += 1;
    fila.municipios.set(clave, municipio);
    fila[tipo] += 1;
    mapa.set(zona, fila);
  });
  const filas: FilaZona[] = [...mapa.entries()].map(([zona, f]) => ({
    zona,
    inversores: f.inversores,
    embargados: f.embargados,
    municipios: [...f.municipios.values()],
    ...calcularBalance(f.inversores, f.embargados, ratio),
  }));
  filas.sort(
    (a, b) => b.inversores + b.embargados - (a.inversores + a.embargados) || a.zona.localeCompare(b.zona, 'es'),
  );
  return { filas, sinZona };
};
