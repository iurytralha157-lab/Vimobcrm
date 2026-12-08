import { useId, useRef, useState, type ReactNode } from 'react';
import {
  Users,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  Search,
  Check,
  Loader2,
  Shuffle,
  UserCheck
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useContactLeadActions } from '@/hooks/contacts';
import { useRoundRobins } from '@/hooks/use-round-robins';
import { usePipelines, useStages } from '@/hooks/use-stages';
import { useAllTeamPipelines } from '@/hooks/use-team-pipelines';
import { useTeams } from '@/hooks/use-teams';
import { useUpdateLead } from '@/hooks/use-leads';
import type { Lead } from '@/hooks/use-leads';
import { commandSearchFilter, searchTextIncludes } from '@/lib/search-text';
import { formatPersonDisplayName, getDisplayInitial } from '@/lib/display-name';
import type { TablesUpdate } from '@/lib/supabase/types';
import { VimobAPIError } from '@/lib/api/vimob-error';
import type { ContactRedistributionInput } from '@/lib/validation';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { useUserAccessScope } from '@/hooks/use-user-access-scope';
import { useUserPermissions } from '@/hooks/use-user-permissions';
import { useAuth } from '@/contexts/AuthContext';
import { useQueryClient } from '@tanstack/react-query';
import { useLeadRequestScope } from '@/hooks/leads/use-lead-request-scope';
import { useLeadDetailOperationScope } from '@/hooks/leads/use-lead-detail-operation-scope';
import { getGlobalSignOutSessionId } from '@/lib/auth/global-sign-out';

type DistributionLead = Pick<Lead, 'id'> & Partial<Pick<Lead, 'pipeline_id' | 'assigned_user_id' | 'team_id' | 'updated_at'>>;
type LeadDistributionUpdate = Pick<
  TablesUpdate<'leads'>,
  'pipeline_id' | 'stage_id' | 'assigned_user_id'
> & { id: string; team_id?: string; expectedUpdatedAt?: string };

const getErrorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

const queueRejection: Readonly<Record<string, string>> = {
  lead_changed: 'Este lead foi alterado. Abra o card novamente para selecionar uma fila.',
  lead_ineligible: 'Este lead não pode entrar nessa redistribuição.',
  lead_unavailable: 'Este lead não está mais disponível para você.',
  operation_conflict: 'A solicitação de distribuição mudou. Selecione a fila novamente.',
  queue_unavailable: 'A fila está indisponível ou sem corretores elegíveis.',
};

type PendingQueueDistribution = {
  input: ContactRedistributionInput;
  queueName: string;
  isCurrent: () => boolean;
};

interface SdrDistributionButtonProps {
  lead: DistributionLead;
  refetchStages?: () => void;
  /** Places the button inside surrounding markup that should also disappear when the user cannot distribute. */
  wrap?: (button: ReactNode) => ReactNode;
}

export function SdrDistributionButton({ lead, refetchStages, wrap }: SdrDistributionButtonProps) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<'mode' | 'pipeline' | 'manual' | 'automatic'>('mode');
  const [selectedPipelineId, setSelectedPipelineId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [roundRobinId, setRoundRobinId] = useState('');
  const [queuePickerOpen, setQueuePickerOpen] = useState(false);
  const [pendingAutomatic, setPendingAutomatic] = useState<PendingQueueDistribution | null>(null);
  const automaticInFlight = useRef(false);
  const queueInputId = useId();

  const accessScope = useUserAccessScope();
  const { hasPermission } = useUserPermissions();
  const canUseTeamDistribution = accessScope.isAdmin || accessScope.isTeamLeader ||
    (hasPermission('distribution_manage') && hasPermission('team_view'));
  const canUseQueueDistribution = hasPermission('lead_operate') && hasPermission('distribution_manage');
  const queuesQuery = useRoundRobins({ enabled: open && step === 'automatic' && canUseQueueDistribution });
  const activeQueues = (queuesQuery.data ?? []).filter(queue => queue.is_active === true);
  const leadActions = useContactLeadActions();
  const { data: pipelines = [], isLoading: pipelinesLoading } = usePipelines();
  const { data: allTeamPipelines = [] } = useAllTeamPipelines({ enabled: canUseTeamDistribution });
  const { data: teams = [] } = useTeams({ enabled: canUseTeamDistribution });
  const { data: stages = [] } = useStages(selectedPipelineId || undefined);
  const updateLead = useUpdateLead();
  const { activeOrganization, user, session } = useAuth();
  const queryClient = useQueryClient();
  const requestScope = useLeadRequestScope();
  const sessionId = getGlobalSignOutSessionId(session);
  const captureLeadOperation = useLeadDetailOperationScope(lead.id, activeOrganization.organizationId, user?.id ?? null, queryClient,
    canUseTeamDistribution && hasPermission('lead_operate'), sessionId);
  const captureQueueOperation = useLeadDetailOperationScope(lead.id, activeOrganization.organizationId, user?.id ?? null, queryClient,
    canUseQueueDistribution, sessionId);
  const captureDistribution = (captureResource = captureLeadOperation) => {
    const operation = requestScope.capture();
    const resource = captureResource();
    return { ...operation, isCurrent: () => operation.isCurrent() && resource.isCurrent() };
  };

  const allowedTeamIds = accessScope.isAdmin ? null : new Set(accessScope.ledTeamIds);
  const allowedPipelineIds = accessScope.isAdmin ? null : new Set(accessScope.ledPipelineIds);

  const selectedPipeline = pipelines.find(p => p.id === selectedPipelineId);
  const visiblePipelines = accessScope.isAdmin
    ? pipelines
    : pipelines.filter((pipeline) => allowedPipelineIds?.has(pipeline.id));

  // Find teams associated with the selected pipeline
  const pipelineTeams = allTeamPipelines
    .filter(tp => tp.pipeline_id === selectedPipelineId)
    .map(tp => teams.find(t => t.id === tp.team_id))
    .filter((team) => !!team && (accessScope.isAdmin || allowedTeamIds?.has(team.id)));

  // Get all members of those teams
  const teamMembers = pipelineTeams.flatMap(t => t?.members || []);

  // Unique users from those members
  const availableUsers = Array.from(new Map(
    teamMembers.map(m => [m.user?.id, m.user])
  ).values()).filter((u): u is NonNullable<typeof u> => !!u);

  const filteredUsers = availableUsers.filter(u =>
    searchTextIncludes(u.name, searchQuery) ||
    searchTextIncludes(u.email, searchQuery)
  );

  if (!canUseTeamDistribution && !canUseQueueDistribution) return null;

  const handlePipelineSelect = (id: string) => {
    if (!accessScope.isAdmin && !allowedPipelineIds?.has(id)) return;
    setSelectedPipelineId(id);
    setStep('manual');
  };

  const handleManualAssign = async (userId: string) => {
    if (!canUseTeamDistribution || !selectedPipelineId || isProcessing) return;
    if (!accessScope.isAdmin && !allowedPipelineIds?.has(selectedPipelineId)) return;
    const selectedUser = availableUsers.find((user) => user.id === userId);
    const recipientTeams = pipelineTeams.filter(team => team?.members?.some(member => member.user_id === userId));
    const targetTeam = recipientTeams.find(team => team?.id === lead.team_id) || recipientTeams[0];
    if (!selectedUser || !targetTeam) {
      toast.error('Escolha um responsável de uma equipe vinculada ao funil.');
      return;
    }
    let operation: ReturnType<typeof captureDistribution>;
    try { operation = captureDistribution(); } catch { return; }
    setIsProcessing(true);

    try {
      // Find first stage of target pipeline
      const sortedStages = [...stages].sort((a, b) => (a.position || 0) - (b.position || 0));
      const firstStageId = sortedStages[0]?.id;

      if (!firstStageId) {
        throw new Error('Não foi possível encontrar o estágio inicial desta pipeline.');
      }

      const leadUpdate: LeadDistributionUpdate = {
        id: lead.id,
        pipeline_id: selectedPipelineId,
        stage_id: firstStageId,
        assigned_user_id: userId,
        ...(targetTeam.id === lead.team_id ? {} : { team_id: targetTeam.id }),
        expectedUpdatedAt: lead.updated_at || undefined,
      };

      await updateLead.mutateAsync(leadUpdate);
      if (!operation.isCurrent()) return;

      toast.success(`Lead distribuído com sucesso para ${selectedUser.name || selectedUser.email || 'o novo responsável'}`);
      setOpen(false);
      if (refetchStages) refetchStages();
    } catch (error: unknown) {
      if (!operation.isCurrent()) return;
      toast.error('Erro ao distribuir lead: ' + getErrorMessage(error));
    } finally {
      if (operation.isCurrent()) setIsProcessing(false);
    }
  };

  const handleAutomaticDistribute = async () => {
    if (!canUseQueueDistribution || automaticInFlight.current || isProcessing) return;
    let command = pendingAutomatic;
    if (!command) {
      const queue = activeQueues.find(item => item.id === roundRobinId);
      if (!queue || queuesQuery.isError || queuesQuery.isFetching || !lead.updated_at) return;
      let operation: ReturnType<typeof captureDistribution>;
      try { operation = captureDistribution(captureQueueOperation); } catch { return; }
      command = {
        input: {
          operationId: crypto.randomUUID(),
          roundRobinId: queue.id,
          targets: [{ leadId: lead.id, expectedUpdatedAt: lead.updated_at }],
        },
        isCurrent: operation.isCurrent,
        queueName: queue.name,
      };
    }
    if (!command.isCurrent() || command.input.targets[0]?.leadId !== lead.id) {
      setPendingAutomatic(null);
      setRoundRobinId('');
      return;
    }
    automaticInFlight.current = true;
    setPendingAutomatic(command);
    setIsProcessing(true);

    try {
      const [result] = await leadActions.redistribute(command.input, command.isCurrent);
      if (!command.isCurrent()) return;
      if (result.reason === 'retry_required') {
        toast.error('A distribuição ainda não foi confirmada. Tente novamente para conferir o mesmo envio.');
        return;
      }
      setPendingAutomatic(null);
      if (!result.success) {
        toast.error(queueRejection[result.reason] || 'Não foi possível distribuir este lead pela fila selecionada.');
        return;
      }
      toast.success(result.reason === 'same_assignee'
        ? 'O lead já está com o responsável da vez.'
        : `Lead distribuído pela fila ${command.queueName}.`);
      setStep('mode');
      setRoundRobinId('');
      setOpen(false);
      if (refetchStages) refetchStages();
    } catch (error: unknown) {
      if (!command.isCurrent()) return;
      if (error instanceof VimobAPIError && error.status >= 400 && error.status < 500 && error.status !== 408) {
        setPendingAutomatic(null);
        toast.error(getErrorMessage(error));
      } else {
        toast.error('Não foi possível confirmar a distribuição. Tente novamente para conferir o mesmo envio.');
      }
    } finally {
      automaticInFlight.current = false;
      setIsProcessing(false);
    }
  };

  const resetState = () => {
    setStep(pendingAutomatic && canUseQueueDistribution ? 'automatic' : 'mode');
    setSelectedPipelineId(null);
    setSearchQuery('');
    setQueuePickerOpen(false);
    setRoundRobinId(pendingAutomatic?.input.roundRobinId || '');
  };

  const queuesUnavailable = queuesQuery.isFetching || queuesQuery.isError;
  const selectedQueueIsActive = activeQueues.some(queue => queue.id === roundRobinId);

  const content = (
    <Popover open={open} onOpenChange={(val) => {
      if (isProcessing && step === 'automatic') return;
      setOpen(val);
      if (!val) resetState();
    }}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" className="h-7 gap-1 rounded-[6px] border-0 bg-[var(--app-surface-solid)] px-2.5 text-xs font-[200]! shadow-none [&_svg]:size-3.5">
          <Users strokeWidth={1.5} />
          Mudar de funil ou distribuir
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="max-h-[var(--radix-popover-content-available-height)] w-[min(380px,calc(100vw-2rem))] overflow-y-auto overscroll-contain rounded-[8px] border-0 bg-[var(--app-surface-solid)] p-0 shadow-sm touch-pan-y"
        onWheelCapture={event => event.stopPropagation()}
        onTouchMoveCapture={event => event.stopPropagation()}
      >
        <div className="px-3 pb-1 pt-2.5">
          <div className="flex items-center gap-1">
            {step !== 'mode' && (
              <Button variant="ghost" size="icon" aria-label="Voltar" className="h-6 w-6 [&_svg]:size-3.5" onClick={() => setStep(step === 'manual' ? 'pipeline' : 'mode')} disabled={isProcessing || Boolean(pendingAutomatic)}>
                <ChevronLeft strokeWidth={1.5} />
              </Button>
            )}
            <h4 className="text-[10px] uppercase tracking-[0.06em] text-[var(--app-text-tertiary)]">
              {step === 'pipeline' && 'Selecionar funil'}
              {step === 'mode' && 'Modo de distribuição'}
              {step === 'manual' && 'Distribuir manualmente'}
              {step === 'automatic' && 'Fila de distribuição'}
            </h4>
          </div>
        </div>

        <div className="p-2">
          {step === 'pipeline' && canUseTeamDistribution && (
            <div role="group" aria-label="Funis disponíveis" className="max-h-[min(400px,52dvh)] space-y-1 overflow-y-auto overscroll-contain touch-pan-y">
              {pipelinesLoading ? (
                <div className="flex items-center justify-center p-4">
                  <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                </div>
              ) : (
                visiblePipelines.map(p => (
                  <button
                    key={p.id}
                    onClick={() => handlePipelineSelect(p.id)}
                    className={cn(
                      'flex w-full items-center justify-between gap-1 rounded-[6px] p-2.5 text-left transition-colors hover:bg-[var(--app-surface-hover)]',
                      lead.pipeline_id === p.id && 'bg-[var(--app-surface-soft)]'
                    )}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-[200]!">{p.name}</p>
                      {lead.pipeline_id === p.id && <span className="text-[10px] text-[var(--app-text-tertiary)]">Funil atual</span>}
                    </div>
                    <ChevronRight strokeWidth={1.5} className="size-3.5 text-muted-foreground" />
                  </button>
                ))
              )}
              {!pipelinesLoading && visiblePipelines.length === 0 && (
                <div className="px-2.5 py-3 text-center text-xs font-light text-[var(--app-text-secondary)]">
                  Nenhum funil liberado para sua equipe.
                </div>
              )}
            </div>
          )}

          {step === 'mode' && (
            <div className="space-y-1.5 p-1">
              {canUseTeamDistribution && <Button
                variant="ghost"
                className="h-auto min-h-12 w-full justify-start gap-2 rounded-[8px] border-0 bg-[var(--app-surface-soft)] px-2.5 py-1.5 text-xs font-[200]! hover:bg-[var(--app-surface-hover)] [&_svg]:size-3.5"
                onClick={() => setStep('pipeline')}
                disabled={isProcessing}
              >
                <span className="flex size-7 shrink-0 items-center justify-center rounded-[6px] bg-[var(--app-surface-solid)] text-[var(--app-text-secondary)]">
                  <UserCheck strokeWidth={1.5} />
                </span>
                <span className="min-w-0 whitespace-normal text-left">
                  <span className="block text-xs font-[200]!">Distribuir manualmente</span>
                  <span className="block text-[10px] text-[var(--app-text-tertiary)]">Escolher funil e responsável</span>
                </span>
              </Button>}

              {canUseQueueDistribution && (
                <Button
                  variant="ghost"
                  className="h-auto min-h-12 w-full justify-start gap-2 rounded-[8px] border-0 bg-[var(--app-surface-soft)] px-2.5 py-1.5 text-xs font-[200]! hover:bg-[var(--app-surface-hover)] [&_svg]:size-3.5"
                  onClick={() => setStep('automatic')}
                  disabled={isProcessing}
                >
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-[6px] bg-[var(--app-surface-solid)] text-[var(--app-text-secondary)]">
                    <Shuffle strokeWidth={1.5} />
                  </span>
                  <span className="min-w-0 whitespace-normal text-left">
                    <span className="block text-xs font-[200]!">Distribuir automaticamente</span>
                    <span className="block text-[10px] text-[var(--app-text-tertiary)]">Escolher a fila no funil atual</span>
                  </span>
                </Button>
              )}
            </div>
          )}

          {step === 'automatic' && canUseQueueDistribution && (
            <div className="space-y-2 p-1">
              <p className="text-xs font-light text-[var(--app-text-secondary)]">
                A fila escolhe o responsável. O lead permanece no funil e na etapa atuais.
              </p>
              <div className="space-y-1">
                <Label htmlFor={queueInputId} className="text-xs font-[200]!">Fila de distribuição</Label>
                <Popover open={queuePickerOpen && !queuesUnavailable} onOpenChange={setQueuePickerOpen}>
                  <PopoverTrigger asChild>
                    <Button
                      id={queueInputId}
                      type="button"
                      variant="ghost"
                      aria-label="Fila de distribuição"
                      disabled={isProcessing || Boolean(pendingAutomatic) || queuesUnavailable || activeQueues.length === 0}
                      className="h-10 min-w-0 w-full justify-start gap-1 rounded-[6px] bg-[var(--app-surface-soft)] px-2.5 text-xs font-[200]! text-[var(--app-text-secondary)] sm:h-8 [&_svg]:size-3.5"
                    >
                      <Shuffle strokeWidth={1.5} />
                      <span className="truncate">{pendingAutomatic?.queueName || activeQueues.find(queue => queue.id === roundRobinId)?.name || 'Selecione uma fila'}</span>
                      <ChevronDown strokeWidth={1.5} className="ml-auto" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent
                    align="start"
                    collisionPadding={12}
                    className="w-[var(--radix-popover-trigger-width)] overflow-hidden rounded-[8px] border-0 bg-[var(--app-surface-solid)] p-1 shadow-sm"
                    onWheelCapture={event => event.stopPropagation()}
                    onTouchMoveCapture={event => event.stopPropagation()}
                  >
                    <Command filter={commandSearchFilter} className="bg-transparent [&_[cmdk-input-wrapper]]:mx-1 [&_[cmdk-input-wrapper]]:rounded-[6px] [&_[cmdk-input-wrapper]]:border-0 [&_[cmdk-input-wrapper]]:bg-[var(--app-surface-soft)] [&_[cmdk-input-wrapper]]:px-2 [&_[cmdk-input-wrapper]_svg]:mr-1 [&_[cmdk-input-wrapper]_svg]:size-3.5 [&_[cmdk-input-wrapper]_svg]:[stroke-width:1.5]">
                      <CommandInput aria-label="Buscar fila de distribuição" placeholder="Buscar fila..." className="h-10 py-0 text-base font-[200]! sm:h-8 sm:text-xs" />
                      <CommandList className="max-h-[min(240px,48dvh)] overflow-y-auto overscroll-contain p-1 touch-pan-y">
                        <CommandEmpty className="px-2 py-3 text-center text-xs font-[200]! text-[var(--app-text-tertiary)]">Nenhuma fila encontrada.</CommandEmpty>
                        {activeQueues.map(queue => (
                          <CommandItem
                            key={queue.id}
                            value={queue.id}
                            keywords={[queue.name]}
                            onSelect={() => { setRoundRobinId(queue.id); setQueuePickerOpen(false); }}
                            className="min-h-10 cursor-pointer gap-1 rounded-[6px] px-2 py-1 text-xs font-[200]! sm:min-h-8"
                          >
                            <span className="min-w-0 flex-1 truncate">{queue.name}</span>
                            {queue.id === roundRobinId && <Check aria-hidden="true" strokeWidth={1.5} className="size-3.5 shrink-0" />}
                          </CommandItem>
                        ))}
                      </CommandList>
                    </Command>
                  </PopoverContent>
                </Popover>
              </div>
              {!pendingAutomatic && (queuesQuery.isFetching ? (
                <p role="status" className="text-xs text-muted-foreground">Carregando filas...</p>
              ) : queuesQuery.isError ? (
                <div className="flex items-center justify-between gap-1">
                  <p role="alert" className="text-xs text-destructive">Não foi possível carregar as filas.</p>
                  <Button type="button" variant="ghost" size="sm" className="h-8 text-xs font-[200]!" onClick={() => void queuesQuery.refetch()}>
                    Tentar novamente
                  </Button>
                </div>
              ) : activeQueues.length === 0 && (
                <p role="status" className="text-xs text-muted-foreground">Nenhuma fila de distribuição ativa.</p>
              ))}
              {!lead.updated_at && !pendingAutomatic && <p role="status" className="text-xs text-muted-foreground">Reabra o lead para carregar a revisão antes de distribuir.</p>}
              <div className="flex justify-end">
                <Button
                  type="button"
                  size="sm"
                  className="h-7 rounded-[6px] px-2.5 text-xs font-[200]! shadow-none"
                  disabled={isProcessing || (!pendingAutomatic && (queuesUnavailable || !selectedQueueIsActive || !lead.updated_at))}
                  onClick={handleAutomaticDistribute}
                >
                  {isProcessing ? 'Distribuindo...' : pendingAutomatic ? 'Tentar novamente' : 'Distribuir pela fila'}
                </Button>
              </div>
            </div>
          )}

          {step === 'manual' && canUseTeamDistribution && (
            <div className="space-y-2">
              <div className="space-y-1.5 rounded-[8px] bg-[var(--app-surface-soft)] px-3 py-2">
                <p className="text-[10px] uppercase tracking-[0.06em] text-[var(--app-text-tertiary)]">Funil selecionado</p>
                <p className="break-words text-xs font-normal text-[var(--app-text-primary)]">{selectedPipeline?.name}</p>
                {pipelineTeams.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {pipelineTeams.map(t => (
                      <Badge key={t?.id} variant="secondary" className="h-auto max-w-full whitespace-normal rounded-full border-0 bg-[var(--app-surface-solid)] px-2 py-0.5 text-[10px] font-light text-[var(--app-text-secondary)]">
                        {t?.name}
                      </Badge>
                    ))}
                  </div>
                )}
              </div>

              <div className="relative">
                <Search aria-hidden="true" strokeWidth={1.5} className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  aria-label="Buscar responsável"
                  placeholder="Buscar usuário..."
                  className="h-10 rounded-[6px] border-0 bg-[var(--app-surface-soft)] pl-8 pr-2.5 text-base font-[200]! shadow-none sm:h-8 sm:text-xs"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>

              <div role="group" aria-label="Responsáveis disponíveis" className="max-h-[min(400px,52dvh)] overflow-y-auto overscroll-contain touch-pan-y">
                <div className="space-y-1 py-1">
                  {filteredUsers.length === 0 ? (
                    <div className="px-2.5 py-3 text-center text-xs font-light text-[var(--app-text-secondary)]">
                      Nenhum usuário encontrado
                    </div>
                  ) : (
                    filteredUsers.map(user => (
                      <button
                        key={user.id}
                        onClick={() => handleManualAssign(user.id)}
                        disabled={isProcessing}
                        className={cn(
                          'flex min-h-10 w-full items-center gap-1 rounded-[6px] px-2 py-1 text-left transition-colors hover:bg-[var(--app-surface-hover)] sm:min-h-8',
                          lead.assigned_user_id === user.id && "bg-primary/5"
                        )}
                      >
                        <Avatar className="size-6 shrink-0">
                          <AvatarImage src={user.avatar_url || undefined} />
                          <AvatarFallback className="text-[10px]">
                            {getDisplayInitial(user.name)}
                          </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-[200]!">{formatPersonDisplayName(user.name)}</p>
                          <p className="truncate text-[10px] font-light text-[var(--app-text-tertiary)]">{user.email}</p>
                        </div>
                        {lead.assigned_user_id === user.id && (
                          <Check strokeWidth={1.5} className="size-3.5 shrink-0 text-primary" />
                        )}
                        {isProcessing && <Loader2 strokeWidth={1.5} className="size-3.5 animate-spin text-muted-foreground" />}
                      </button>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
  return wrap ? wrap(content) : content;
}
