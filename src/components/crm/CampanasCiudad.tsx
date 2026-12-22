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
  /** Nombre de la zona del CRM: con él se nombra la campaña para reconocerla después */
  zona?: string;
}

export interface Formulario { sms: boolean | null; detalle: string }
export const BASE_NOMBRE: Record<TipoLead, string> = { inversores: 'Inversores - nuevo', embargados: 'Nueva embargados' };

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
  onCreada: (aviso: string) => void;
  formularios: Record<TipoLead, Formulario> | null;
}

export const CampanasCiudad = ({ nueva, setNueva, onCreada, formularios }: Props) => {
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

  // Al abrir desde una zona se busca solo; se preselecciona únicamente si el nombre coincide.
  useEffect(() => {
    setCiudades([]);
    setElegida(null);
    setMensaje(null);
    if (nueva?.zona) buscar();
  }, [nueva?.tipo, nueva?.ambito, nueva === null]);

  function buscar() {
    return ejecutar(async () => {
    const data = await llamar({ accion: 'buscar', ambito: nueva!.ambito, q: nueva!.lugar });
    const igual = (data.ciudades as Ciudad[]).filter(c => c.nombre.toLowerCase() === nueva!.lugar.trim().toLowerCase());
    setElegida(igual.length === 1 ? igual[0] : null);
    setCiudades(data.ciudades);
    if (!data.ciudades.length) setMensaje('Meta no encontró ese lugar. Prueba con otra grafía.');
    });
  }

  const crear = () => ejecutar(async () => {
    const data = await llamar({
      accion: 'crear',
      tipo: nueva!.tipo,
      ambito: nueva!.ambito,
      key: elegida!.key,
      lugar: nueva!.zona ?? elegida!.nombre,
      presupuesto: Number(nueva!.presupuesto.replace(',', '.')),
    });
    setNueva(null);
    onCreada(
      `Creada en pausa: ${data.nombre}.${data.smsComprobado ? ' El formulario no pide SMS.' : ' No se pudo comprobar si el formulario pide SMS: revísalo en Meta antes de activar.'}`,
    );
  });

  return (
      <Dialog open={nueva !== null} onOpenChange={abierto => !abierto && setNueva(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{nueva?.zona ? `Campaña de ${nueva.tipo} en ${nueva.zona}` : 'Nueva campaña por zona'}</DialogTitle>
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
              <div className="space-y-1 rounded-lg bg-muted p-3 text-xs">
                <p>Es un duplicado de «{BASE_NOMBRE[nueva.tipo]}»: mismos anuncios, público y formulario.</p>
                <p>Cambia la ubicación: {elegida ? `${elegida.nombre}${nueva.ambito === 'city' ? ', radio de 25 km' : ', toda la comunidad'}` : 'elige una de la lista'}.</p>
                <p>Se crea en pausa y la campaña base no se modifica.</p>
                <p className={formularios?.[nueva.tipo].sms === false ? 'text-emerald-600' : 'text-destructive'}>
                  {!formularios
                    ? 'Comprobando el formulario...'
                    : formularios[nueva.tipo].sms === false
                      ? 'Formulario comprobado: no pide SMS.'
                      : formularios[nueva.tipo].sms
                        ? `El formulario «${formularios[nueva.tipo].detalle}» pide SMS: no se puede duplicar.`
                        : `No se pudo comprobar el SMS (${formularios[nueva.tipo].detalle}).`}
                </p>
              </div>
              {mensaje && <p className="text-sm text-destructive">{mensaje}</p>}
              <Button className="w-full" disabled={ocupado || !elegida || formularios?.[nueva.tipo].sms === true || !(Number(nueva.presupuesto.replace(',', '.')) > 0)} onClick={crear}>
                {ocupado ? 'Un momento...' : 'Crear en pausa'}
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
  );
};
