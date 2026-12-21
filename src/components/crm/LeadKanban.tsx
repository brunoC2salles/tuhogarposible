import { useState, useMemo } from 'react';
import { Lead, LeadStage, STAGE_LABELS, STAGE_ORDER } from '@/types/crm';
import { cn } from '@/lib/utils';
import { Ban, Wallet, Landmark, MapPin, Phone, MoreVertical } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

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

const formatearFecha = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit' });
};

// Tarjeta reducida (21/12/2026): nombre, zona, teléfono y fecha. Clic abre el detalle; el menú tiene editar, descualificar y eliminar.
const CompactLeadCard = ({
  lead,
  onViewDetails,
  onEdit,
  onDelete,
  onDisqualify,
}: {
  lead: Lead;
  onViewDetails: (lead: Lead) => void;
  onEdit: (lead: Lead) => void;
  onDelete: (leadId: string) => void;
  onDisqualify?: (leadId: string) => void;
}) => (
  <div
    role="button"
    tabIndex={0}
    onClick={() => onViewDetails(lead)}
    onKeyDown={(e) => {
      if (e.key === 'Enter') onViewDetails(lead);
    }}
    className="w-full min-w-0 rounded-md border bg-background px-3 py-2 hover:border-primary/60 hover:shadow-sm transition-colors"
  >
    <div className="flex items-start justify-between gap-2">
      <span className="text-sm font-semibold leading-tight truncate">{lead.nombre_completo}</span>
      <div className="flex items-center gap-1 shrink-0">
        <span className="text-xs text-muted-foreground">{formatearFecha(lead.created_at)}</span>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              onClick={(e) => e.stopPropagation()}
              className="p-0.5 rounded hover:bg-muted text-muted-foreground"
              aria-label="Acciones"
            >
              <MoreVertical className="h-4 w-4" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
            <DropdownMenuItem onSelect={() => onViewDetails(lead)}>Ver detalle</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onEdit(lead)}>Editar</DropdownMenuItem>
            {onDisqualify && lead.stage !== 'descualificados' && (
              <DropdownMenuItem onSelect={() => onDisqualify(lead.id)}>Descualificar</DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="text-destructive focus:text-destructive"
              onSelect={() => {
                if (window.confirm(`¿Eliminar a ${lead.nombre_completo}? Esta acción no se puede deshacer.`)) {
                  onDelete(lead.id);
                }
              }}
            >
              Eliminar
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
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
  </div>
);

export const LeadKanban = ({
  leads,
  onStageChange,
  onViewDetails,
  onEdit,
  onDelete,
  onDisqualify,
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
              <div className="p-2 space-y-2">
                {stageLeads.map((lead) => (
                  <div
                    key={lead.id}
                    draggable
                    onDragStart={(e) => handleDragStart(e, lead.id)}
                    className="cursor-move"
                  >
                    <CompactLeadCard
                      lead={lead}
                      onViewDetails={onViewDetails}
                      onEdit={onEdit}
                      onDelete={onDelete}
                      onDisqualify={onDisqualify}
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
