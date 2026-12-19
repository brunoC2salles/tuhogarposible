import { useState, useMemo } from 'react';
import { Lead, LeadStage, STAGE_LABELS, STAGE_ORDER } from '@/types/crm';
import { LeadCard } from './LeadCard';
import { cn } from '@/lib/utils';
import { Ban, Wallet, Landmark } from 'lucide-react';

interface LeadKanbanProps {
  leads: Lead[];
  onStageChange: (leadId: string, newStage: LeadStage) => void;
  onViewDetails: (lead: Lead) => void;
  onEdit: (lead: Lead) => void;
  onDelete: (leadId: string) => void;
  onDisqualify?: (leadId: string) => void;
  onToggleVisitaAgendada?: (leadId: string, value: boolean) => void;
  onToggleLlamadaRealizada?: (leadId: string, value: boolean) => void;
}

export const LeadKanban = ({
  leads,
  onStageChange,
  onViewDetails,
  onEdit,
  onDelete,
  onDisqualify,
  onToggleVisitaAgendada,
  onToggleLlamadaRealizada,
}: LeadKanbanProps) => {
  const [draggedLead, setDraggedLead] = useState<string | null>(null);
  const [dragOverStage, setDragOverStage] = useState<LeadStage | null>(null);

  // OPTIMIZED: Pre-compute leads by stage once per data change (O(n) instead of O(n × stages))
  const leadsByStage = useMemo(() => {
    const grouped: Record<LeadStage, Lead[]> = {} as Record<LeadStage, Lead[]>;
    STAGE_ORDER.forEach(stage => { grouped[stage] = []; });
    leads.forEach(lead => {
      if (grouped[lead.stage]) {
        grouped[lead.stage].push(lead);
      }
    });
    return grouped;
  }, [leads]);

  const handleDragStart = (e: React.DragEvent, leadId: string) => {
    setDraggedLead(leadId);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (e: React.DragEvent, stage: LeadStage) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    setDragOverStage(stage);
  };

  const handleDragLeave = () => {
    setDragOverStage(null);
  };

  const handleDrop = (e: React.DragEvent, targetStage: LeadStage) => {
    e.preventDefault();
    if (draggedLead) {
      onStageChange(draggedLead, targetStage);
    }
    setDraggedLead(null);
    setDragOverStage(null);
  };

  const getStageIcon = (stage: LeadStage) => {
    switch (stage) {
      case 'inversores':
        return <Wallet className="h-4 w-4" />;
      case 'embargados':
        return <Landmark className="h-4 w-4" />;
      case 'descualificados':
        return <Ban className="h-4 w-4" />;
      default:
        return null;
    }
  };

  const getStageStyles = (stage: LeadStage, isDragOver: boolean) => {
    const baseStyles = 'w-full min-w-0 rounded-lg border transition-colors';

    if (isDragOver) {
      return cn(baseStyles, 'border-primary bg-primary/10');
    }

    switch (stage) {
      case 'inversores':
        return cn(baseStyles, 'border-emerald-500/30 bg-emerald-50 dark:bg-emerald-950/20');
      case 'embargados':
        return cn(baseStyles, 'border-sky-500/30 bg-sky-50 dark:bg-sky-950/20');
      case 'descualificados':
        return cn(baseStyles, 'border-destructive/30 bg-destructive/5');
      default:
        return cn(baseStyles, 'border-border bg-card');
    }
  };

  const getHeaderStyles = (stage: LeadStage) => {
    switch (stage) {
      case 'inversores':
        return 'text-emerald-700 dark:text-emerald-400 border-emerald-500/20';
      case 'embargados':
        return 'text-sky-600 dark:text-sky-400 border-sky-500/20';
      case 'descualificados':
        return 'text-destructive border-destructive/20';
      default:
        return 'border-border';
    }
  };

  const getBadgeStyles = (stage: LeadStage) => {
    switch (stage) {
      case 'inversores':
        return 'bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400';
      case 'embargados':
        return 'bg-sky-100 dark:bg-sky-900/30 text-sky-600 dark:text-sky-400';
      case 'descualificados':
        return 'bg-destructive/10 text-destructive';
      default:
        return 'text-muted-foreground bg-muted';
    }
  };

  return (
    <div className="w-full pb-4">
      {/* 3 colunas lado a lado: Inversores, Embargados e Descualificados */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
        {STAGE_ORDER.map((stage) => {
          const stageLeads = leadsByStage[stage] || [];
          const isDragOver = dragOverStage === stage;

          return (
            <div
              key={stage}
              className={getStageStyles(stage, isDragOver)}
              onDragOver={(e) => handleDragOver(e, stage)}
              onDragLeave={handleDragLeave}
              onDrop={(e) => handleDrop(e, stage)}
            >
              {/* Cabeçalho fixo da coluna */}
              <div
                className={cn(
                  "sticky top-0 z-10 flex items-center justify-between p-3 rounded-t-lg border-b bg-inherit",
                  getHeaderStyles(stage)
                )}
              >
                <div className="flex items-center gap-2">
                  {getStageIcon(stage)}
                  <h3 className="font-semibold text-sm">{STAGE_LABELS[stage]}</h3>
                </div>
                <span className={cn(
                  "text-xs px-2 py-1 rounded-full font-medium",
                  getBadgeStyles(stage)
                )}>
                  {stageLeads.length}
                </span>
              </div>

              {/* Cards crescem verticalmente - sem scroll interno */}
              <div className="p-3 space-y-3">
                {stageLeads.map((lead) => (
                  <div
                    key={lead.id}
                    draggable
                    onDragStart={(e) => handleDragStart(e, lead.id)}
                    className="cursor-move"
                  >
                    <LeadCard
                      lead={lead}
                      onStageChange={onStageChange}
                      onViewDetails={onViewDetails}
                      onEdit={onEdit}
                      onDelete={onDelete}
                      onDisqualify={onDisqualify}
                      onToggleVisitaAgendada={onToggleVisitaAgendada}
                      onToggleLlamadaRealizada={onToggleLlamadaRealizada}
                    />
                  </div>
                ))}

                {/* Placeholder quando vazio */}
                {stageLeads.length === 0 && (
                  <div className={cn(
                    "h-24 border-2 border-dashed rounded-lg flex items-center justify-center text-sm text-muted-foreground",
                    isDragOver ? "border-primary/50 bg-primary/5" : "border-muted"
                  )}>
                    {isDragOver ? "Soltar aquí" : "Sin leads"}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
