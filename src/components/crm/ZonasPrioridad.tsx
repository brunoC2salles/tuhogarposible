import { useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { BASE_NOMBRE } from '@/components/crm/CampanasCiudad';
import { Campana, campanaDeZona, estaActiva } from '@/lib/campanas';
import { FilaZona, TipoLead } from '@/lib/equilibrio';
import { nombreBusqueda } from '@/lib/zonas';

const COLOR: Record<TipoLead, { fondo: string; texto: string; barra: string }> = {
  inversores: { fondo: 'bg-blue-500/10', texto: 'text-blue-600', barra: 'bg-blue-500' },
  embargados: { fondo: 'bg-orange-500/10', texto: 'text-orange-600', barra: 'bg-orange-500' },
};
const contar = (t: TipoLead, n: number) => `${n} ${n === 1 ? (t === 'inversores' ? 'inversor' : 'embargado') : t}`;

// Parejas por cantidad de leads; no son matches confirmados.
export const parejasDe = (f: { inversores: number; embargados: number }, ratio: number) =>
  Math.min(f.embargados, Math.floor(f.inversores / ratio + 1e-9));
export const sinPareja = (f: { inversores: number; embargados: number }, ratio: number) => {
  const p = parejasDe(f, ratio);
  return { embargados: f.embargados - p, inversores: Math.max(0, f.inversores - Math.ceil(p * ratio - 1e-9)) };
};

interface Props {
  filas: FilaZona[];
  ratio: number;
  campanas: Campana[];
  metaListo: boolean;
  fase2: boolean;
  onActivarFase2: () => void;
  onCrear: (zona: string, tipo: TipoLead) => void;
  onActivar: (c: Campana) => void;
}

export const ZonasPrioridad = ({ filas, ratio, campanas, metaListo, fase2, onActivarFase2, onCrear, onActivar }: Props) => {
  const [abierta, setAbierta] = useState<string | null>(null);
  const maximo = Math.max(1, ...filas.flatMap(f => [f.inversores, f.embargados]));
  const total = filas.reduce(
    (a, f) => {
      const s = sinPareja(f, ratio);
      return { parejas: a.parejas + parejasDe(f, ratio), inv: a.inv + s.inversores, emb: a.emb + s.embargados };
    },
    { parejas: 0, inv: 0, emb: 0 },
  );
  // Primero donde más gente espera pareja
  const ordenadas = [...filas].sort((a, b) => {
    const peso = (f: FilaZona) => (f.falta ? sinPareja(f, ratio)[f.falta === 'inversores' ? 'embargados' : 'inversores'] : 0);
    return peso(b) - peso(a) || b.inversores + b.embargados - (a.inversores + a.embargados);
  });

  const accion = (zona: string, tipo: TipoLead) => {
    const lugar = nombreBusqueda(zona);
    const existente = campanaDeZona(campanas, tipo, lugar);
    if (existente && estaActiva(existente)) {
      return <p className="text-xs text-muted-foreground">Ya está activa: «{existente.nombre}».</p>;
    }
    if (existente) {
      return (
        <div className="space-y-1">
          <Button className="h-auto w-full whitespace-normal py-2" onClick={() => onActivar(existente)}>
            Reactivar campaña de {tipo}
          </Button>
          <p className="text-xs text-muted-foreground">Ya existe: «{existente.nombre}».</p>
        </div>
      );
    }
    return (
      <div className="space-y-1">
        <Button className="h-auto w-full whitespace-normal py-2" disabled={!fase2 || !metaListo} onClick={() => onCrear(zona, tipo)}>
          Crear campaña de {tipo}
        </Button>
        <p className="text-xs text-muted-foreground">
          Duplica «{BASE_NOMBRE[tipo]}» solo para {lugar}.
          {zona.includes('(resto)') && ' Alcanza toda la comunidad, también sus grandes ciudades.'}
        </p>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="rounded-lg bg-muted p-3">
        <p className="text-sm">Parejas posibles: <span className="text-2xl font-bold">{total.parejas}</span></p>
        <p className="text-sm">
          <span className={COLOR.embargados.texto}>Sin pareja: {contar('embargados', total.emb)}</span>
          {' y '}
          <span className={COLOR.inversores.texto}>{contar('inversores', total.inv)}</span>
        </p>
        <p className="mt-1 text-xs text-muted-foreground">Calculado por cantidad de leads en cada zona, no son matches confirmados.</p>
      </div>

      {!fase2 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
          <span>Para crear campañas, activa la fase 2.</span>
          <Button size="sm" onClick={onActivarFase2}>Activar fase 2</Button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3 items-start">
        {ordenadas.map(f => {
          const s = sinPareja(f, ratio);
          return (
            <Card key={f.zona}>
              <CardContent className="space-y-3 p-4">
                <h3 className="font-semibold">{f.zona}</h3>
                <div className="space-y-1">
                  {(['inversores', 'embargados'] as const).map(t => (
                    <div key={t} className="flex items-center gap-2 text-xs">
                      <span className="w-20 text-muted-foreground">{t === 'inversores' ? 'Inversores' : 'Embargados'}</span>
                      <span className="flex-1">
                        <span className={`block h-2 rounded-full ${COLOR[t].barra}`} style={{ width: `${(f[t] / maximo) * 100}%` }} />
                      </span>
                      <span className="w-7 text-right font-semibold">{f[t]}</span>
                    </div>
                  ))}
                </div>
                {f.falta ? (
                  <div className={`rounded-lg p-2 ${COLOR[f.falta].fondo} ${COLOR[f.falta].texto}`}>
                    <p className="text-sm font-semibold">Priorizar {f.falta}</p>
                    <p className="text-xs">
                      {f.falta === 'inversores' ? contar('embargados', s.embargados) : contar('inversores', s.inversores)} sin pareja
                    </p>
                  </div>
                ) : (
                  <div className="rounded-lg bg-emerald-500/10 p-2 text-emerald-600">
                    <p className="text-sm font-semibold">Equilibrada: captar ambos</p>
                  </div>
                )}
                {f.falta ? accion(f.zona, f.falta) : <>{accion(f.zona, 'inversores')}{accion(f.zona, 'embargados')}</>}
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-xs text-muted-foreground"
                  aria-expanded={abierta === f.zona}
                  onClick={() => setAbierta(abierta === f.zona ? null : f.zona)}
                >
                  Municipios ({f.municipios.length})
                  {abierta === f.zona ? <ChevronUp className="ml-1 h-3 w-3" /> : <ChevronDown className="ml-1 h-3 w-3" />}
                </Button>
                {abierta === f.zona && (
                  <ul className="space-y-1 border-t pt-2 text-xs text-muted-foreground">
                    {f.municipios.map(m => (
                      <li key={m.nombre} className="flex justify-between gap-2">
                        <span>{m.nombre}</span>
                        <span className="shrink-0">{m.inversores} inv. · {m.embargados} emb.</span>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
};
