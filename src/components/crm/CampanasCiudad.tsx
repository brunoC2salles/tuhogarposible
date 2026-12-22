import { useEffect, useState } from 'react';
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

interface Ciudad { key: string; nombre: string; region: string }

export const llamar = async (cuerpo: Record<string, unknown>) => {
  const { data, error } = await supabase.functions.invoke('meta-campanas', { body: cuerpo });
  if (error) throw new Error('No se pudo conectar con Meta.');
  if (data.error) throw new Error(data.error);
  return data;
};

interface Props {
  nueva: NuevaCampana | null;
  setNueva: (n: NuevaCampana | null) => void;
  onCreada: (nombre: string) => void;
}

export const CampanasCiudad = ({ nueva, setNueva, onCreada }: Props) => {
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
    onCreada(data.nombre);
  });

  return (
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
  );
};
