import { useEffect, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { supabase } from '@/integrations/supabase/client';
import type { TipoLead } from '@/lib/equilibrio';

export interface NuevaCampana {
  tipo: TipoLead;
  ambito: 'city' | 'region';
  lugar: string;
  presupuesto: string;
}

interface Campana { id: string; name: string; status: string; effective_status: string }
interface Ciudad { key: string; nombre: string; region: string }

const llamar = async (cuerpo: Record<string, unknown>) => {
  const { data, error } = await supabase.functions.invoke('meta-campanas', { body: cuerpo });
  if (error) throw new Error('No se pudo conectar con Meta.');
  if (data.error) throw new Error(data.error);
  return data;
};

interface Props {
  nueva: NuevaCampana | null;
  setNueva: (n: NuevaCampana | null) => void;
  onConfigurado: (ok: boolean) => void;
  onCreada: () => void;
  onSincronizado: () => void;
}

export const CampanasCiudad = ({ nueva, setNueva, onConfigurado, onCreada, onSincronizado }: Props) => {
  const [configurado, setConfigurado] = useState<boolean | null>(null);
  const [campanas, setCampanas] = useState<Campana[]>([]);
  const [ciudades, setCiudades] = useState<Ciudad[]>([]);
  const [elegida, setElegida] = useState<Ciudad | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [mensaje, setMensaje] = useState<string | null>(null);

  const ejecutar = async (accion: () => Promise<void>) => {
    setOcupado(true);
    setMensaje(null);
    try {
      await accion();
    } catch (e) {
      setMensaje((e as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  const cargar = async () => {
    const data = await llamar({ accion: 'listar' });
    setConfigurado(data.configurado);
    onConfigurado(data.configurado);
    setCampanas(data.campanas || []);
  };

  useEffect(() => { ejecutar(cargar); }, []);
  useEffect(() => { setCiudades([]); setElegida(null); setMensaje(null); }, [nueva?.tipo, nueva?.ambito, nueva === null]);

  const buscar = () => ejecutar(async () => {
    const data = await llamar({ accion: 'buscar', ambito: nueva!.ambito, q: nueva!.lugar });
    setElegida(null);
    setCiudades(data.ciudades);
    if (!data.ciudades.length) setMensaje('Meta no encontró ese lugar.');
  });

  const crear = () => ejecutar(async () => {
    const data = await llamar({
      accion: 'crear',
      tipo: nueva!.tipo,
      ambito: nueva!.ambito,
      key: elegida!.key,
      lugar: elegida!.nombre,
      presupuesto: Number(nueva!.presupuesto.replace(',', '.')),
    });
    setNueva(null);
    onCreada();
    await cargar();
    setMensaje(`Creada en pausa: ${data.nombre}`);
  });

  const cambiar = (c: Campana, accion: 'activar' | 'pausar') => {
    if (accion === 'activar' && !window.confirm(`Activar "${c.name}" empieza a gastar en Meta. ¿Continuar?`)) return;
    ejecutar(async () => {
      await llamar({ accion, id: c.id });
      await cargar();
    });
  };

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        <CardTitle>Campañas por zona</CardTitle>
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={!configurado || ocupado}
            onClick={() => ejecutar(async () => {
              await llamar({ accion: 'sincronizar' });
              onSincronizado();
              setMensaje('Gasto actualizado.');
            })}
          >
            Actualizar gasto
          </Button>
          <Button size="sm" disabled={!configurado || ocupado} onClick={() => setNueva({ tipo: 'embargados', ambito: 'region', lugar: '', presupuesto: '' })}>
            Nueva campaña
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-2">
        {configurado === false && (
          <p className="text-sm text-muted-foreground">Falta guardar el secreto META_ADS_TOKEN en Supabase.</p>
        )}
        {configurado && campanas.length === 0 && (
          <p className="text-sm text-muted-foreground">Todavía no hay campañas por zona.</p>
        )}
        {campanas.map(c => (
          <div key={c.id} className="flex flex-wrap items-center gap-2 rounded-lg border p-3 text-sm">
            <span className="flex-1 min-w-[220px]">{c.name.replace('THP Ciudad - ', '')}</span>
            <span className={c.status === 'ACTIVE' ? 'text-emerald-600' : 'text-muted-foreground'}>
              {c.status === 'ACTIVE' ? 'Activa' : 'Pausada'}
            </span>
            <Button size="sm" variant="outline" disabled={ocupado} onClick={() => cambiar(c, c.status === 'ACTIVE' ? 'pausar' : 'activar')}>
              {c.status === 'ACTIVE' ? 'Pausar' : 'Activar'}
            </Button>
          </div>
        ))}
        {mensaje && !nueva && <p className="text-sm">{mensaje}</p>}
      </CardContent>

      <Dialog open={nueva !== null} onOpenChange={abierto => !abierto && setNueva(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Nueva campaña por zona</DialogTitle>
          </DialogHeader>
          {nueva && (
            <div className="space-y-4">
              <div className="flex gap-2">
                {(['embargados', 'inversores'] as const).map(t => (
                  <Button key={t} size="sm" variant={nueva.tipo === t ? 'default' : 'outline'} onClick={() => setNueva({ ...nueva, tipo: t })}>
                    {t === 'embargados' ? 'Embargados' : 'Inversores'}
                  </Button>
                ))}
              </div>
              <div className="flex gap-2">
                {(['region', 'city'] as const).map(a => (
                  <Button key={a} size="sm" variant={nueva.ambito === a ? 'default' : 'outline'} onClick={() => setNueva({ ...nueva, ambito: a })}>
                    {a === 'city' ? 'Ciudad' : 'Comunidad'}
                  </Button>
                ))}
              </div>
              <div className="flex gap-2">
                <Input placeholder={nueva.ambito === 'city' ? 'Ciudad' : 'Comunidad'} value={nueva.lugar} onChange={e => { setNueva({ ...nueva, lugar: e.target.value }); setElegida(null); }} />
                <Button variant="outline" disabled={ocupado || !nueva.lugar.trim()} onClick={buscar}>Buscar</Button>
              </div>
              <div className="flex flex-wrap gap-2">
                {ciudades.map(c => (
                  <Button key={c.key} size="sm" variant={elegida?.key === c.key ? 'default' : 'outline'} onClick={() => setElegida(c)}>
                    {c.nombre}{c.region ? ` (${c.region})` : ''}
                  </Button>
                ))}
              </div>
              <Input inputMode="decimal" placeholder="€ por día" value={nueva.presupuesto} onChange={e => setNueva({ ...nueva, presupuesto: e.target.value })} />
              <p className="text-xs text-muted-foreground">Se crea en pausa. {nueva.ambito === 'city' ? 'Radio de 25 km.' : 'Toda la comunidad.'} La campaña base no se modifica.</p>
              {mensaje && <p className="text-sm text-destructive">{mensaje}</p>}
              <Button className="w-full" disabled={ocupado || !elegida || !(Number(nueva.presupuesto.replace(',', '.')) > 0)} onClick={crear}>
                {ocupado ? 'Un momento...' : 'Crear en pausa'}
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </Card>
  );
};
