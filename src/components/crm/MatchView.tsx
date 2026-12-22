import { useEffect, useMemo, useState } from 'react';
import { Lead, LeadStage } from '@/types/crm';
import { calcularMatches, formatoEuros } from '@/lib/matchInversores';
import { supabase } from '@/integrations/supabase/client';
import { Check, MapPin, Phone, Undo2 } from 'lucide-react';

interface MatchViewProps {
  leads: Lead[];
  onStageChange: (leadId: string, newStage: LeadStage) => void;
  onViewDetails: (lead: Lead) => void;
  onEdit: (lead: Lead) => void;
  onDelete: (leadId: string) => void;
  onDisqualify?: (leadId: string) => void;
  onToggleVisitaAgendada?: (leadId: string, value: boolean) => void;
  onToggleLlamadaRealizada?: (leadId: string, value: boolean) => void;
}

// La tabla match_tratados todavía no está en los tipos generados.
const tablaTratados = () => (supabase as any).from('match_tratados');
const clave = (inversorId: string, embargadoId: string) => `${inversorId}:${embargadoId}`;

const Telefono = ({ lead }: { lead: Lead }) =>
  lead.telefono ? (
    <span className="flex items-center gap-1 text-xs text-muted-foreground shrink-0">
      <Phone className="h-3 w-3" />
      {lead.telefono}
    </span>
  ) : null;

// Lista por inversor (22/12/2026): cada bloque es un inversor y debajo, uno por línea, sus embargados.
export const MatchView = ({ leads, onViewDetails }: MatchViewProps) => {
  const { groups, ilegiveis, semPar } = useMemo(() => calcularMatches(leads), [leads]);
  const [tratados, setTratados] = useState<Set<string>>(new Set());
  const [cargado, setCargado] = useState(false);
  const [guardando, setGuardando] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    tablaTratados()
      .select('inversor_id, embargado_id')
      .then(({ data, error }: any) => {
        if (error) {
          setError('No se pudieron cargar los matches tratados.');
          return;
        }
        setTratados(new Set((data || []).map((r: any) => clave(r.inversor_id, r.embargado_id))));
        setCargado(true);
      });
  }, []);

  const alternar = async (inversorId: string, embargadoId: string) => {
    const k = clave(inversorId, embargadoId);
    const estaba = tratados.has(k);
    setGuardando(k);
    setError(null);
    const { error } = estaba
      ? await tablaTratados().delete().eq('inversor_id', inversorId).eq('embargado_id', embargadoId)
      : await tablaTratados().insert({ inversor_id: inversorId, embargado_id: embargadoId });
    setGuardando(null);
    if (error) {
      setError('No se pudo guardar el cambio. Inténtalo de nuevo.');
      return;
    }
    setTratados(prev => {
      const next = new Set(prev);
      if (estaba) next.delete(k);
      else next.add(k);
      return next;
    });
  };

  return (
    <div className="w-full space-y-3">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-xs text-muted-foreground">
        <span>
          <strong className="text-foreground">{groups.length}</strong> inversores con match
        </span>
        <span>
          Sin par: {semPar.inversores} inversores, {semPar.embargados} embargados
        </span>
        <span>
          Datos insuficientes (fuera del match): {ilegiveis.inversores} inversores, {ilegiveis.embargados} embargados
        </span>
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}

      {groups.length === 0 && (
        <div className="h-32 border-2 border-dashed border-muted rounded-lg flex items-center justify-center text-sm text-muted-foreground">
          No hay pares con los filtros actuales
        </div>
      )}

      {groups.map(group => {
        const inv = group.inversor;
        const filas = [...group.embargados].sort(
          (a, b) => Number(tratados.has(clave(inv.id, a.lead.id))) - Number(tratados.has(clave(inv.id, b.lead.id))),
        );
        return (
          <section key={inv.id} className="rounded-lg border bg-card overflow-hidden">
            <header className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2 border-b bg-emerald-50 dark:bg-emerald-950/20">
              <span className="text-xs font-semibold uppercase text-emerald-700 dark:text-emerald-400">Inversor</span>
              <button type="button" onClick={() => onViewDetails(inv)} className="text-sm font-semibold hover:underline text-left">
                {inv.nombre_completo}
              </button>
              <span className="flex items-center gap-1 text-xs text-muted-foreground">
                <MapPin className="h-3 w-3" />
                {inv.ciudad_interes || inv.zona_interes}
              </span>
              <Telefono lead={inv} />
              <span className="ml-auto text-sm font-semibold text-emerald-700 dark:text-emerald-400">
                Ahorros {formatoEuros(group.ahorros)}
              </span>
            </header>

            <ul className="divide-y">
              {filas.map(({ lead, capital }) => {
                const k = clave(inv.id, lead.id);
                const tratado = tratados.has(k);
                return (
                  <li
                    key={lead.id}
                    className={`flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2 ${tratado ? 'bg-muted/50 text-muted-foreground' : ''}`}
                  >
                    <button type="button" onClick={() => onViewDetails(lead)} className="text-sm font-medium hover:underline text-left">
                      {lead.nombre_completo}
                    </button>
                    <Telefono lead={lead} />
                    <span className="ml-auto text-xs">
                      Deuda <strong>{formatoEuros(capital)}</strong>
                    </span>
                    <span className="text-xs">
                      Sobra <strong>{formatoEuros(group.ahorros - capital)}</strong>
                    </span>
                    <button
                      type="button"
                      disabled={!cargado || guardando === k}
                      onClick={() => alternar(inv.id, lead.id)}
                      className="flex w-36 items-center justify-center gap-1 rounded-md border px-2 py-1 text-xs hover:border-primary/60 disabled:opacity-50"
                    >
                      {tratado ? <Undo2 className="h-3 w-3" /> : <Check className="h-3 w-3" />}
                      {tratado ? 'Desmarcar' : 'Marcar tratado'}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
};
