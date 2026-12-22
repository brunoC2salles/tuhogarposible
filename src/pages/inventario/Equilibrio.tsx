import { useEffect, useMemo, useState } from 'react';
import { AdminLayout } from '@/components/admin/AdminLayout';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { CreateEditLeadModal } from '@/components/crm/CreateEditLeadModal';
import { CampanasCiudad, llamar, NuevaCampana } from '@/components/crm/CampanasCiudad';
import { ListaCampanas, ListaRecomendaciones } from '@/components/crm/AnalisisCampanas';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Campana, mediaDeTipo, recomendar } from '@/lib/campanas';
import { useLeads } from '@/hooks/useLeads';
import { supabase } from '@/integrations/supabase/client';
import { agruparPorZona, FilaZona, TipoLead } from '@/lib/equilibrio';
import { esCiudadGrande, nombreBusqueda } from '@/lib/zonas';
import { formatoEuros } from '@/lib/matchInversores';
import { Lead } from '@/types/crm';

// Las tablas nuevas todavía no están en los tipos generados.
const tabla = (nombre: string) => (supabase as any).from(nombre);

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
const falta = (t: TipoLead, n: number) => `${n === 1 ? 'Falta' : 'Faltan'} ${n} ${singular(t, n)}`;
const contar = (t: TipoLead, n: number) => `${n} ${singular(t, n)}`;
// Azul = inversores, naranja = embargados, en toda la página.
const COLOR: Record<TipoLead, { borde: string; fondo: string; texto: string; barra: string }> = {
  inversores: { borde: 'border-l-blue-500', fondo: 'bg-blue-500/10', texto: 'text-blue-600', barra: 'bg-blue-500' },
  embargados: { borde: 'border-l-orange-500', fondo: 'bg-orange-500/10', texto: 'text-orange-600', barra: 'bg-orange-500' },
};
const ESTADO: Record<Sugerencia['estado'], string> = {
  aprobada: 'Campaña aprobada, pendiente de aplicar',
  aplicada: 'Campaña aplicada',
  rechazada: 'Sugerencia descartada',
};

const Proporcion = ({ inversores, embargados }: { inversores: number; embargados: number }) => (
  <div className="space-y-1">
    <div className="flex h-2 overflow-hidden rounded-full bg-muted">
      <div className={COLOR.inversores.barra} style={{ width: `${(inversores / (inversores + embargados)) * 100}%` }} />
      <div className={COLOR.embargados.barra} style={{ width: `${(embargados / (inversores + embargados)) * 100}%` }} />
    </div>
    <div className="flex justify-between gap-2 text-xs">
      <span className={COLOR.inversores.texto}>{contar('inversores', inversores)}</span>
      <span className={COLOR.embargados.texto}>{contar('embargados', embargados)}</span>
    </div>
  </div>
);

const Municipios = ({ fila }: { fila: FilaZona }) => (
  <ul className="space-y-1 border-t pt-2 text-xs text-muted-foreground">
    {fila.municipios.map(m => (
      <li key={m.nombre} className="flex justify-between gap-2">
        <span>{m.nombre}</span>
        <span className="shrink-0">
          <span className={COLOR.inversores.texto}>{m.inversores} inv.</span>
          {' · '}
          <span className={COLOR.embargados.texto}>{m.embargados} emb.</span>
        </span>
      </li>
    ))}
  </ul>
);

const Equilibrio = () => {
  const [dias, setDias] = useState<7 | 30>(30);
  const { leads, updateLead } = useLeads({ periodDays: 30, includeDisqualified: false });
  const [ratio, setRatio] = useState(1);
  const [ratioTexto, setRatioTexto] = useState('1');
  const [fase2, setFase2] = useState(false);
  const [campanas, setCampanas] = useState<Campana[]>([]);
  const [periodoMeta, setPeriodoMeta] = useState<{ desde: string; hasta: string } | null>(null);
  const [cargandoMeta, setCargandoMeta] = useState(true);
  const [errorMeta, setErrorMeta] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [margen, setMargen] = useState(20);
  const [margenTexto, setMargenTexto] = useState('20');
  const [pestana, setPestana] = useState('campanas');
  const [sugerencias, setSugerencias] = useState<Sugerencia[]>([]);
  const [presupuestos, setPresupuestos] = useState<Record<string, string>>({});
  const [editando, setEditando] = useState<Lead | null>(null);
  const [abierta, setAbierta] = useState<string | null>(null);
  const [verSinZona, setVerSinZona] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nueva, setNueva] = useState<NuevaCampana | null>(null);
  const [sugerenciaEnCurso, setSugerenciaEnCurso] = useState<string | null>(null);

  const cargarSugerencias = async () => {
    const { data, error } = await tabla('equilibrio_sugerencias').select('*').order('created_at', { ascending: false });
    if (error) setError('No se pudieron cargar las sugerencias.');
    else setSugerencias(data || []);
  };

  const cargarMeta = async (d: 7 | 30) => {
    setCargandoMeta(true);
    setErrorMeta(null);
    try {
      const data = await llamar({ accion: 'analisis', dias: d });
      setCampanas(data.campanas);
      setPeriodoMeta({ desde: data.desde, hasta: data.hasta });
    } catch (e) {
      setCampanas([]);
      setPeriodoMeta(null);
      setErrorMeta((e as Error).message);
    } finally {
      setCargandoMeta(false);
    }
  };

  useEffect(() => { cargarMeta(dias); }, [dias]);

  useEffect(() => {
    tabla('equilibrio_config').select('*').eq('id', 1).single().then(({ data, error }: any) => {
      if (error) return setError('No se pudo cargar la configuración.');
      setRatio(Number(data.inversores_por_embargado));
      setRatioTexto(String(data.inversores_por_embargado).replace('.', ','));
      setFase2(data.fase2_activa);
      setMargen(Number(data.margen_cpl));
      setMargenTexto(String(data.margen_cpl));
    });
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

  const guardarMargen = async () => {
    const n = Number(margenTexto.replace(',', '.'));
    if (!(n > 0)) return setMargenTexto(String(margen));
    if (n !== margen && (await guardarConfig({ margen_cpl: n }))) setMargen(n);
  };

  const accionCampana = async (c: Campana, accion: 'activar' | 'pausar' | 'presupuesto', presupuesto?: number) => {
    const pregunta =
      accion === 'presupuesto'
        ? `Cambiar el presupuesto de "${c.nombre}" de ${euros2(c.presupuesto ?? 0)} a ${euros2(presupuesto!)} por día. ¿Continuar?`
        : accion === 'activar'
          ? `Activar "${c.nombre}" empieza a gastar en Meta. ¿Continuar?`
          : `¿Pausar "${c.nombre}"?`;
    if (!window.confirm(pregunta)) return false;
    setErrorMeta(null);
    try {
      await llamar({ accion, id: c.id, presupuesto });
      await cargarMeta(dias);
      return true;
    } catch (e) {
      setErrorMeta((e as Error).message);
      return false;
    }
  };

  const leadsPeriodo = useMemo(() => {
    const desde = haceDias(dias).getTime();
    return leads.filter(l => new Date(l.created_at).getTime() >= desde);
  }, [leads, dias]);

  const { filas, sinZona } = useMemo(() => agruparPorZona(leadsPeriodo, ratio), [leadsPeriodo, ratio]);
  const total = (t: TipoLead) => leadsPeriodo.filter(l => l.stage === t).length;

  const recomendaciones = recomendar(
    campanas,
    margen,
    filas,
    { inversores: total('inversores'), embargados: total('embargados') },
    ratio,
  );
  const dia = (f: string) => f.split('-').reverse().join('/');

  // Una zona ya decidida no se vuelve a sugerir durante 7 días (o mientras esté aprobada sin aplicar).
  const decisionDe = (f: FilaZona) =>
    sugerencias.find(
      s =>
        s.ciudad === f.zona &&
        s.tipo_falta === f.falta &&
        (s.estado === 'aprobada' || new Date(s.created_at) > haceDias(7)),
    );
  const aprobadas = sugerencias.filter(s => s.estado === 'aprobada');
  const bloque = (t: TipoLead) => filas.filter(f => f.falta === t).sort((a, b) => b.cantidad - a.cantidad);
  const equilibradas = filas.filter(f => !f.falta);

  const botonMunicipios = (f: FilaZona) => (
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
  );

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
          <h1 className="text-3xl font-bold">Análisis de campañas</h1>
          <p className="text-muted-foreground mt-1">Rendimiento en Meta y equilibrio entre inversores y embargados</p>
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
            <Label htmlFor="margen" className="text-sm text-muted-foreground">Margen de CPL (%):</Label>
            <Input
              id="margen"
              inputMode="decimal"
              className="h-8 w-20"
              value={margenTexto}
              onChange={e => setMargenTexto(e.target.value)}
              onBlur={guardarMargen}
              onKeyDown={e => e.key === 'Enter' && guardarMargen()}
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
            <Label htmlFor="fase2" className="text-sm">Crear campañas por zona (fase 2)</Label>
          </div>
        </div>

        {error && <p className="text-sm text-destructive">{error}</p>}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {TIPOS.map(t => {
            const g = mediaDeTipo(campanas, t);
            return (
              <Card key={t} className={`border-l-4 ${COLOR[t].borde}`}>
                <CardHeader className="pb-2">
                  <CardTitle className={`text-sm font-medium ${COLOR[t].texto}`}>{NOMBRE[t]}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-1">
                  <div className="text-2xl font-bold">{total(t)} leads en el CRM</div>
                  <p className="text-sm text-muted-foreground">
                    {errorMeta || cargandoMeta
                      ? 'Meta: sin datos todavía'
                      : `Meta: ${euros2(g.gasto)} · ${g.leads} leads · ${g.media !== null ? `CPL ${euros2(g.media)}` : 'sin CPL'}`}
                  </p>
                </CardContent>
              </Card>
            );
          })}
        </div>
        {periodoMeta && (
          <p className="text-xs text-muted-foreground">
            Datos de Meta del {dia(periodoMeta.desde)} al {dia(periodoMeta.hasta)}. Los leads del CRM incluyen hoy.
          </p>
        )}
        {errorMeta && <p className="text-sm text-destructive">{errorMeta}</p>}
        {aviso && <p className="text-sm">{aviso}</p>}

        <Tabs value={pestana} onValueChange={setPestana}>
          <TabsList className="flex h-auto w-full flex-wrap justify-start sm:inline-flex sm:w-auto">
            <TabsTrigger value="campanas">Campañas</TabsTrigger>
            <TabsTrigger value="recomendaciones">Recomendaciones ({recomendaciones.length})</TabsTrigger>
            <TabsTrigger value="zonas">Zonas</TabsTrigger>
          </TabsList>

          <TabsContent value="campanas" className="space-y-3">
            {fase2 && (
              <Button size="sm" onClick={() => setNueva({ tipo: 'embargados', ambito: 'region', lugar: '', presupuesto: '' })}>
                Nueva campaña por zona
              </Button>
            )}
            <ListaCampanas campanas={campanas} margen={margen} cargando={cargandoMeta} onAccion={accionCampana} />
          </TabsContent>

          <TabsContent value="recomendaciones">
            <ListaRecomendaciones
              recomendaciones={recomendaciones}
              onAccion={accionCampana}
              onVerZonas={() => setPestana('zonas')}
            />
          </TabsContent>

          <TabsContent value="zonas" className="space-y-6">
        {fase2 && (
          <p className="text-sm text-muted-foreground">
            Aprobar solo guarda tu decisión. La campaña se crea, en pausa, con el botón «Crear campaña».
          </p>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          {TIPOS.map(t => {
            const lista = bloque(t);
            const suma = lista.reduce((a, f) => a + f.cantidad, 0);
            return (
              <section key={t} className="space-y-3">
                <div className={`rounded-lg p-3 ${COLOR[t].fondo}`}>
                  <h2 className={`text-lg font-bold ${COLOR[t].texto}`}>Faltan {t}</h2>
                  <p className="text-sm text-muted-foreground">
                    {lista.length === 0
                      ? 'Ninguna zona.'
                      : `${suma} ${singular(t, suma)} en ${lista.length} ${lista.length === 1 ? 'zona' : 'zonas'}`}
                  </p>
                </div>
                {lista.map(f => {
                  const decision = decisionDe(f);
                  return (
                    <Card key={f.zona} className={`border-l-4 ${COLOR[t].borde}`}>
                      <CardContent className="space-y-3 p-4">
                        <div className="flex items-start justify-between gap-3">
                          <h3 className="font-semibold">{f.zona}</h3>
                          <span className={`shrink-0 rounded-full px-2 py-1 text-xs font-semibold ${COLOR[t].fondo} ${COLOR[t].texto}`}>
                            {falta(t, f.cantidad)}
                          </span>
                        </div>
                        <Proporcion inversores={f.inversores} embargados={f.embargados} />
                        {fase2 &&
                          (decision ? (
                            <p className="text-xs text-muted-foreground">{ESTADO[decision.estado]}</p>
                          ) : (
                            <div className="flex flex-wrap items-center gap-2">
                              <Input
                                inputMode="decimal"
                                placeholder="€ por día"
                                aria-label={`Presupuesto diario para ${f.zona}`}
                                className="h-8 w-28"
                                value={presupuestos[f.zona] || ''}
                                onChange={e => setPresupuestos(p => ({ ...p, [f.zona]: e.target.value }))}
                              />
                              <Button size="sm" onClick={() => decidir(f, 'aprobada')}>Aprobar</Button>
                              <Button size="sm" variant="ghost" onClick={() => decidir(f, 'rechazada')}>Descartar</Button>
                            </div>
                          ))}
                        {botonMunicipios(f)}
                        {abierta === f.zona && <Municipios fila={f} />}
                      </CardContent>
                    </Card>
                  );
                })}
              </section>
            );
          })}
        </div>

        {equilibradas.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-lg font-bold text-emerald-600">Equilibradas ({equilibradas.length})</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 items-start">
              {equilibradas.map(f => (
                <Card key={f.zona} className="border-l-4 border-l-emerald-500">
                  <CardContent className="space-y-2 p-4">
                    <h3 className="font-semibold">{f.zona}</h3>
                    <Proporcion inversores={f.inversores} embargados={f.embargados} />
                    {botonMunicipios(f)}
                    {abierta === f.zona && <Municipios fila={f} />}
                  </CardContent>
                </Card>
              ))}
            </div>
          </section>
        )}

        {fase2 && aprobadas.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle>Aprobadas, pendientes de aplicar</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {aprobadas.map(s => (
                <div key={s.id} className={`flex flex-wrap items-center gap-2 rounded-lg border border-l-4 p-3 text-sm ${COLOR[s.tipo_falta].borde}`}>
                  <span className="flex-1 min-w-[220px]">
                    <strong>{s.ciudad}:</strong>{' '}
                    <span className={COLOR[s.tipo_falta].texto}>
                      captar {s.cantidad_falta} {singular(s.tipo_falta, s.cantidad_falta)}
                    </span>
                    , {formatoEuros(Number(s.presupuesto_dia))} por día
                  </span>
                  <Button
                    size="sm"
                    disabled={!periodoMeta}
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
            </CardContent>
          </Card>
        )}

        {sinZona.length > 0 && (
          <div className="space-y-3 border-t pt-4">
            <Button variant="outline" size="sm" aria-expanded={verSinZona} onClick={() => setVerSinZona(v => !v)}>
              {verSinZona ? 'Ocultar' : 'Mostrar'} leads sin zona ({sinZona.length})
              {verSinZona ? <ChevronUp className="ml-1 h-4 w-4" /> : <ChevronDown className="ml-1 h-4 w-4" />}
            </Button>
            {verSinZona && (
              <>
                <p className="text-sm text-muted-foreground">No cuentan en las zonas. Toca un lead para corregir su ciudad.</p>
                <div className="flex flex-wrap gap-2">
                  {sinZona.map(l => (
                    <Button key={l.id} size="sm" variant="outline" onClick={() => setEditando(l)}>
                      <span className={`mr-2 h-2 w-2 rounded-full ${COLOR[l.stage as TipoLead].barra}`} />
                      {l.nombre_completo} ({NOMBRE[l.stage as TipoLead].slice(0, 3)}.)
                    </Button>
                  ))}
                </div>
              </>
            )}
          </div>
        )}
          </TabsContent>
        </Tabs>
      </div>

      <CampanasCiudad
        nueva={nueva}
        setNueva={n => {
          if (!n) setSugerenciaEnCurso(null);
          setNueva(n);
        }}
        onCreada={nombre => {
          if (sugerenciaEnCurso) marcarAplicada(sugerenciaEnCurso);
          setAviso(`Creada en pausa: ${nombre}`);
          cargarMeta(dias);
        }}
      />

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
