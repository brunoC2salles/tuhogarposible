import { Fragment, useEffect, useMemo, useState } from 'react';
import { AdminLayout } from '@/components/admin/AdminLayout';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { CreateEditLeadModal } from '@/components/crm/CreateEditLeadModal';
import { CampanasCiudad, NuevaCampana } from '@/components/crm/CampanasCiudad';
import { useLeads } from '@/hooks/useLeads';
import { supabase } from '@/integrations/supabase/client';
import { agruparPorZona, FilaZona, TipoLead } from '@/lib/equilibrio';
import { esCiudadGrande, nombreBusqueda } from '@/lib/zonas';
import { formatoEuros } from '@/lib/matchInversores';
import { Lead } from '@/types/crm';

// Las tablas nuevas todavía no están en los tipos generados.
const tabla = (nombre: string) => (supabase as any).from(nombre);

interface Gasto { fecha: string; tipo: TipoLead; gasto: number; leads: number }
interface Sugerencia {
  id: string;
  ciudad: string;
  tipo_falta: TipoLead;
  cantidad_falta: number;
  presupuesto_dia: number | null;
  estado: 'aprobada' | 'rechazada' | 'aplicada';
  created_at: string;
}

const TIPOS: TipoLead[] = ['inversores', 'embargados'];
const NOMBRE: Record<TipoLead, string> = { inversores: 'Inversores', embargados: 'Embargados' };
const singular = (t: TipoLead, n: number) => (n === 1 ? t.slice(0, -1).replace(/e$/, '') : t);
const haceDias = (dias: number) => new Date(Date.now() - dias * 864e5);
const euros2 = (n: number) => new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(n);
const textoBalance = (f: FilaZona) =>
  f.falta ? `Faltan ${f.cantidad} ${singular(f.falta, f.cantidad)}` : 'Equilibrado';

const Equilibrio = () => {
  const [dias, setDias] = useState<7 | 30>(30);
  const { leads, updateLead } = useLeads({ periodDays: 30, includeDisqualified: false });
  const [ratio, setRatio] = useState(1);
  const [ratioTexto, setRatioTexto] = useState('1');
  const [fase2, setFase2] = useState(false);
  const [gastos, setGastos] = useState<Gasto[]>([]);
  const [sugerencias, setSugerencias] = useState<Sugerencia[]>([]);
  const [presupuestos, setPresupuestos] = useState<Record<string, string>>({});
  const [editando, setEditando] = useState<Lead | null>(null);
  const [abierta, setAbierta] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nueva, setNueva] = useState<NuevaCampana | null>(null);
  const [metaConfigurado, setMetaConfigurado] = useState(false);
  const [sugerenciaEnCurso, setSugerenciaEnCurso] = useState<string | null>(null);

  const cargarSugerencias = async () => {
    const { data, error } = await tabla('equilibrio_sugerencias').select('*').order('created_at', { ascending: false });
    if (error) setError('No se pudieron cargar las sugerencias.');
    else setSugerencias(data || []);
  };

  const cargarGastos = async () => {
    const { data, error } = await tabla('meta_gasto_diario')
      .select('fecha, tipo, gasto, leads')
      .gte('fecha', haceDias(30).toISOString().slice(0, 10));
    if (error) setError('No se pudo cargar el gasto de Meta.');
    else setGastos(data || []);
  };

  useEffect(() => {
    tabla('equilibrio_config').select('*').eq('id', 1).single().then(({ data, error }: any) => {
      if (error) return setError('No se pudo cargar la configuración.');
      setRatio(Number(data.inversores_por_embargado));
      setRatioTexto(String(data.inversores_por_embargado).replace('.', ','));
      setFase2(data.fase2_activa);
    });
    cargarGastos();
    cargarSugerencias();
  }, []);

  const guardarConfig = async (cambios: Record<string, unknown>) => {
    setError(null);
    const { error } = await tabla('equilibrio_config')
      .update({ ...cambios, updated_at: new Date().toISOString() })
      .eq('id', 1);
    if (error) setError('No se pudo guardar la configuración.');
    return !error;
  };

  const guardarRatio = async () => {
    const n = Number(ratioTexto.replace(',', '.'));
    if (!(n > 0)) return setRatioTexto(String(ratio).replace('.', ','));
    if (n !== ratio && (await guardarConfig({ inversores_por_embargado: n }))) setRatio(n);
  };

  const leadsPeriodo = useMemo(() => {
    const desde = haceDias(dias).getTime();
    return leads.filter(l => new Date(l.created_at).getTime() >= desde);
  }, [leads, dias]);

  const { filas, sinZona } = useMemo(() => agruparPorZona(leadsPeriodo, ratio), [leadsPeriodo, ratio]);
  const total = (t: TipoLead) => leadsPeriodo.filter(l => l.stage === t).length;

  const desdeGasto = haceDias(dias).toISOString().slice(0, 10);
  const gastoDe = (t: TipoLead) =>
    gastos
      .filter(g => g.tipo === t && g.fecha >= desdeGasto)
      .reduce((a, g) => ({ gasto: a.gasto + Number(g.gasto), leads: a.leads + g.leads }), { gasto: 0, leads: 0 });
  const ultimaFecha = gastos.reduce((m, g) => (g.fecha > m ? g.fecha : m), '');

  // Una zona ya decidida no se vuelve a sugerir durante 7 días (o mientras esté aprobada sin aplicar).
  const decidida = (f: FilaZona) =>
    sugerencias.some(
      s =>
        s.ciudad === f.zona &&
        s.tipo_falta === f.falta &&
        (s.estado === 'aprobada' || new Date(s.created_at) > haceDias(7)),
    );
  const pendientes = filas.filter(f => f.falta && !decidida(f));
  const aprobadas = sugerencias.filter(s => s.estado === 'aprobada');

  const decidir = async (f: FilaZona, estado: 'aprobada' | 'rechazada') => {
    setError(null);
    const presupuesto = Number((presupuestos[f.zona] || '').replace(',', '.'));
    if (estado === 'aprobada' && !(presupuesto > 0)) return setError(`Indica el presupuesto diario para ${f.zona}.`);
    const { error } = await tabla('equilibrio_sugerencias').insert({
      ciudad: f.zona,
      tipo_falta: f.falta,
      cantidad_falta: f.cantidad,
      periodo_dias: dias,
      presupuesto_dia: estado === 'aprobada' ? presupuesto : null,
      estado,
    });
    if (error) return setError('No se pudo guardar la decisión.');
    cargarSugerencias();
  };

  const anular = async (id: string) => {
    const { error } = await tabla('equilibrio_sugerencias').delete().eq('id', id);
    if (error) return setError('No se pudo anular.');
    cargarSugerencias();
  };

  const marcarAplicada = async (id: string) => {
    const { error } = await tabla('equilibrio_sugerencias').update({ estado: 'aplicada' }).eq('id', id);
    if (error) return setError('No se pudo guardar el cambio.');
    cargarSugerencias();
  };

  return (
    <AdminLayout>
      <div className="container mx-auto px-4 py-6 space-y-6">
        <div>
          <h1 className="text-3xl font-bold">Equilibrio por zona</h1>
          <p className="text-muted-foreground mt-1">Inversores y embargados cualificados</p>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <div className="flex gap-2">
            {([7, 30] as const).map(d => (
              <Button key={d} size="sm" variant={dias === d ? 'default' : 'outline'} onClick={() => setDias(d)}>
                Últimos {d} días
              </Button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <Label htmlFor="ratio" className="text-sm text-muted-foreground">Inversores por embargado:</Label>
            <Input
              id="ratio"
              inputMode="decimal"
              className="h-8 w-20"
              value={ratioTexto}
              onChange={e => setRatioTexto(e.target.value)}
              onBlur={guardarRatio}
              onKeyDown={e => e.key === 'Enter' && guardarRatio()}
            />
          </div>
          <div className="flex items-center gap-2">
            <Switch
              id="fase2"
              checked={fase2}
              onCheckedChange={async v => {
                if (await guardarConfig({ fase2_activa: v })) setFase2(v);
              }}
            />
            <Label htmlFor="fase2" className="text-sm">Sugerencias de campaña (fase 2)</Label>
          </div>
        </div>

        {error && <p className="text-sm text-destructive">{error}</p>}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {TIPOS.map(t => {
            const g = gastoDe(t);
            return (
              <Card key={t}>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-medium">{NOMBRE[t]}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-1">
                  <div className="text-2xl font-bold">{total(t)} leads en el CRM</div>
                  <p className="text-sm text-muted-foreground">
                    Meta: {euros2(g.gasto)} · {g.leads} leads · {g.leads ? `${euros2(g.gasto / g.leads)} por lead` : 'sin coste por lead'}
                  </p>
                </CardContent>
              </Card>
            );
          })}
        </div>
        <p className="text-xs text-muted-foreground">
          Gasto total por tipo de campaña, no por ciudad.
          {ultimaFecha && ` Datos de Meta hasta el ${ultimaFecha.split('-').reverse().join('/')}.`}
        </p>

        {fase2 && (
          <Card>
            <CardHeader>
              <CardTitle>Sugerencias</CardTitle>
              <p className="text-sm text-muted-foreground">
                Aprobar solo guarda tu decisión. La campaña se crea, en pausa, con el botón «Crear campaña».
              </p>
            </CardHeader>
            <CardContent className="space-y-3">
              {pendientes.length === 0 && <p className="text-sm text-muted-foreground">No hay sugerencias pendientes.</p>}
              {pendientes.map(f => (
                <div key={f.zona} className="flex flex-wrap items-center gap-2 rounded-lg border p-3">
                  <p className="flex-1 min-w-[220px] text-sm">
                    <strong>{f.zona}:</strong> captar {f.cantidad} {singular(f.falta!, f.cantidad)} con una campaña
                    segmentada en esta zona.
                  </p>
                  <Input
                    inputMode="decimal"
                    placeholder="€ por día"
                    className="h-8 w-28"
                    value={presupuestos[f.zona] || ''}
                    onChange={e => setPresupuestos(p => ({ ...p, [f.zona]: e.target.value }))}
                  />
                  <Button size="sm" onClick={() => decidir(f, 'aprobada')}>Aprobar</Button>
                  <Button size="sm" variant="outline" onClick={() => decidir(f, 'rechazada')}>Descartar</Button>
                </div>
              ))}
              {aprobadas.length > 0 && (
                <div className="space-y-2 pt-3">
                  <p className="text-sm font-semibold">Aprobadas, pendientes de aplicar</p>
                  {aprobadas.map(s => (
                    <div key={s.id} className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/40 p-3 text-sm">
                      <span className="flex-1 min-w-[220px]">
                        {s.ciudad}: {s.cantidad_falta} {singular(s.tipo_falta, s.cantidad_falta)},{' '}
                        {formatoEuros(Number(s.presupuesto_dia))} por día
                      </span>
                      <Button
                        size="sm"
                        disabled={!metaConfigurado}
                        onClick={() => {
                          setSugerenciaEnCurso(s.id);
                          setNueva({ tipo: s.tipo_falta, ambito: esCiudadGrande(s.ciudad) ? 'city' : 'region', lugar: nombreBusqueda(s.ciudad), presupuesto: String(s.presupuesto_dia ?? '') });
                        }}
                      >
                        Crear campaña
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => marcarAplicada(s.id)}>Marcar aplicada</Button>
                      <Button size="sm" variant="ghost" onClick={() => anular(s.id)}>Anular</Button>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {fase2 && (
          <CampanasCiudad
            nueva={nueva}
            setNueva={n => {
              if (!n) setSugerenciaEnCurso(null);
              setNueva(n);
            }}
            onConfigurado={setMetaConfigurado}
            onCreada={() => sugerenciaEnCurso && marcarAplicada(sugerenciaEnCurso)}
            onSincronizado={cargarGastos}
          />
        )}

        <Card>
          <CardHeader>
            <CardTitle>Zonas ({filas.length})</CardTitle>
            <p className="text-sm text-muted-foreground">Toca una zona para ver los municipios.</p>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Zona</TableHead>
                  <TableHead className="text-right">Inversores</TableHead>
                  <TableHead className="text-right">Embargados</TableHead>
                  <TableHead>Situación</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filas.map(f => (
                  <Fragment key={f.zona}>
                    <TableRow className="cursor-pointer" onClick={() => setAbierta(abierta === f.zona ? null : f.zona)}>
                      <TableCell className="font-medium">{f.zona}</TableCell>
                      <TableCell className="text-right">{f.inversores}</TableCell>
                      <TableCell className="text-right">{f.embargados}</TableCell>
                      <TableCell className={f.falta ? 'text-orange-600' : 'text-emerald-600'}>{textoBalance(f)}</TableCell>
                    </TableRow>
                    {abierta === f.zona &&
                      f.municipios.map(m => (
                        <TableRow key={m.nombre} className="bg-muted/40 text-muted-foreground">
                          <TableCell className="pl-8">{m.nombre}</TableCell>
                          <TableCell className="text-right">{m.inversores}</TableCell>
                          <TableCell className="text-right">{m.embargados}</TableCell>
                          <TableCell />
                        </TableRow>
                      ))}
                  </Fragment>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        {sinZona.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle>Sin zona identificada ({sinZona.length})</CardTitle>
              <p className="text-sm text-muted-foreground">No cuentan en la tabla. Toca un lead para corregir su ciudad.</p>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              {sinZona.map(l => (
                <Button key={l.id} size="sm" variant="outline" onClick={() => setEditando(l)}>
                  {l.nombre_completo} ({NOMBRE[l.stage as TipoLead].slice(0, 3)}.)
                </Button>
              ))}
            </CardContent>
          </Card>
        )}
      </div>

      <CreateEditLeadModal
        open={editando !== null}
        onClose={() => setEditando(null)}
        lead={editando}
        onSave={async data => {
          if (editando) await updateLead(editando.id, data);
          setEditando(null);
        }}
      />
    </AdminLayout>
  );
};

export default Equilibrio;
