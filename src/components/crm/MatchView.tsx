import { useMemo } from 'react';
import { Lead, LeadStage } from '@/types/crm';
import { calcularMatches, formatoEuros } from '@/lib/matchInversores';
import { Wallet, Landmark, Link2, MapPin, Phone } from 'lucide-react';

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

// Versión reducida de la tarjeta (21/12/2026): nombre, zona, teléfono y el valor del match.
// Al hacer clic se abre el detalle completo del lead.
const MiniCard = ({
  lead,
  etiqueta,
  valor,
  tono,
  onOpen,
}: {
  lead: Lead;
  etiqueta: string;
  valor: string;
  tono: 'emerald' | 'sky';
  onOpen: (lead: Lead) => void;
}) => (
  <button
    type="button"
    onClick={() => onOpen(lead)}
    className="w-full min-w-0 text-left rounded-md border bg-background px-3 py-2 hover:border-primary/60 hover:shadow-sm transition-colors"
  >
    <div className="flex items-start justify-between gap-2">
      <span className="text-sm font-semibold leading-tight truncate">{lead.nombre_completo}</span>
      <span
        className={
          tono === 'emerald'
            ? 'shrink-0 text-xs font-medium text-emerald-700 dark:text-emerald-400'
            : 'shrink-0 text-xs font-medium text-sky-700 dark:text-sky-400'
        }
      >
        {valor}
      </span>
    </div>
    <div className="mt-1 flex items-center gap-3 text-xs text-muted-foreground min-w-0">
      <span className="flex items-center gap-1 min-w-0">
        <MapPin className="h-3 w-3 shrink-0" />
        <span className="truncate">{lead.ciudad_interes || lead.zona_interes || 'Sin zona'}</span>
      </span>
      {lead.telefono && (
        <span className="flex items-center gap-1 shrink-0">
          <Phone className="h-3 w-3" />
          {lead.telefono}
        </span>
      )}
    </div>
    <div className="sr-only">{etiqueta}</div>
  </button>
);

export const MatchView = ({ leads, onViewDetails }: MatchViewProps) => {
  const { groups, ilegiveis, semPar } = useMemo(() => calcularMatches(leads), [leads]);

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

      {groups.length === 0 && (
        <div className="h-32 border-2 border-dashed border-muted rounded-lg flex items-center justify-center text-sm text-muted-foreground">
          No hay pares con los filtros actuales
        </div>
      )}

      {groups.map((group, index) => (
        <div
          key={group.inversor.id}
          className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,2fr)] gap-3 items-start rounded-lg border bg-card p-2 animate-in fade-in slide-in-from-bottom-4 duration-500 fill-mode-both"
          style={{ animationDelay: `${Math.min(index, 12) * 60}ms` }}
        >
          {/* Inversor */}
          <div className="rounded-lg border border-emerald-500/30 bg-emerald-50 dark:bg-emerald-950/20 min-w-0">
            <div className="flex items-center gap-2 px-3 py-1.5 border-b border-emerald-500/20 text-emerald-700 dark:text-emerald-400 text-xs font-semibold">
              <Wallet className="h-3.5 w-3.5" />
              Inversor
            </div>
            <div className="p-2">
              <MiniCard
                lead={group.inversor}
                etiqueta="Ahorros"
                valor={formatoEuros(group.ahorros)}
                tono="emerald"
                onOpen={onViewDetails}
              />
            </div>
          </div>

          <div className="hidden lg:flex self-center text-muted-foreground">
            <Link2 className="h-4 w-4" />
          </div>

          {/* Embargados del grupo */}
          <div className="rounded-lg border border-sky-500/30 bg-sky-50 dark:bg-sky-950/20 min-w-0">
            <div className="flex items-center gap-2 px-3 py-1.5 border-b border-sky-500/20 text-sky-600 dark:text-sky-400 text-xs font-semibold">
              <Landmark className="h-3.5 w-3.5" />
              Embargados ({group.embargados.length})
            </div>
            <div className="p-2 grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-2">
              {group.embargados.map(({ lead, capital }) => (
                <MiniCard
                  key={lead.id}
                  lead={lead}
                  etiqueta="Capital pendiente"
                  valor={formatoEuros(capital)}
                  tono="sky"
                  onOpen={onViewDetails}
                />
              ))}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
};
