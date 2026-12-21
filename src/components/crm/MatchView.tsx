import { useMemo } from 'react';
import { Lead, LeadStage } from '@/types/crm';
import { LeadCard } from './LeadCard';
import { calcularMatches, formatoEuros } from '@/lib/matchInversores';
import { Wallet, Landmark, Link2 } from 'lucide-react';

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

export const MatchView = ({ leads, ...cardProps }: MatchViewProps) => {
  const { groups, ilegiveis, semPar } = useMemo(() => calcularMatches(leads), [leads]);

  return (
    <div className="w-full space-y-4">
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

      {groups.length === 0 && (
        <div className="h-32 border-2 border-dashed border-muted rounded-lg flex items-center justify-center text-sm text-muted-foreground">
          No hay pares con los filtros actuales
        </div>
      )}

      {groups.map((group, index) => (
        <div
          key={group.inversor.id}
          className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,2fr)] gap-4 items-start rounded-lg border bg-card p-3 animate-in fade-in slide-in-from-bottom-4 duration-500 fill-mode-both"
          style={{ animationDelay: `${Math.min(index, 12) * 60}ms` }}
        >
          {/* Inversor */}
          <div className="rounded-lg border border-emerald-500/30 bg-emerald-50 dark:bg-emerald-950/20 min-w-0">
            <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-emerald-500/20 text-emerald-700 dark:text-emerald-400">
              <span className="flex items-center gap-2 text-sm font-semibold">
                <Wallet className="h-4 w-4" />
                Inversor
              </span>
              <span className="text-xs font-medium">Ahorros {formatoEuros(group.ahorros)}</span>
            </div>
            <div className="p-3">
              <LeadCard lead={group.inversor} {...cardProps} />
            </div>
          </div>

          <div className="hidden lg:flex self-center text-muted-foreground">
            <Link2 className="h-5 w-5" />
          </div>

          {/* Embargados del grupo */}
          <div className="rounded-lg border border-sky-500/30 bg-sky-50 dark:bg-sky-950/20 min-w-0">
            <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-sky-500/20 text-sky-600 dark:text-sky-400">
              <span className="flex items-center gap-2 text-sm font-semibold">
                <Landmark className="h-4 w-4" />
                Embargados ({group.embargados.length})
              </span>
            </div>
            <div className="p-3 grid grid-cols-1 xl:grid-cols-2 gap-3">
              {group.embargados.map(({ lead, capital }) => (
                <div key={lead.id} className="space-y-1 min-w-0">
                  <div className="text-xs text-sky-700 dark:text-sky-400 font-medium">
                    Capital pendiente {formatoEuros(capital)}
                  </div>
                  <LeadCard lead={lead} {...cardProps} />
                </div>
              ))}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
};
