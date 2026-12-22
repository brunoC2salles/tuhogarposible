import { useEffect, useMemo, useState } from 'react';
import { AdminLayout } from '@/components/admin/AdminLayout';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { CreateEditLeadModal } from '@/components/crm/CreateEditLeadModal';
import { CampanasCiudad, Formulario, llamar, NuevaCampana } from '@/components/crm/CampanasCiudad';
import { ZonasPrioridad } from '@/components/crm/ZonasPrioridad';
import { ListaCampanas, ListaRecomendaciones } from '@/components/crm/AnalisisCampanas';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Campana, mediaDeTipo, recomendar } from '@/lib/campanas';
import { useLeads } from '@/hooks/useLeads';
import { supabase } from '@/integrations/supabase/client';
import { agruparPorZona, TipoLead } from '@/lib/equilibrio';
import { esCiudadGrande, nombreBusqueda } from '@/lib/zonas';
import { Lead } from '@/types/crm';

// Las tablas nuevas todavía no están en los tipos generados.
const tabla = (nombre: string) => (supabase as any).from(nombre);

const TIPOS: TipoLead[] = ['inversores', 'embargados'];
const NOMBRE: Record<TipoLead, string> = { inversores: 'Inversores', embargados: 'Embargados' };
const haceDias = (dias: number) => new Date(Date.now() - dias * 864e5);
const euros2 = (n: number) => new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(n);
const COLOR: Record<TipoLead, { borde: string; texto: string; barra: string }> = {
  inversores: { borde: 'border-l-blue-500', texto: 'text-blue-600', barra: 'bg-blue-500' },
  embargados: { borde: 'border-l-orange-500', texto: 'text-orange-600', barra: 'bg-orange-500' },
};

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
  const [pestana, setPestana] = useState('zonas');
  const [editando, setEditando] = useState<Lead | null>(null);
  const [verSinZona, setVerSinZona] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nueva, setNueva] = useState<NuevaCampana | null>(null);
  const [formularios, setFormularios] = useState<Record<TipoLead, Formulario> | null>(null);
  const [ajustes, setAjustes] = useState(false);
  const [soloActivos, setSoloActivos] = useState(false);
  const [activos, setActivos] = useState<Set<string> | null>(null);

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
    llamar({ accion: 'formularios' }).then(setFormularios).catch((e: Error) =>
      setFormularios({ inversores: { sms: null, detalle: e.message }, embargados: { sms: null, detalle: e.message } }),
    );
  }, []);

  useEffect(() => {
    tabla('equilibrio_config').select('*').eq('id', 1).single().then(({ data, error }: any) => {
      if (error) return setError('No se pudo cargar la configuración.');
      setRatio(Number(data.inversores_por_embargado));
      setRatioTexto(String(data.inversores_por_embargado).replace('.', ','));
      setFase2(data.fase2_activa);
      setMargen(Number(data.margen_cpl));
      setMargenTexto(String(data.margen_cpl));
    });
  }, []);

  useEffect(() => {
    tabla('leads_activos').select('lead_id').then(({ data, error }: any) => {
      if (error) return setError('No se pudieron cargar los leads activos.');
      setActivos(new Set(data.map((f: { lead_id: string }) => f.lead_id)));
    });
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

  // En "activos", los embargados cuentan todos, sin período; los inversores siguen igual.
  const leadsPeriodo = useMemo(() => {
    const desde = haceDias(dias).getTime();
    const enPeriodo = (l: (typeof leads)[number]) => new Date(l.created_at).getTime() >= desde;
    return leads.filter(l => (soloActivos && l.stage === 'embargados' ? !!activos?.has(l.id) : enPeriodo(l)));
  }, [leads, dias, soloActivos, activos]);

  const { filas, sinZona } = useMemo(() => agruparPorZona(leadsPeriodo, ratio), [leadsPeriodo, ratio]);
  const total = (t: TipoLead) => leadsPeriodo.filter(l => l.stage === t).length;

  const recomendaciones = recomendar(
    campanas.filter(c => c.visible),
    margen,
    filas,
    { inversores: total('inversores'), embargados: total('embargados') },
    ratio,
  );
  const dia = (f: string) => f.split('-').reverse().join('/');

  const abrirCampana = (zona: string, tipo: TipoLead) => {
    const lugar = nombreBusqueda(zona);
    const base = campanas.find(c => c.esBase && c.tipo === tipo);
    setAviso(null);
    setNueva({
      tipo,
      ambito: esCiudadGrande(zona) ? 'city' : 'region',
      lugar,
      zona: lugar,
      presupuesto: base?.presupuesto ? String(base.presupuesto) : '',
    });
  };
  const activarFase2 = async (v: boolean) => {
    if (await guardarConfig({ fase2_activa: v })) setFase2(v);
  };
  const visibles = campanas.filter(c => c.visible);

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
          <div className="flex gap-2">
            <Button size="sm" variant={soloActivos ? 'outline' : 'default'} onClick={() => setSoloActivos(false)}>
              Todos los leads
            </Button>
            <Button size="sm" variant={soloActivos ? 'default' : 'outline'} disabled={!activos} onClick={() => setSoloActivos(true)}>
              Leads activos
            </Button>
          </div>
          <Button size="sm" variant="ghost" aria-expanded={ajustes} onClick={() => setAjustes(v => !v)}>
            Ajustes
            {ajustes ? <ChevronUp className="ml-1 h-4 w-4" /> : <ChevronDown className="ml-1 h-4 w-4" />}
          </Button>
        </div>
        {soloActivos && (
          <p className="text-xs text-muted-foreground">
            Embargados: con operación en curso o que respondieron por WhatsApp, de cualquier fecha. Inversores: todos los de los últimos {dias} días.
          </p>
        )}
        {ajustes && (
        <div className="flex flex-wrap items-center gap-4 rounded-lg border p-3">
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
              onCheckedChange={activarFase2}
            />
            <Label htmlFor="fase2" className="text-sm">Crear campañas por zona (fase 2)</Label>
          </div>
        </div>
        )}

        {error && <p className="text-sm text-destructive">{error}</p>}

        {errorMeta && <p className="text-sm text-destructive">{errorMeta}</p>}
        {aviso && <p className="text-sm">{aviso}</p>}

        <Tabs value={pestana} onValueChange={setPestana}>
          <TabsList className="flex h-auto w-full flex-wrap justify-start sm:inline-flex sm:w-auto">
            <TabsTrigger value="zonas">Zonas</TabsTrigger>
            <TabsTrigger value="campanas">Campañas</TabsTrigger>
            <TabsTrigger value="recomendaciones">Recomendaciones ({recomendaciones.length})</TabsTrigger>
          </TabsList>

          <TabsContent value="campanas" className="space-y-3">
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
            {fase2 && (
              <Button size="sm" onClick={() => setNueva({ tipo: 'embargados', ambito: 'region', lugar: '', presupuesto: '' })}>
                Nueva campaña por zona
              </Button>
            )}
            <ListaCampanas campanas={visibles} margen={margen} cargando={cargandoMeta} onAccion={accionCampana} />
          </TabsContent>

          <TabsContent value="recomendaciones">
            <ListaRecomendaciones
              recomendaciones={recomendaciones}
              onAccion={accionCampana}
              onVerZonas={() => setPestana('zonas')}
            />
          </TabsContent>

          <TabsContent value="zonas" className="space-y-6">
            <ZonasPrioridad
              filas={filas}
              ratio={ratio}
              campanas={campanas}
              metaListo={periodoMeta !== null}
              fase2={fase2}
              onActivarFase2={() => activarFase2(true)}
              onCrear={abrirCampana}
              onActivar={c => accionCampana(c, 'activar')}
            />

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
        setNueva={setNueva}
        formularios={formularios}
        onCreada={texto => {
          setAviso(texto);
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
