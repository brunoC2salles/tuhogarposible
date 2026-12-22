import { calcularBalance, FilaZona, TipoLead } from './equilibrio';

// Análisis de campañas de Meta y recomendaciones por reglas fijas (22/12/2026).

export interface Campana {
  id: string;
  nombre: string;
  estado: string;
  estadoEfectivo: string;
  tipo: TipoLead | null;
  porZona: boolean;
  esBase: boolean;
  visible: boolean;
  presupuesto: number | null;
  presupuestoEditable: boolean;
  actual: { gasto: number; leads: number; ctr: number | null; cpc: number | null };
  anterior: { gasto: number; leads: number };
}

export interface Recomendacion {
  clave: string;
  nivel: 'urgente' | 'revisar' | 'oportunidad' | 'info';
  titulo: string;
  motivo: string;
  campana?: Campana;
  accion?: 'pausar' | 'presupuesto' | 'zonas';
}

export const cpl = (x: { gasto: number; leads: number }) => (x.leads ? x.gasto / x.leads : null);
export const estaActiva = (c: Campana) => c.estado === 'ACTIVE' && c.estadoEfectivo === 'ACTIVE';

const normal = (s: string) =>
  s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** Campaña que ya existe para una zona: las creadas desde el CRM por nombre exacto; las demás, si nombran la zona. */
export const campanaDeZona = (campanas: Campana[], tipo: TipoLead, zona: string) => {
  const z = normal(zona);
  const delTipo = campanas.filter(c => c.tipo === tipo && !c.esBase);
  return (
    delTipo.find(c => c.porZona && normal(c.nombre.split(' - ').slice(2).join(' - ')) === z) ??
    delTipo.find(c => !c.porZona && ` ${normal(c.nombre)} `.includes(` ${z} `))
  );
};

export const euros = (n: number) => new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(n);

/** CPL medio ponderado de las campañas de un tipo en el período */
export const mediaDeTipo = (campanas: Campana[], tipo: TipoLead) => {
  const delTipo = campanas.filter(c => c.tipo === tipo);
  const gasto = delTipo.reduce((a, c) => a + c.actual.gasto, 0);
  const leads = delTipo.reduce((a, c) => a + c.actual.leads, 0);
  return { gasto, leads, media: cpl({ gasto, leads }), conLeads: delTipo.filter(c => c.actual.leads > 0).length };
};

const ORDEN = { urgente: 0, revisar: 1, oportunidad: 2, info: 3 };
const nombreTipo = (t: TipoLead, n: number) => (n === 1 ? (t === 'inversores' ? 'inversor' : 'embargado') : t);

export const recomendar = (
  campanas: Campana[],
  margen: number,
  zonas: FilaZona[],
  totales: Record<TipoLead, number>,
  ratio: number,
): Recomendacion[] => {
  const m = margen / 100;
  const global = calcularBalance(totales.inversores, totales.embargados, ratio);
  const medias = {
    inversores: mediaDeTipo(campanas, 'inversores'),
    embargados: mediaDeTipo(campanas, 'embargados'),
  };
  const recs: Recomendacion[] = [];

  if (global.falta) {
    recs.push({
      clave: 'global',
      nivel: 'revisar',
      titulo: `En total faltan ${global.cantidad} ${nombreTipo(global.falta, global.cantidad)}`,
      motivo: `${totales.inversores} inversores y ${totales.embargados} embargados en el período. Prioriza las campañas de ${global.falta}.`,
    });
  }

  campanas.filter(estaActiva).forEach(c => {
    if (!c.tipo) return;
    const { media, conLeads } = medias[c.tipo];
    const propio = cpl(c.actual);
    if (propio === null) {
      if (media !== null && c.actual.gasto >= media) {
        recs.push({
          clave: `sinleads-${c.id}`,
          nivel: 'urgente',
          titulo: `${c.nombre}: gasto sin leads`,
          motivo: `Gastó ${euros(c.actual.gasto)} sin ningún lead. El CPL medio de ${c.tipo} es ${euros(media)}.`,
          campana: c,
          accion: 'pausar',
        });
      }
      return;
    }
    if (media !== null && conLeads >= 2 && propio > media * (1 + m)) {
      recs.push({
        clave: `caro-${c.id}`,
        nivel: 'revisar',
        titulo: `${c.nombre}: CPL por encima de la media`,
        motivo: `${euros(propio)} frente a una media de ${euros(media)} en ${c.tipo}.`,
        campana: c,
        accion: c.presupuestoEditable ? 'presupuesto' : 'pausar',
      });
    }
    if (media !== null && conLeads >= 2 && propio < media * (1 - m)) {
      const sobra = global.falta !== null && global.falta !== c.tipo;
      recs.push({
        clave: `barato-${c.id}`,
        nivel: sobra ? 'info' : 'oportunidad',
        titulo: `${c.nombre}: CPL por debajo de la media`,
        motivo: `${euros(propio)} frente a una media de ${euros(media)}. ${
          sobra ? `No subas el presupuesto todavía: faltan ${global.falta}.` : 'Se puede probar a subir el presupuesto.'
        }`,
        campana: c,
        accion: !sobra && c.presupuestoEditable ? 'presupuesto' : undefined,
      });
    }
    const previo = cpl(c.anterior);
    if (previo !== null && propio > previo * (1 + m)) {
      recs.push({
        clave: `sube-${c.id}`,
        nivel: 'revisar',
        titulo: `${c.nombre}: el CPL está subiendo`,
        motivo: `Pasó de ${euros(previo)} a ${euros(propio)} (+${Math.round((propio / previo - 1) * 100)}%).`,
        campana: c,
      });
    }
  });

  (['inversores', 'embargados'] as const).forEach(t => {
    if (medias[t].conLeads === 1) {
      recs.push({
        clave: `sinmedia-${t}`,
        nivel: 'info',
        titulo: `Solo una campaña de ${t} tiene leads`,
        motivo: 'No hay otra con la que comparar su CPL; solo se revisa su evolución.',
      });
    }
  });

  zonas
    .filter(z => z.falta)
    .sort((a, b) => b.cantidad - a.cantidad)
    .slice(0, 5)
    .forEach(z => {
      recs.push({
        clave: `zona-${z.zona}`,
        nivel: 'info',
        titulo: `${z.zona}: faltan ${z.cantidad} ${nombreTipo(z.falta!, z.cantidad)}`,
        motivo: `${z.inversores} inversores y ${z.embargados} embargados en el período.`,
        accion: 'zonas',
      });
    });

  return recs.sort((a, b) => ORDEN[a.nivel] - ORDEN[b.nivel]);
};
