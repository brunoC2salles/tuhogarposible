import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { toast } from 'sonner';
import { Mic, MonitorUp, Circle, Square, Upload, Loader2, CheckCircle2, AlertTriangle, RefreshCw } from 'lucide-react';

// Tabla nueva, todavía fuera de los tipos generados de Supabase
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

interface Llamada {
  id: string;
  lead_id: string;
  estado: 'subiendo' | 'procesando' | 'lista' | 'error' | 'aprobada';
  duracion_seg: number | null;
  modelo: string | null;
  transcripcion: string | null;
  ficha: string | null;
  ruta_propuesta: string | null;
  error: string | null;
  created_at: string;
  aprobada_at: string | null;
  inmolender_sync_at: string | null;
}

const ESTADO: Record<Llamada['estado'], string> = {
  subiendo: 'Subiendo audio',
  procesando: 'Procesando',
  lista: 'Lista para revisar',
  error: 'Error',
  aprobada: 'Aprobada',
};
const RUTA: Record<string, string> = {
  A: 'A. Refinanciación con banco',
  B: 'B. Fondo o capital privado',
  C: 'C. Venta con alquiler y recompra',
  D: 'D. Alquiler con derecho a compra',
  E: 'E. Vía judicial',
  '?': 'Sin datos suficientes',
};
const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export const LeadLlamadasTab = ({ leadId }: { leadId: string }) => {
  const { user } = useAuth();
  const [llamadas, setLlamadas] = useState<Llamada[]>([]);
  const [loading, setLoading] = useState(true);
  const [tabOk, setTabOk] = useState(false);
  const [micOk, setMicOk] = useState(false);
  const [grabando, setGrabando] = useState(false);
  const [segundos, setSegundos] = useState(0);
  const [enviando, setEnviando] = useState(false);
  const [borradores, setBorradores] = useState<Record<string, string>>({});
  const tabStream = useRef<MediaStream | null>(null);
  const micStream = useRef<MediaStream | null>(null);
  const display = useRef<MediaStream | null>(null);
  const ctx = useRef<AudioContext | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const partes = useRef<Blob[]>([]);
  const inicio = useRef(0);
  const timer = useRef<number | null>(null);

  const cargar = useCallback(async () => {
    const { data, error } = await db.from('lead_llamadas').select('*').eq('lead_id', leadId).order('created_at', { ascending: false });
    if (error) toast.error('No se pudieron cargar las llamadas: ' + error.message);
    else setLlamadas(data || []);
    setLoading(false);
  }, [leadId]);

  useEffect(() => { cargar(); }, [cargar]);

  // Mientras haya una llamada en proceso, se consulta cada 5 segundos
  useEffect(() => {
    if (!llamadas.some((l) => l.estado === 'procesando' || l.estado === 'subiendo')) return;
    const t = window.setInterval(cargar, 5000);
    return () => window.clearInterval(t);
  }, [llamadas, cargar]);

  const liberar = () => {
    [tabStream, micStream, display].forEach((r) => r.current?.getTracks().forEach((t) => t.stop()));
    tabStream.current = micStream.current = display.current = null;
    setTabOk(false); setMicOk(false);
  };
  useEffect(() => () => { liberar(); if (timer.current) window.clearInterval(timer.current); ctx.current?.close(); }, []);

  const elegirPestana = async () => {
    try {
      // Opciones propias de Chrome, no todas están en los tipos de TypeScript
      const opciones = {
        video: true,
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
        preferCurrentTab: false, selfBrowserSurface: 'exclude', systemAudio: 'include',
      } as unknown as DisplayMediaStreamOptions;
      const s = await navigator.mediaDevices.getDisplayMedia(opciones);
      const a = s.getAudioTracks();
      if (!a.length) {
        s.getTracks().forEach((t) => t.stop());
        toast.error('No llega audio: elige la pestaña de WhatsApp Web y activa «Compartir audio de la pestaña».');
        return;
      }
      display.current = s;
      tabStream.current = new MediaStream(a);
      setTabOk(true);
    } catch (e) {
      toast.error('No se pudo compartir la pestaña: ' + (e as Error).message);
    }
  };

  const activarMic = async () => {
    try {
      micStream.current = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      setMicOk(true);
    } catch (e) {
      toast.error('Sin acceso al micrófono: ' + (e as Error).message);
    }
  };

  const grabar = async () => {
    if (!tabStream.current || !micStream.current) return;
    ctx.current = ctx.current || new AudioContext();
    await ctx.current.resume();
    const dest = ctx.current.createMediaStreamDestination();
    ctx.current.createMediaStreamSource(tabStream.current).connect(dest);
    ctx.current.createMediaStreamSource(micStream.current).connect(dest);
    const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : '';
    const r = new MediaRecorder(dest.stream, mime ? { mimeType: mime } : undefined);
    partes.current = [];
    r.ondataavailable = (e) => { if (e.data.size) partes.current.push(e.data); };
    r.start(1000);
    recorder.current = r;
    inicio.current = Date.now();
    setSegundos(0);
    timer.current = window.setInterval(() => setSegundos((Date.now() - inicio.current) / 1000), 500);
    setGrabando(true);
  };

  const enviar = async (blob: Blob, duracion: number | null) => {
    setEnviando(true);
    try {
      const { data: fila, error } = await db.from('lead_llamadas')
        .insert({ lead_id: leadId, estado: 'subiendo', audio_mime: blob.type || 'audio/webm', duracion_seg: duracion, created_by: user?.id })
        .select('id').single();
      if (error) throw error;
      const ext = (blob.type || '').includes('webm') ? 'webm' : (blob.type.split('/')[1] || 'audio').split(';')[0];
      const path = `${leadId}/${fila.id}.${ext}`;
      const up = await supabase.storage.from('llamadas-audio').upload(path, blob, { contentType: blob.type || 'audio/webm' });
      if (up.error) throw up.error;
      const upd = await db.from('lead_llamadas').update({ audio_path: path }).eq('id', fila.id);
      if (upd.error) throw upd.error;
      const fn = await supabase.functions.invoke('procesar-llamada', { body: { llamada_id: fila.id } });
      if (fn.error) throw fn.error;
      toast.success('Audio enviado. La transcripción y la ficha tardan unos minutos.');
    } catch (e) {
      toast.error('No se pudo enviar la llamada: ' + ((e as Error).message || String(e)));
    } finally {
      setEnviando(false);
      cargar();
    }
  };

  const parar = async () => {
    const r = recorder.current;
    if (!r) return;
    await new Promise<void>((res) => { r.onstop = () => res(); r.stop(); });
    if (timer.current) window.clearInterval(timer.current);
    setGrabando(false);
    const dur = Math.round((Date.now() - inicio.current) / 1000);
    const blob = new Blob(partes.current, { type: r.mimeType || 'audio/webm' });
    liberar();
    await enviar(blob, dur);
  };

  const subirArchivo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    if (f.size > 100 * 1024 * 1024) { toast.error('El archivo no puede superar los 100 MB'); return; }
    await enviar(f, null);
  };

  const reintentar = async (id: string) => {
    const fn = await supabase.functions.invoke('procesar-llamada', { body: { llamada_id: id } });
    if (fn.error) toast.error('No se pudo reintentar: ' + fn.error.message);
    cargar();
  };

  const guardarFicha = async (l: Llamada, aprobar: boolean) => {
    const ficha = borradores[l.id] ?? l.ficha ?? '';
    const cambios: Record<string, unknown> = { ficha };
    if (aprobar) Object.assign(cambios, { estado: 'aprobada', aprobada_at: new Date().toISOString(), aprobada_por: user?.id });
    const { error } = await db.from('lead_llamadas').update(cambios).eq('id', l.id);
    if (error) { toast.error('No se pudo guardar: ' + error.message); return; }
    toast.success(aprobar ? 'Ficha aprobada. Se pasará a Inmolender en la próxima sincronización.' : 'Cambios guardados');
    setBorradores((b) => { const n = { ...b }; delete n[l.id]; return n; });
    cargar();
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2"><Mic className="h-4 w-4" /> Grabar llamada</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p className="text-muted-foreground">
            Llama desde WhatsApp Web en Chrome, con auriculares. Avisa al cliente de que la llamada se graba.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant={tabOk ? 'secondary' : 'outline'} onClick={elegirPestana} disabled={grabando || enviando}>
              <MonitorUp className="mr-2 h-4 w-4" />{tabOk ? 'Pestaña conectada' : '1. Elegir pestaña de WhatsApp'}
            </Button>
            <Button variant={micOk ? 'secondary' : 'outline'} onClick={activarMic} disabled={grabando || enviando}>
              <Mic className="mr-2 h-4 w-4" />{micOk ? 'Micrófono activo' : '2. Activar micrófono'}
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {!grabando ? (
              <Button onClick={grabar} disabled={!tabOk || !micOk || enviando}>
                <Circle className="mr-2 h-4 w-4" />3. Grabar
              </Button>
            ) : (
              <Button variant="destructive" onClick={parar}>
                <Square className="mr-2 h-4 w-4" />Parar y procesar
              </Button>
            )}
            <span className="text-2xl font-semibold tabular-nums">{mmss(segundos)}</span>
            {enviando && <span className="flex items-center text-muted-foreground"><Loader2 className="mr-2 h-4 w-4 animate-spin" />Enviando audio...</span>}
          </div>
          <div className="pt-2 border-t">
            <Button variant="ghost" size="sm" disabled={grabando || enviando} onClick={() => document.getElementById(`llamada-file-${leadId}`)?.click()}>
              <Upload className="mr-2 h-4 w-4" />O subir un audio ya grabado
            </Button>
            <input id={`llamada-file-${leadId}`} type="file" accept="audio/*,video/*" className="hidden" onChange={subirArchivo} />
          </div>
        </CardContent>
      </Card>

      {loading ? (
        <div className="flex justify-center p-8"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
      ) : llamadas.length === 0 ? (
        <p className="text-center text-muted-foreground py-6">Todavía no hay llamadas grabadas</p>
      ) : (
        llamadas.map((l) => (
          <Card key={l.id}>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm flex flex-wrap items-center justify-between gap-2">
                <span>{format(new Date(l.created_at), "d 'de' MMMM, HH:mm", { locale: es })}{l.duracion_seg ? ` · ${mmss(l.duracion_seg)}` : ''}</span>
                <span className="flex items-center gap-2">
                  {l.ruta_propuesta && <Badge variant="outline">{RUTA[l.ruta_propuesta] || l.ruta_propuesta}</Badge>}
                  <Badge variant={l.estado === 'error' ? 'destructive' : l.estado === 'aprobada' ? 'default' : 'secondary'}>{ESTADO[l.estado]}</Badge>
                </span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              {(l.estado === 'procesando' || l.estado === 'subiendo') && (
                <p className="flex items-center text-muted-foreground"><Loader2 className="mr-2 h-4 w-4 animate-spin" />Transcribiendo y preparando la ficha...</p>
              )}
              {l.estado === 'error' && (
                <div className="space-y-2">
                  <p className="flex items-start gap-2 text-destructive"><AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" /><span className="break-words">{l.error}</span></p>
                  <Button size="sm" variant="outline" onClick={() => reintentar(l.id)}><RefreshCw className="mr-2 h-4 w-4" />Reintentar</Button>
                </div>
              )}
              {(l.estado === 'lista' || l.estado === 'aprobada') && (
                <>
                  <Textarea
                    value={borradores[l.id] ?? l.ficha ?? ''}
                    onChange={(e) => setBorradores((b) => ({ ...b, [l.id]: e.target.value }))}
                    className="min-h-[320px] font-mono text-xs"
                    readOnly={l.estado === 'aprobada'}
                  />
                  {l.estado === 'lista' ? (
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="outline" disabled={borradores[l.id] === undefined} onClick={() => guardarFicha(l, false)}>Guardar cambios</Button>
                      <Button size="sm" onClick={() => guardarFicha(l, true)}><CheckCircle2 className="mr-2 h-4 w-4" />Aprobar ficha</Button>
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Aprobada {l.aprobada_at ? format(new Date(l.aprobada_at), "d 'de' MMMM, HH:mm", { locale: es }) : ''}
                      {l.inmolender_sync_at ? ' · enviada a Inmolender' : ' · pendiente de pasar a Inmolender'}
                    </p>
                  )}
                  {l.transcripcion && (
                    <details className="rounded-md border p-3">
                      <summary className="cursor-pointer font-medium">Transcripción completa</summary>
                      <p className="mt-2 whitespace-pre-wrap text-xs">{l.transcripcion}</p>
                    </details>
                  )}
                </>
              )}
            </CardContent>
          </Card>
        ))
      )}
    </div>
  );
};
