import { useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Campana, cpl, estaActiva, euros, mediaDeTipo, Recomendacion } from '@/lib/campanas';

type Accion = (c: Campana, accion: 'activar' | 'pausar' | 'presupuesto', presupuesto?: number) => Promise<boolean>;

const BORDE_TIPO = { inversores: 'border-l-blue-500', embargados: 'border-l-orange-500' };

const Presupuesto = ({ campana, onAccion }: { campana: Campana; onAccion: Accion }) => {
  const [valor, setValor] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const numero = Number((valor ?? '').replace(',', '.'));

  if (valor === null) {
    return (
      <Button size="sm" variant="outline" disabled={!campana.presupuestoEditable} onClick={() => setValor(String(campana.presupuesto))}>
        Cambiar presupuesto
      </Button>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Input inputMode="decimal" aria-label="Presupuesto diario en euros" className="h-9 w-24" value={valor} onChange={e => setValor(e.target.value)} />
      <Button
        size="sm"
        disabled={ocupado || !(numero >= 1) || numero === campana.presupuesto}
        onClick={async () => {
          setOcupado(true);
          if (await onAccion(campana, 'presupuesto', numero)) setValor(null);
          setOcupado(false);
        }}
      >
        Guardar
      </Button>
      <Button size="sm" variant="ghost" onClick={() => setValor(null)}>Cancelar</Button>
    </div>
  );
};

const Dato = ({ titulo, children, className = '' }: { titulo: string; children: React.ReactNode; className?: string }) => (
  <div>
    <dt className="text-xs text-muted-foreground">{titulo}</dt>
    <dd className={`font-semibold ${className}`}>{children}</dd>
  </div>
);

export const ListaCampanas = ({ campanas, margen, cargando, onAccion }: {
  campanas: Campana[];
  margen: number;
  cargando: boolean;
  onAccion: Accion;
}) => {
  if (cargando) return <p className="text-sm text-muted-foreground">Cargando datos de Meta...</p>;
  if (!campanas.length) return <p className="text-sm text-muted-foreground">No hay campañas que mostrar.</p>;

  const ordenadas = [...campanas].sort((a, b) => Number(estaActiva(b)) - Number(estaActiva(a)) || b.actual.gasto - a.actual.gasto);

  return (
    <div className="space-y-3">
      {ordenadas.map(c => {
        const propio = cpl(c.actual);
        const previo = cpl(c.anterior);
        const cambio = propio !== null && previo !== null ? Math.round((propio / previo - 1) * 100) : null;
        const tipo = c.tipo ? mediaDeTipo(campanas, c.tipo) : null;
        const color =
          propio !== null && tipo?.media != null && tipo.conLeads >= 2
            ? propio > tipo.media * (1 + margen / 100)
              ? 'text-destructive'
              : propio < tipo.media * (1 - margen / 100)
                ? 'text-emerald-600'
                : ''
            : '';
        return (
          <Card key={c.id} className={`border-l-4 ${c.tipo ? BORDE_TIPO[c.tipo] : ''}`}>
            <CardContent className="space-y-3 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="font-semibold">{c.nombre}</h3>
                  <p className="text-xs text-muted-foreground">{c.tipo ?? 'Sin tipo'}</p>
                </div>
                <span className={`rounded-full px-2 py-1 text-xs font-semibold ${estaActiva(c) ? 'bg-emerald-500/10 text-emerald-600' : 'bg-muted text-muted-foreground'}`}>
                  {estaActiva(c) ? 'Activa' : c.estado === 'PAUSED' ? 'Pausada' : 'Sin entrega'}
                </span>
              </div>
              <dl className="grid grid-cols-3 gap-3 text-sm sm:grid-cols-7">
                <Dato titulo="CPL" className={`text-lg ${color}`}>{propio === null ? '—' : euros(propio)}</Dato>
                <Dato titulo="Tendencia" className={cambio === null || cambio === 0 ? '' : cambio > 0 ? 'text-destructive' : 'text-emerald-600'}>
                  {cambio === null ? '—' : `${cambio > 0 ? '+' : ''}${cambio}%`}
                </Dato>
                <Dato titulo="Leads">{c.actual.leads}</Dato>
                <Dato titulo="Gasto">{euros(c.actual.gasto)}</Dato>
                <Dato titulo="Presup./día">{c.presupuesto === null ? 'Varios' : euros(c.presupuesto)}</Dato>
                <Dato titulo="CTR enlace">{c.actual.ctr === null ? '—' : `${c.actual.ctr.toFixed(2).replace('.', ',')}%`}</Dato>
                <Dato titulo="CPC enlace">{c.actual.cpc === null ? '—' : euros(c.actual.cpc)}</Dato>
              </dl>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => onAccion(c, c.estado === 'ACTIVE' ? 'pausar' : 'activar')}>
                  {c.estado === 'ACTIVE' ? 'Pausar' : 'Activar'}
                </Button>
                <Presupuesto campana={c} onAccion={onAccion} />
              </div>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
};

const NIVEL = {
  urgente: { texto: 'Urgente', borde: 'border-l-destructive', color: 'text-destructive' },
  revisar: { texto: 'Revisar', borde: 'border-l-amber-500', color: 'text-amber-600' },
  oportunidad: { texto: 'Oportunidad', borde: 'border-l-emerald-500', color: 'text-emerald-600' },
  info: { texto: 'Para saber', borde: 'border-l-muted-foreground', color: 'text-muted-foreground' },
};

export const ListaRecomendaciones = ({ recomendaciones, onAccion, onVerZonas }: {
  recomendaciones: Recomendacion[];
  onAccion: Accion;
  onVerZonas: () => void;
}) => {
  if (!recomendaciones.length) return <p className="text-sm text-muted-foreground">Sin recomendaciones en este período.</p>;
  return (
    <div className="space-y-3">
      {recomendaciones.map(r => (
        <Card key={r.clave} className={`border-l-4 ${NIVEL[r.nivel].borde}`}>
          <CardContent className="space-y-2 p-4">
            <p className={`text-xs font-semibold uppercase ${NIVEL[r.nivel].color}`}>{NIVEL[r.nivel].texto}</p>
            <h3 className="font-semibold">{r.titulo}</h3>
            <p className="text-sm text-muted-foreground">{r.motivo}</p>
            {r.accion === 'zonas' && <Button size="sm" variant="outline" onClick={onVerZonas}>Ver zonas</Button>}
            {r.campana && r.accion === 'pausar' && (
              <Button size="sm" variant="outline" onClick={() => onAccion(r.campana!, 'pausar')}>Pausar campaña</Button>
            )}
            {r.campana && r.accion === 'presupuesto' && <Presupuesto campana={r.campana} onAccion={onAccion} />}
          </CardContent>
        </Card>
      ))}
    </div>
  );
};
