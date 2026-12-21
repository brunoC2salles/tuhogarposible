import { Lead } from '@/types/crm';

// Match Embargados x Inversores (21/12/2026)
// Regra: mesma cidade (texto normalizado) e ahorros do inversor >= capital pendiente do embargado.
// Cada embargado é comparado separadamente (sem somar capitais) e aparece em todo inversor compatível.
// Os valores vêm de texto livre em `notas` (linhas "Ahorros:" e "Capital pendiente:").

const normalizar = (v: string) =>
  v
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9,\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Nome da cidade normalizado: ignora maiúsculas, acentos, pontuação, prefixo "en" e o que vem após a primeira vírgula. */
export const cidadeNormalizada = (lead: Lead): string | null => {
  const raw = lead.ciudad_interes || lead.zona_interes;
  if (!raw) return null;
  let s = normalizar(raw).split(',')[0].trim();
  s = s.replace(/^en\s+/, '').trim();
  return s.length >= 2 ? s : null;
};

const linhaDeNotas = (notas: string | undefined, rotulo: RegExp): string | null => {
  if (!notas) return null;
  const m = notas.match(rotulo);
  return m ? m[1].trim() : null;
};

// Converte um número escrito em texto ("50.000", "80 mil", "40k", "93,5", "40000") em número.
const lerNumero = (token: string): number | null => {
  const t = token.toLowerCase().replace(/€|eur(os)?/g, '').trim();
  const m = t.match(/(\d[\d.,]*)\s*(mil|k)?/);
  if (!m) return null;
  let num = m[1];
  const multiplicador = m[2] ? 1000 : 1;
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(num)) {
    num = num.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(,\d{3})+$/.test(num)) {
    num = num.replace(/,/g, '');
  } else {
    num = num.replace(',', '.');
  }
  const n = parseFloat(num) * multiplicador;
  return Number.isFinite(n) ? n : null;
};

/** Valor em euros. Faixa = ponto médio; "menos de X" = metade de X; valor < 1000 sem "mil" conta como milhares (mesma regra do valor de mercado). */
export const parseImporte = (texto: string | null): number | null => {
  if (!texto) return null;
  const t = texto.toLowerCase();
  if (/no\s+(tengo|se|sé|lo)|sin\s+ahorros|ninguno/.test(t)) return null;
  const numeros = (t.match(/\d[\d.,]*\s*(?:mil|k)?/g) || [])
    .map(lerNumero)
    .filter((n): n is number => n !== null && n > 0);
  if (numeros.length === 0) return null;
  const ajustar = (n: number) => (n < 1000 && !/mil|k/.test(t) ? n * 1000 : n);
  const vals = numeros.map(ajustar);
  if (vals.length >= 2) return (vals[0] + vals[1]) / 2;
  if (/menos de|hasta|m[aá]ximo/.test(t)) return vals[0] / 2;
  return vals[0];
};

export const ahorrosInversor = (lead: Lead): number | null =>
  parseImporte(linhaDeNotas(lead.notas, /^\s*Ahorros:\s*(.+)$/im));

export const capitalPendienteEmbargado = (lead: Lead): number | null =>
  parseImporte(linhaDeNotas(lead.notas, /^\s*Capital pendiente:\s*(.+)$/im));

export interface MatchGroup {
  inversor: Lead;
  ahorros: number;
  embargados: { lead: Lead; capital: number }[];
}

export interface MatchResult {
  groups: MatchGroup[];
  /** Leads sem dados legíveis (zona ou valor): ficam fora do match */
  ilegiveis: { inversores: number; embargados: number };
  /** Leads legíveis que não formaram par */
  semPar: { inversores: number; embargados: number };
}

export const calcularMatches = (leads: Lead[]): MatchResult => {
  const inversores = leads.filter(l => l.stage === 'inversores');
  const embargados = leads.filter(l => l.stage === 'embargados');

  const embLegiveis = embargados
    .map(lead => ({ lead, cidade: cidadeNormalizada(lead), capital: capitalPendienteEmbargado(lead) }))
    .filter((e): e is { lead: Lead; cidade: string; capital: number } => !!e.cidade && e.capital !== null);

  const invLegiveis = inversores
    .map(lead => ({ lead, cidade: cidadeNormalizada(lead), ahorros: ahorrosInversor(lead) }))
    .filter((i): i is { lead: Lead; cidade: string; ahorros: number } => !!i.cidade && i.ahorros !== null);

  const groups: MatchGroup[] = [];
  const embConPar = new Set<string>();

  invLegiveis.forEach(inv => {
    const pares = embLegiveis
      .filter(e => e.cidade === inv.cidade && inv.ahorros >= e.capital)
      .sort((a, b) => b.capital - a.capital)
      .map(e => ({ lead: e.lead, capital: e.capital }));
    if (pares.length > 0) {
      pares.forEach(p => embConPar.add(p.lead.id));
      groups.push({ inversor: inv.lead, ahorros: inv.ahorros, embargados: pares });
    }
  });

  groups.sort((a, b) => b.embargados.length - a.embargados.length || b.ahorros - a.ahorros);

  return {
    groups,
    ilegiveis: {
      inversores: inversores.length - invLegiveis.length,
      embargados: embargados.length - embLegiveis.length,
    },
    semPar: {
      inversores: invLegiveis.length - groups.length,
      embargados: embLegiveis.length - embConPar.size,
    },
  };
};

export const formatoEuros = (n: number) =>
  new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(n);
