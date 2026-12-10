import { useState } from 'react';
import { CircleDot, Trophy, XCircle } from 'lucide-react';
import { LeadFormSegmented, LEAD_FORM_OPTIONS } from '@/components/features/leads/lead-form/LeadFormSection';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { TagSelector } from '@/components/ui/tag-selector';
import { getPipelineStageColorStyle } from '@/config/pipeline-stage-colors';
import type { LeadFormData, LeadFormErrors, UpdateLeadFormField } from '@/components/features/leads/lead-form/lead-form-data';
import type { Stage } from '@/hooks/use-stages';
import type { Team } from '@/hooks/use-teams';
import type { User as AssignableUser } from '@/hooks/use-users';

export const dealStatusOptions = [
  { value: 'open', label: 'Aberto', icon: CircleDot, color: 'text-blue-500' },
  { value: 'won', label: 'Ganho', icon: Trophy, color: 'text-green-500' },
  { value: 'lost', label: 'Perdido', icon: XCircle, color: 'text-red-500' },
];

type LeadManagementFieldsProps = {
  formData: Pick<LeadFormData, 'team_id' | 'assigned_user_id' | 'deal_status' | 'lost_reason' | 'pipeline_id' | 'stage_id' | 'tag_ids' | 'auto_distribute'>;
  errors: Pick<LeadFormErrors, 'lost_reason'>;
  isSubmitting: boolean;
  canSelectTeam: boolean;
  canUploadAttachments: boolean;
  fieldIdPrefix: string;
  teams: Pick<Team, 'id' | 'name' | 'is_active'>[];
  users: Pick<AssignableUser, 'id' | 'name'>[];
  pipelines: { id: string; name: string }[];
  stages: Pick<Stage, 'id' | 'name' | 'color'>[];
  onScopeChange: (value: string) => void;
  updateField: UpdateLeadFormField;
  currentUserId?: string;
  /** Leaving the owner empty lets the pipeline's roleta pick one when the lead is created. */
  canAutoDistribute: boolean;
};

type AssignmentMode = 'me' | 'pick' | 'auto';

export function LeadManagementFields({
  formData,
  errors,
  isSubmitting,
  canSelectTeam,
  canUploadAttachments,
  fieldIdPrefix,
  teams,
  users,
  pipelines,
  stages,
  onScopeChange,
  updateField,
  currentUserId,
  canAutoDistribute,
}: LeadManagementFieldsProps) {
  const [picking, setPicking] = useState(false);
  const canPickMe = Boolean(currentUserId && users.some((user) => user.id === currentUserId));
  const mode: AssignmentMode = formData.auto_distribute ? 'auto'
    : picking || !canPickMe || formData.assigned_user_id !== currentUserId ? 'pick' : 'me';
  const changeMode = (next: AssignmentMode) => {
    setPicking(next === 'pick');
    if (next === 'auto') {
      updateField('auto_distribute', true);
      updateField('assigned_user_id', '');
      return;
    }
    updateField('auto_distribute', false);
    if (next === 'me' && currentUserId) updateField('assigned_user_id', currentUserId);
  };
  return (
    <div className="grid gap-2.5 sm:grid-cols-2">
      <div className="space-y-1.5">
        <Label>Funil</Label>
        <Select
          disabled={isSubmitting}
          value={formData.pipeline_id}
          onValueChange={(v) => {
            updateField('pipeline_id', v);
            updateField('stage_id', '');
          }}
        >
          <SelectTrigger>
            <SelectValue placeholder="Selecione o funil" />
          </SelectTrigger>
          <SelectContent className={LEAD_FORM_OPTIONS}>
            {pipelines.map(p => (
              <SelectItem key={p.id} value={p.id}>
                {p.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1.5">
        <Label>Etapa</Label>
        <Select
          value={formData.stage_id}
          onValueChange={(v) => updateField('stage_id', v)}
          disabled={isSubmitting || !formData.pipeline_id}
        >
          <SelectTrigger>
            <SelectValue placeholder="Selecione a etapa" />
          </SelectTrigger>
          <SelectContent className={LEAD_FORM_OPTIONS}>
            {stages.map(s => (
              <SelectItem key={s.id} value={s.id}>
                <div className="flex items-center gap-2">
                  <div
                    className="h-2.5 w-2.5 rounded-full"
                     style={getPipelineStageColorStyle(s.color)}
                  />
                  {s.name}
                </div>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {canSelectTeam && (
        <div className="space-y-1.5">
          <Label>Equipe</Label>
          <Select
            disabled={isSubmitting}
            value={formData.team_id || 'personal'}
            onValueChange={onScopeChange}
          >
            <SelectTrigger>
              <SelectValue placeholder="Selecione o escopo" />
            </SelectTrigger>
            <SelectContent className={LEAD_FORM_OPTIONS}>
              <SelectItem value="personal">Pessoal</SelectItem>
              {teams.filter((team) => team.is_active !== false).map((team) => (
                <SelectItem key={team.id} value={team.id}>{team.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      <div className="space-y-1.5">
        <Label>Situação</Label>
        <Select
          disabled={isSubmitting}
          value={formData.deal_status}
          onValueChange={(v) => updateField('deal_status', v)}
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent className={LEAD_FORM_OPTIONS}>
            {dealStatusOptions.map(opt => (
              <SelectItem key={opt.value} value={opt.value} disabled={opt.value === 'won' && !canUploadAttachments}>
                <div className="flex items-center gap-2">
                  <opt.icon className={`h-3.5 w-3.5 ${opt.color}`} />
                  {opt.label}
                </div>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {formData.deal_status === 'lost' && (
          <div className="mt-3 space-y-1.5">
            <Label htmlFor={`${fieldIdPrefix}-lost-reason`}>Motivo da perda *</Label>
            <Input
              id={`${fieldIdPrefix}-lost-reason`}
              value={formData.lost_reason}
              onChange={(event) => updateField('lost_reason', event.target.value)}
              placeholder="Ex.: sem retorno, valor ou desistência"
              maxLength={300}
              aria-invalid={Boolean(errors.lost_reason)}
            />
            {errors.lost_reason && (
              <p className="text-xs font-medium text-destructive" role="alert">{errors.lost_reason}</p>
            )}
          </div>
        )}
      </div>
      <div className="space-y-1.5 sm:col-span-2">
        <Label>Quem atende</Label>
        <LeadFormSegmented label="Quem atende" value={mode} disabled={isSubmitting} onChange={changeMode}
          options={[
            { value: 'me', label: 'Eu', disabled: !canPickMe },
            { value: 'pick', label: 'Escolher corretor' },
            ...(canAutoDistribute ? [{ value: 'auto' as const, label: 'Roleta do funil' }] : []),
          ]} />
        {mode === 'auto' && (
          <p className="text-xs font-light text-[var(--app-text-tertiary)]">A roleta configurada no funil escolhe o corretor quando o lead for criado. Sem roleta no funil, ele fica sem responsável.</p>
        )}
      </div>
      {mode === 'pick' && (
      <div className="space-y-1.5 sm:col-span-2">
        <Label>Responsável</Label>
        <Select
          disabled={isSubmitting}
          value={formData.assigned_user_id}
          onValueChange={(v) => updateField('assigned_user_id', v)}
        >
          <SelectTrigger>
            <SelectValue placeholder="Selecione o responsável" />
          </SelectTrigger>
          <SelectContent className={LEAD_FORM_OPTIONS}>
            {users.map(user => (
              <SelectItem key={user.id} value={user.id}>
                {user.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      )}
      <div className="space-y-1.5 sm:col-span-2">
        <Label>Tags</Label>
        <TagSelector
          disabled={isSubmitting}
          selectedTagIds={formData.tag_ids}
          onSelectTag={(tagId) => {
            if (!formData.tag_ids.includes(tagId)) {
              updateField('tag_ids', [...formData.tag_ids, tagId]);
            }
          }}
          onRemoveTag={(tagId) => {
            updateField('tag_ids', formData.tag_ids.filter(id => id !== tagId));
          }}
          placeholder="Adicionar tags..."
          triggerClassName="h-[34px] w-full justify-start rounded-[6px] border-0 bg-[var(--app-surface-solid)] px-3 !text-[12px] font-light"
          contentClassName="[&_button]:!text-[12px] [&_input]:!text-[12px] [&_p]:!text-[12px]"
        />
      </div>
    </div>
  );
}
