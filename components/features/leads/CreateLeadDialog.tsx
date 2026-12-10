import { useState, useEffect, useLayoutEffect, useCallback, useId, useMemo, useRef } from 'react';
import { isValidE164Phone } from '@/lib/phone-utils';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import { useQueryClient } from '@tanstack/react-query';
import { leadAttachmentsAPI } from '@/lib/api/lead-attachments';
import { buildLeadEditFields, changedLeadFields, getLeadDraftKey, postCreateQualification, shouldInitializeLeadForm, uploadLeadFiles } from '@/lib/lead-edit-session';
import { LeadAttachmentRecovery } from '@/components/features/leads/LeadAttachmentRecovery';
import { captureLeadRequestIntent } from '@/lib/lead-request-intent';
import { getGlobalSignOutSessionId } from '@/lib/auth/global-sign-out';
import { contactImportScopeKey, createLeadImportScope } from '@/lib/lead-import-scope';
import { isDefinitiveLeadReadDenial } from '@/lib/lead-read-access';
import { requiresWonLeadFinancialReview, WON_LEAD_FINANCIAL_REVIEW_MESSAGE } from '@/components/features/leads/lead-detail/financial-review';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Briefcase, Check, FileText, Funnel, Home, Loader2, MessageCircle, Target, Undo2, User, X } from 'lucide-react';
import type { PropertyPickerProperty } from '@/components/features/properties/PropertyPickerDialog';
import { useAuth } from '@/contexts/AuthContext';
import { useOrganizationModules } from '@/hooks/use-organization-modules';
import { useUserPermissions } from '@/hooks/use-user-permissions';
import { useOrganizationUsers } from '@/hooks/use-users';
import { usePipelines, useStages } from '@/hooks/use-stages';
import { useSelectedProperties } from '@/hooks/properties/use-selected-properties';
import { useCreateLead, useLead, useLeadSensitiveProfile, useUpdateLead, type Lead } from '@/hooks/use-leads';
import { useTeams } from '@/hooks/use-teams';
import { LeadContactFields } from '@/components/features/leads/lead-form/LeadContactFields';
import { LeadSourceSelect } from '@/components/features/leads/LeadSourceSelect';
import { LeadProfileFields } from '@/components/features/leads/lead-form/LeadProfileFields';
import { LeadInterestFields } from '@/components/features/leads/lead-form/LeadInterestFields';
import { LeadCustomFieldsFields } from '@/components/features/leads/lead-form/LeadCustomFieldsFields';
import { useLeadCustomFieldDefinitions } from '@/hooks/leads/use-lead-custom-fields';
import { saveLeadCustomFieldValues, type LeadCustomFieldValues } from '@/lib/api/lead-custom-fields';
import { EMPTY_LEAD_SEARCH_CRITERIA, hasLeadSearchCriteria, saveLeadSearchCriteria, type LeadSearchCriteria } from '@/lib/api/lead-search-criteria';
import { LeadSearchCriteriaFields } from '@/components/features/leads/lead-form/LeadSearchCriteriaFields';
import { LeadManagementFields, dealStatusOptions } from '@/components/features/leads/lead-form/LeadManagementFields';
import { LeadQualificationFields } from '@/components/features/leads/lead-form/LeadQualificationFields';
import { LeadNotesFields } from '@/components/features/leads/lead-form/LeadNotesFields';
import { LeadPhoneMatchNotice } from '@/components/features/leads/lead-form/LeadPhoneMatchNotice';
import { LEAD_FORM_SECTIONS, LeadFormSection, leadFormSectionDomId, type LeadFormSectionId } from '@/components/features/leads/lead-form/LeadFormSection';
import { useIsMobile } from '@/hooks/use-mobile';
import { buildLeadFormData, formatCurrencyInput, isFormEmpty, parseCurrencyInput, type EditableLead, type LeadFormData, type LeadFormErrors } from '@/components/features/leads/lead-form/lead-form-data';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const createFormSections = [
  ...LEAD_FORM_SECTIONS.filter(({ id }) => id === 'basic' || id === 'management'),
  ...LEAD_FORM_SECTIONS.filter(({ id }) => id !== 'basic' && id !== 'management'),
];

function removeLeadDraft(key: string | null) {
  if (!key) return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Storage can be unavailable in restricted browser contexts.
  }
}

interface CreateLeadDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultStageId?: string | null;
  defaultPipelineId?: string | null;
  contactPhone?: string | null;
  contactName?: string | null;
  conversationId?: string | null;
  expectedPreviousLeadId?: string | null;
  confirmHistoryLink?: true;
  futureOnly?: true;
  lead?: EditableLead | null;
  onSaved?: (lead: Lead) => void;
  onCreated?: (leadId: string) => void;
  accessBlocked?: boolean;
  accessPending?: boolean;
}

const MAX_PENDING_ATTACHMENTS = 10;
const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;

function omitBasicErrors(errors: LeadFormErrors) {
  const next = { ...errors };
  delete next.name;
  delete next.contact;
  delete next.phone;
  delete next.email;
  return next;
}

export function CreateLeadDialog({
  open,
  onOpenChange,
  defaultStageId,
  defaultPipelineId,
  contactPhone,
  contactName,
  conversationId,
  expectedPreviousLeadId,
  confirmHistoryLink,
  futureOnly,
  lead: leadSummary,
  onSaved,
  onCreated,
  accessBlocked = false,
  accessPending = false,
}: CreateLeadDialogProps) {
  const { activeOrganization, profile, user, session } = useAuth();
  const [submissionScope] = useState(createLeadImportScope);
  const submissionScopeKey = open && !accessBlocked ? JSON.stringify([contactImportScopeKey(activeOrganization.organizationId, user?.id, getGlobalSignOutSessionId(session)), leadSummary?.id ?? null]) : null;
  useLayoutEffect(() => submissionScope.activate(submissionScopeKey), [submissionScope, submissionScopeKey]);
  const fieldIdPrefix = useId();
  const { hasPermission } = useUserPermissions();
  const canUploadAttachments = hasPermission('lead_operate');
  const { hasModule } = useOrganizationModules();
  const { data: allUsers = [] } = useOrganizationUsers();
  const allAssignableUsers = hasPermission('lead_operate') ? allUsers : allUsers.filter(u => u.id === profile?.id);
  const canSelectTeam = hasPermission('lead_view_all') || hasPermission('lead_view_team');
  const { data: teams = [] } = useTeams({ enabled: open && canSelectTeam });
  const hasPropertiesModule = hasModule('properties');
  const canViewProperties =
    hasPropertiesModule &&
    (hasPermission('property_view') || hasPermission('property_manage'));
  const [activeTab, setActiveTab] = useState('basic');
  const { data: pipelines = [] } = usePipelines();
  const [pickedProperties, setPickedProperties] = useState<{ organizationId: string | null | undefined; items: PropertyPickerProperty[] }>({ organizationId: activeOrganization.organizationId, items: [] });
  const createLead = useCreateLead();
  const queryClient = useQueryClient();
  const updateLead = useUpdateLead();
  const isEditMode = Boolean(leadSummary?.id);
  const { data: persistedLead, isLoading: isLoadingPersistedLead, error: persistedLeadError } = useLead(isEditMode ? leadSummary?.id || null : null);
  const editReadDenied = isEditMode && (isDefinitiveLeadReadDenial(persistedLeadError) || persistedLead?.can_operate === false || !hasPermission('lead_operate'));
  const {
    data: sensitiveProfile,
    isLoading: isLoadingSensitiveProfile,
    isError: sensitiveProfileError,
  } = useLeadSensitiveProfile(isEditMode ? leadSummary?.id || null : null, { enabled: open && isEditMode && !editReadDenied });
  const isLoadingEditLead = isEditMode && (isLoadingPersistedLead || isLoadingSensitiveProfile);
  const editableLead = useMemo<EditableLead | null>(() => {
    if (!isEditMode || !leadSummary) return null;
    if (!persistedLead) return leadSummary;
    return {
      ...leadSummary,
      ...persistedLead,
      tags: leadSummary.tags?.length ? leadSummary.tags : persistedLead.tags,
    };
  }, [isEditMode, leadSummary, persistedLead]);

  // Form state
  const [draftRestored, setDraftRestored] = useState(false);

  const draftKey = !isEditMode ? getLeadDraftKey(user?.id, activeOrganization.organizationId, defaultPipelineId, defaultStageId) : null;
  const formIdentity = `${activeOrganization.organizationId}:${user?.id}:${leadSummary?.id || 'new'}:${draftKey || ''}:${conversationId || ''}`;
  // The organization's own lead fields are asked when creating; the card edits them afterwards.
  const customFieldDefinitions = useLeadCustomFieldDefinitions({ enabled: open && !isEditMode });
  const customFields = !isEditMode ? customFieldDefinitions.data ?? [] : [];
  const [customDraft, setCustomDraft] = useState<{ identity: string; values: LeadCustomFieldValues }>({ identity: '', values: {} });
  const customValues: LeadCustomFieldValues = customDraft.identity === formIdentity ? customDraft.values : {};
  const showCustomFields = customFields.length > 0;
  const customSectionLabel = showCustomFields && !hasPropertiesModule ? 'Dados do cadastro' : null;
  // Saved beside the lead right after it is created. This lives outside the submit
  // handler on purpose: the create command and its receipt stay exactly as they were.
  const createdLead = createLead.data;
  const customSavedForLeadRef = useRef<string | null>(null);
  useEffect(() => {
    const organizationId = activeOrganization.organizationId;
    if (isEditMode || !createdLead?.id || !organizationId || customSavedForLeadRef.current === createdLead.id) return;
    customSavedForLeadRef.current = createdLead.id;
    const entries = Object.entries(customValues).filter(([key, value]) => value.trim() && customFields.some((field) => field.key === key));
    if (entries.length === 0) return;
    const lead = 'lead' in createdLead ? createdLead.lead : createdLead;
    if (lead?.can_operate !== true) {
      toast.warning('Lead criado. Os dados do cadastro não foram salvos porque o lead foi para outro responsável.');
      return;
    }
    void saveLeadCustomFieldValues(organizationId, createdLead.id, Object.fromEntries(entries))
      .then(() => queryClient.invalidateQueries({ queryKey: ['lead-custom-field-values', organizationId] }))
      .catch(() => { toast.warning('Lead criado, mas os dados do cadastro não foram salvos. Complete pelo card.'); })
      .finally(() => setCustomDraft({ identity: '', values: {} }));
  });

  // What the lead is looking for (type, place, value, rooms…) follows the same path: asked here,
  // saved beside the lead right after it is created, edited afterwards in the card.
  const [criteriaDraft, setCriteriaDraft] = useState<{ identity: string; criteria: LeadSearchCriteria }>({ identity: '', criteria: EMPTY_LEAD_SEARCH_CRITERIA });
  const searchCriteria = criteriaDraft.identity === formIdentity ? criteriaDraft.criteria : EMPTY_LEAD_SEARCH_CRITERIA;
  const criteriaSavedForLeadRef = useRef<string | null>(null);
  useEffect(() => {
    const organizationId = activeOrganization.organizationId;
    if (isEditMode || !createdLead?.id || !organizationId || criteriaSavedForLeadRef.current === createdLead.id) return;
    criteriaSavedForLeadRef.current = createdLead.id;
    if (!hasLeadSearchCriteria(searchCriteria)) return;
    const lead = 'lead' in createdLead ? createdLead.lead : createdLead;
    if (lead?.can_operate !== true) {
      toast.warning('Lead criado. O que ele procura não foi salvo porque o lead foi para outro responsável.');
      return;
    }
    void saveLeadSearchCriteria(organizationId, createdLead.id, searchCriteria)
      .then(() => queryClient.invalidateQueries({ queryKey: ['lead-search-criteria', organizationId] }))
      .catch(() => { toast.warning('Lead criado, mas o que ele procura não foi salvo. Complete pela aba Imóveis do card.'); })
      .finally(() => setCriteriaDraft({ identity: '', criteria: EMPTY_LEAD_SEARCH_CRITERIA }));
  });

  const getEmptyFormData = useCallback(() => buildLeadFormData({
    editableLead,
    currentUserProfileId: profile?.id,
    defaultPipelineId,
    defaultStageId,
    cpf: sensitiveProfile?.cpf,
    rg: sensitiveProfile?.rg,
  }), [editableLead, profile?.id, defaultPipelineId, defaultStageId, sensitiveProfile?.cpf, sensitiveProfile?.rg]);

  const [formData, setFormData] = useState(getEmptyFormData);
  const initializedFormRef = useRef<string | null>(null);
  const [hydratedFormIdentity, setHydratedFormIdentity] = useState<string | null>(null);
  const editBaseFormRef = useRef(formData);
  // Same snapshot as editBaseFormRef, kept in state so the footer can count changes while rendering.
  const [editBaseForm, setEditBaseForm] = useState<LeadFormData | null>(null);
  const editBaseLeadRef = useRef<Lead | null>(null);
  const [editBaseVersion, setEditBaseVersion] = useState<Lead['updated_at']>();
  const [reloadEditOpen, setReloadEditOpen] = useState(false);
  const [attachmentRecovery, setAttachmentRecovery] = useState<{ leadId: string; files: File[]; canUpload: boolean; onFinish: () => void } | null>(null);
  const { properties: selectedProperties, isLoading: propertiesLoading } = useSelectedProperties(
    formData.interest_property_ids, canViewProperties && open,
  );
  const properties = [...new Map([...selectedProperties, ...(pickedProperties.organizationId === activeOrganization.organizationId ? pickedProperties.items : [])].map(property => [property.id, property])).values()];
  const [pendingAttachments, setPendingAttachments] = useState<File[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Keep the retained lifetime pin here; extract this legacy form's submission controller into hooks/leads separately.
  const submissionAttemptRef = useRef<object | null>(null);
  const submissionMountedRef = useRef(false);
  useLayoutEffect(() => {
    submissionMountedRef.current = true;
    return () => { submissionMountedRef.current = false; };
  }, []);
  const selectedTeam = teams.find((team) => team.id === formData.team_id);
  const selectedTeamUserIds = new Set((selectedTeam?.members || []).map((member) => member.user_id));
  const users = formData.team_id
    ? allAssignableUsers.filter((user) => selectedTeamUserIds.has(user.id))
    : allAssignableUsers;
  const [errors, setErrors] = useState<LeadFormErrors>({});
  const mobile = useIsMobile() === true;
  const [openSections, setOpenSections] = useState<LeadFormSectionId[]>([]);
  const [sectionRequest, setSectionRequest] = useState<{ id: LeadFormSectionId; fieldId?: string } | null>(null);
  const formBodyRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const body = formBodyRef.current;
    if (!body || !sectionRequest) return;
    const section = body.querySelector(`[data-lead-form-section="${sectionRequest.id}"]`);
    if (!section) return;
    const field = sectionRequest.fieldId ? document.getElementById(sectionRequest.fieldId) : null;
    body.scrollTop += (field || section).getBoundingClientRect().top - body.getBoundingClientRect().top - 8;
    field?.focus({ preventScroll: true });
  }, [sectionRequest]);
  const dialogContentRef = useRef<HTMLDivElement | null>(null);

  // Get stages for selected pipeline
  const { data: stages = [] } = useStages(formData.pipeline_id || undefined);

  // Save draft to localStorage with debounce
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Once the lead exists there is no draft anymore: nothing may write it back until the form is opened again.
  const draftSettledRef = useRef(false);
  useEffect(() => {
    if (!open || !draftKey || draftSettledRef.current || hydratedFormIdentity !== formIdentity) return;

    if (isFormEmpty(formData)) {
      removeLeadDraft(draftKey);
      return;
    }

    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      try {
        localStorage.setItem(draftKey, JSON.stringify({ formData, activeTab }));
      } catch { /* quota exceeded - ignore */ }
    }, 500);

    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [formData, activeTab, open, draftKey, hydratedFormIdentity, formIdentity]);

  // Restore draft or reset form when dialog opens
  /* eslint-disable react-hooks/set-state-in-effect -- Syncs the controlled dialog opening with local draft form state. */
  useEffect(() => {
    if (!open) {
      initializedFormRef.current = null;
      setHydratedFormIdentity(null);
      return;
    }
    const ready = isEditMode ? !isLoadingEditLead && !!persistedLead : pipelines.length > 0;
    if (!shouldInitializeLeadForm(initializedFormRef.current, formIdentity, ready)) return;
    initializedFormRef.current = formIdentity;
    draftSettledRef.current = false;
    setHydratedFormIdentity(formIdentity);
    setAttachmentRecovery(null);
    setOpenSections([]);
    setSectionRequest(null);
    if (open) {
      setDraftRestored(false);
      setErrors({});

      if (isEditMode) {
        if (isLoadingEditLead || !editableLead) return;
        const initial = getEmptyFormData();
        editBaseFormRef.current = initial;
        setEditBaseForm(initial);
        editBaseLeadRef.current = persistedLead ?? null;
        setEditBaseVersion(persistedLead?.updated_at);
        setPendingAttachments([]);
        setFormData(initial);
        setActiveTab('basic');
        return;
      }

      if (contactPhone || contactName || conversationId) {
        const defaultPipeline = pipelines.find(p => p.is_default) || pipelines[0];
        setFormData({
          ...getEmptyFormData(),
          name: contactName || '',
          phone: contactPhone || '',
          conversation_id: conversationId || '',
          source: 'whatsapp',
          pipeline_id: defaultPipelineId || defaultPipeline?.id || '',
          stage_id: defaultStageId || '',
        });
        setActiveTab('basic');
        return;
      }

      if (draftKey) {
        try {
          const saved = localStorage.getItem(draftKey);
          if (saved) {
            const parsed = JSON.parse(saved);
            if (parsed.formData && !isFormEmpty(parsed.formData)) {
              // A draft from a previous WhatsApp flow cannot restore a binding
              // into an ordinary lead creation without a fresh confirmation.
              setFormData({ ...getEmptyFormData(), ...parsed.formData, conversation_id: '' });
              const section = LEAD_FORM_SECTIONS.find(({ id }) => id === parsed.activeTab);
              setActiveTab(section?.id || 'basic');
              if (section && section.id !== 'basic') setOpenSections([section.id]);
              setDraftRestored(true);
              return;
            }
          }
        } catch { /* corrupted data - ignore */ }
      }

      setActiveTab('basic');
      const defaultPipeline = pipelines.find(p => p.is_default) || pipelines[0];
      setFormData({
        ...getEmptyFormData(),
        pipeline_id: defaultPipelineId || defaultPipeline?.id || '',
        stage_id: defaultStageId || '',
      });
    }
  }, [open, pipelines, defaultStageId, defaultPipelineId, draftKey, getEmptyFormData, contactPhone, contactName, conversationId, isEditMode, isLoadingEditLead, editableLead, persistedLead, formIdentity]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const discardDraft = useCallback(() => {
    if (submissionAttemptRef.current || isSubmitting) return;
    removeLeadDraft(draftKey);
    setPendingAttachments([]);
    setDraftRestored(false);
    setActiveTab('basic');
    setOpenSections([]);
    setSectionRequest({ id: 'basic' });
    setErrors({});
    const defaultPipeline = pipelines.find(p => p.is_default) || pipelines[0];
    setFormData({
      ...getEmptyFormData(),
      pipeline_id: defaultPipelineId || defaultPipeline?.id || '',
      stage_id: defaultStageId || '',
    });
  }, [draftKey, pipelines, defaultPipelineId, defaultStageId, getEmptyFormData, isSubmitting, setPendingAttachments, setErrors, setOpenSections, setSectionRequest]);

  const handleOpenChange = useCallback((nextOpen: boolean) => {
    if (!nextOpen && (submissionAttemptRef.current || isSubmitting)) return;
    if (!nextOpen && attachmentRecovery) { attachmentRecovery.onFinish(); return; }
    if (!nextOpen && draftKey && !draftSettledRef.current && !isFormEmpty(formData)) {
      try {
        localStorage.setItem(draftKey, JSON.stringify({ formData, activeTab }));
      } catch { /* quota exceeded - ignore */ }
    }

    onOpenChange(nextOpen);
  }, [activeTab, draftKey, formData, onOpenChange, isSubmitting, attachmentRecovery]);

  // Prevent accidental close on backdrop click when form has data
  const handleInteractOutside = useCallback((e: Event) => {
    if (!isFormEmpty(formData) || pendingAttachments.length > 0) {
      e.preventDefault();
    }
  }, [formData, pendingAttachments.length]);

  // Update stage when pipeline changes
  useEffect(() => {
    if (submissionAttemptRef.current || isSubmitting) return;
    if (formData.pipeline_id && stages.length > 0 && !formData.stage_id) {
      setFormData(prev => submissionAttemptRef.current || isSubmitting ? prev : ({ ...prev, stage_id: stages[0].id }));
    }
  }, [formData.pipeline_id, formData.stage_id, stages, isSubmitting]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (accessBlocked || accessPending || submissionAttemptRef.current || isSubmitting || attachmentRecovery || editReadDenied) return;
    const isCurrentSubmission = submissionScope.capture(submissionScopeKey);
    if (!isCurrentSubmission()) return;

    if (!validateBasicStep()) return;
    if (!validateProfileStep()) return;
    if (!isEditMode && !validateManagementStep()) return;
    if (isEditMode && sensitiveProfileError) {
      toast.error('Não foi possível carregar CPF e RG com segurança. Reabra o formulário e tente novamente.');
      return;
    }
    if (isEditMode && !editBaseLeadRef.current?.updated_at) {
      toast.error('Não foi possível confirmar a versão atual do contato. Reabra a edição.');
      return;
    }
    const editChanges = isEditMode ? changedLeadFields(buildLeadEditFields(editBaseFormRef.current, parseCurrencyInput), buildLeadEditFields(formData, parseCurrencyInput)) : null;
    if (isEditMode && editBaseLeadRef.current && Object.keys(editChanges || {}).length === 0 && pendingAttachments.length === 0) {
      onSaved?.(editBaseLeadRef.current);
      onOpenChange(false);
      return;
    }

    const submittedEditBaseLead = isEditMode && editBaseLeadRef.current ? { ...editBaseLeadRef.current } : null;
    const submissionAttempt = {};
    submissionAttemptRef.current = submissionAttempt;
    setIsSubmitting(true);
    try {
      const requestIntent = captureLeadRequestIntent(user?.id, getGlobalSignOutSessionId(session));
      const initialFeedback = formData.feedback.trim() || (!isEditMode ? formData.message.trim() : '');
      const primaryPropertyId = formData.interest_property_ids[0] || formData.property_id || null;
      const profileInput = {
        personType: formData.person_type,
        gender: formData.gender || undefined,
        socialName: formData.social_name || undefined,
        birthDate: formData.birth_date || undefined,
        cpf: formData.cpf || undefined,
        rg: formData.rg || undefined,
        cnpj: formData.cnpj || undefined,
        corporateName: formData.corporate_name || undefined,
        tradeName: formData.trade_name || undefined,
        stateRegistration: formData.state_registration || undefined,
      };

      const savedResult = isEditMode && editableLead
        ? Object.keys(editChanges || {}).length === 0 ? editBaseLeadRef.current! : await updateLead.mutateAsync({
          id: editableLead.id,
          ...editChanges,
          expectedUpdatedAt: editBaseLeadRef.current?.updated_at,
        })
        : await createLead.mutateAsync({
          name: formData.name,
          phone: formData.phone || undefined,
          email: formData.email || undefined,
          message: initialFeedback || undefined,
          feedback: initialFeedback || undefined,
          pipeline_id: formData.pipeline_id || undefined,
          stage_id: formData.stage_id || undefined,
          assigned_user_id: formData.auto_distribute ? undefined : formData.assigned_user_id || undefined,
          team_id: formData.team_id || undefined,
          tag_ids: formData.tag_ids.length > 0 ? formData.tag_ids : undefined,
          source: formData.source || 'manual',
          conversation_id: formData.conversation_id || undefined,
          expected_previous_lead_id: formData.conversation_id
            ? expectedPreviousLeadId || undefined
            : undefined,
          confirm_history_link: formData.conversation_id
            ? confirmHistoryLink
            : undefined,
          future_only: formData.conversation_id ? futureOnly : undefined,
          cargo: formData.cargo || undefined,
          empresa: formData.empresa || undefined,
          profissao: formData.profissao || undefined,
          renda_familiar: formData.renda_familiar || undefined,
          faixa_valor_imovel: formData.faixa_valor_imovel?.trim() || undefined,
          is_own_resource: typeof formData.is_own_resource === 'boolean' ? formData.is_own_resource : undefined,
          valor_interesse: parseCurrencyInput(formData.valor_interesse),
          property_id: primaryPropertyId || undefined,
          interest_property_ids: formData.interest_property_ids.length > 0 ? formData.interest_property_ids : undefined,
          deal_status: formData.deal_status || 'open',
          lost_reason: formData.deal_status === 'lost' ? formData.lost_reason || undefined : undefined,
          profile: profileInput,
        });

      if (!isEditMode) {
        // The lead was created: drop the draft now, before any later step can leave early.
        draftSettledRef.current = true;
        if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
        removeLeadDraft(draftKey);
      }
      let savedLead = 'lead' in savedResult ? savedResult.lead : savedResult;
      if (!isCurrentSubmission()) return;
      // The create endpoint does not take these answers yet; save them on the new lead right away.
      const qualification = !isEditMode ? postCreateQualification(formData) : null;
      if (qualification) {
        if (savedLead?.can_operate === true && savedLead.updated_at) {
          try {
            savedLead = await updateLead.mutateAsync({ id: savedResult.id, ...qualification, expectedUpdatedAt: savedLead.updated_at });
          } catch {
            toast.warning('Lead criado, mas a qualificação não foi salva. Complete pelo card.');
          }
          if (!isCurrentSubmission()) return;
        } else {
          toast.warning('Lead criado. A qualificação não foi salva porque o lead foi para outro responsável.');
        }
      }
      const canUploadSavedLead = canUploadAttachments && savedLead?.can_operate === true;
      const failedFiles = canUploadSavedLead ? await uploadLeadFiles(pendingAttachments, (file) => leadAttachmentsAPI.upload(savedResult.id, file, activeOrganization.organizationId, requestIntent), isCurrentSubmission) : pendingAttachments;
      if (!isCurrentSubmission()) return;
      if (failedFiles.length > 0) {
        toast.warning(`Lead ${isEditMode ? 'atualizado' : 'criado'}, mas ${failedFiles.length} documento(s) não foram enviados.`);
      } else if (pendingAttachments.length > 0) {
        toast.success(`${pendingAttachments.length} documento(s) anexado(s).`);
      }

      // Clear draft on success
      removeLeadDraft(draftKey);
      setPendingAttachments(failedFiles);
      setDraftRestored(false);
      setErrors({});
      if (isEditMode) {
        if (submittedEditBaseLead && savedLead && requiresWonLeadFinancialReview(submittedEditBaseLead, savedLead)) {
          toast.warning(WON_LEAD_FINANCIAL_REVIEW_MESSAGE);
        } else toast.success('Lead atualizado com sucesso!');
      }
      let finished = false;
      const finish = () => {
        if (finished || !isCurrentSubmission()) return;
        finished = true;
        setAttachmentRecovery(null);
        setPendingAttachments([]);
        if (savedLead) onSaved?.(savedLead as Lead);
        if (!isEditMode) {
          // Leave the form blank for the next lead, even where the dialog stays mounted while closed.
          setFormData(getEmptyFormData());
          onCreated?.(savedResult.id);
        }
        onOpenChange(false);
      };
      if (failedFiles.length > 0) {
        setAttachmentRecovery({ leadId: savedResult.id, files: failedFiles, canUpload: canUploadSavedLead, onFinish: finish });
      } else finish();
    } catch {
      // Error handled by mutation
    } finally {
      if (submissionAttemptRef.current === submissionAttempt) {
        submissionAttemptRef.current = null;
        if (submissionMountedRef.current) setIsSubmitting(false);
      }
    }
  };

  const updateField = <K extends keyof typeof formData>(field: K, value: (typeof formData)[K]) => {
    if (submissionAttemptRef.current || isSubmitting) return;
    setFormData(prev => submissionAttemptRef.current || isSubmitting ? prev : ({ ...prev, [field]: value }));
    setErrors(prev => {
      if (submissionAttemptRef.current || isSubmitting) return prev;
      let changed = false;
      const next = { ...prev };
      const remove = (key: keyof LeadFormErrors) => {
        if (next[key]) {
          delete next[key];
          changed = true;
        }
      };

      if (field === 'name') remove('name');
      if (field === 'phone') {
        remove('phone');
        remove('contact');
      }
      if (field === 'email') {
        remove('email');
        remove('contact');
      }
      if (field === 'cpf') remove('cpf');
      if (field === 'cnpj') remove('cnpj');
      if (field === 'birth_date') remove('birth_date');
      if (field === 'assigned_user_id') remove('assigned_user_id');
      if (field === 'pipeline_id') {
        remove('pipeline_id');
        remove('stage_id');
      }
      if (field === 'stage_id') remove('stage_id');
      if (field === 'lost_reason' || field === 'deal_status') remove('lost_reason');

      return changed ? next : prev;
    });
  };

  // React capture also covers selectors rendered in portals outside the fieldset.
  const handleDraftInteractionCapture = (event: React.SyntheticEvent) => {
    if (!submissionAttemptRef.current && !isSubmitting) return;
    if (event.type === 'keydown' && ['Tab', 'Escape'].includes((event as React.KeyboardEvent).key)) return;
    event.preventDefault();
    event.stopPropagation();
  };

  const hasValidPhone = !formData.phone || isValidE164Phone(formData.phone);
  const hasValidEmail = !formData.email.trim() || EMAIL_REGEX.test(formData.email.trim());
  const hasContactChannel = (!!formData.phone && hasValidPhone) || (!!formData.email.trim() && hasValidEmail);
  const hasRequiredLeadIdentity = !!formData.name.trim() && hasContactChannel;
  const hasRequiredManagement = (!!formData.assigned_user_id || formData.auto_distribute === true)
    && !!formData.pipeline_id
    && !!formData.stage_id
    && (formData.deal_status !== 'lost' || !!formData.lost_reason.trim());
  const selectedInterestProperties = formData.interest_property_ids
    .map((propertyId) => properties.find((property) => property.id === propertyId))
    .filter((property): property is NonNullable<typeof property> => Boolean(property));
  const handleAttachmentSelection = (files: FileList | null) => {
    if (submissionAttemptRef.current || isSubmitting || !files || !canUploadAttachments) return;
    const incoming = Array.from(files);
    const oversized = incoming.filter((file) => file.size > MAX_ATTACHMENT_BYTES);
    if (oversized.length > 0) {
      toast.error('Cada documento pode ter no máximo 25 MB.');
    }

    setPendingAttachments((current) => {
      if (submissionAttemptRef.current || isSubmitting) return current;
      const keys = new Set(current.map((file) => `${file.name}:${file.size}:${file.lastModified}`));
      const valid = incoming.filter((file) => file.size <= MAX_ATTACHMENT_BYTES && !keys.has(`${file.name}:${file.size}:${file.lastModified}`));
      const next = [...current, ...valid].slice(0, MAX_PENDING_ATTACHMENTS);
      if (current.length + valid.length > MAX_PENDING_ATTACHMENTS) {
        toast.warning(`Você pode anexar até ${MAX_PENDING_ATTACHMENTS} documentos por cadastro.`);
      }
      return next;
    });
  };

  const handleRemoveProperty = (property: PropertyPickerProperty) => {
    if (submissionAttemptRef.current || isSubmitting) return;
    setFormData((previous) => {
      if (submissionAttemptRef.current || isSubmitting) return previous;
      const nextIds = previous.interest_property_ids.filter((id) => id !== property.id);
      const nextPrimary = properties.find((candidate) => candidate.id === nextIds[0]);
      return {
        ...previous,
        interest_property_ids: nextIds,
        property_id: nextIds[0] || '',
        valor_interesse: previous.property_id === property.id
          ? (nextPrimary?.preco != null ? formatCurrencyInput(nextPrimary.preco) : '')
          : previous.valor_interesse,
      };
    });
  };

  const handleSelectProperty = (property: PropertyPickerProperty) => {
    if (submissionAttemptRef.current || isSubmitting) return;
    setPickedProperties(previous => submissionAttemptRef.current || isSubmitting ? previous : ({
      organizationId: activeOrganization.organizationId,
      items: [
        ...(previous.organizationId === activeOrganization.organizationId ? previous.items.filter(item => item.id !== property.id) : []),
        property,
      ],
    }));
    setFormData((previous) => {
      if (submissionAttemptRef.current || isSubmitting) return previous;
      if (previous.interest_property_ids.includes(property.id)) return previous;
      const nextIds = [...previous.interest_property_ids, property.id];
      const becomesPrimary = !previous.property_id;
      return {
        ...previous,
        interest_property_ids: nextIds,
        property_id: previous.property_id || property.id,
        valor_interesse: becomesPrimary
          ? (property.preco != null ? formatCurrencyInput(property.preco) : '')
          : previous.valor_interesse,
      };
    });
  };

  const handleRemoveAttachment = (file: File) => {
    if (submissionAttemptRef.current || isSubmitting) return;
    setPendingAttachments((current) => submissionAttemptRef.current || isSubmitting ? current : current.filter((item) => item !== file));
  };

  const handleScopeChange = (value: string) => {
    if (submissionAttemptRef.current || isSubmitting) return;
    const nextTeamId = value === 'personal' ? '' : value;
    const nextTeam = teams.find((team) => team.id === nextTeamId);
    const memberIds = new Set((nextTeam?.members || []).map((member) => member.user_id));
    const currentAssigneeIsValid = !nextTeamId || memberIds.has(formData.assigned_user_id);
    const fallbackAssignee = allAssignableUsers.find((user) => memberIds.has(user.id))?.id || '';
    setFormData((previous) => submissionAttemptRef.current || isSubmitting ? previous : ({
      ...previous,
      team_id: nextTeamId,
      assigned_user_id: currentAssigneeIsValid ? previous.assigned_user_id : fallbackAssignee,
    }));
  };

  const leadDialogSurfaceClass = cn(
    "flex flex-col gap-0 overflow-hidden !border-0 !p-0 text-[var(--app-text-primary)] shadow-none",
    mobile ? "!w-full !max-w-none" : "!w-[560px] !max-w-[100vw] sm:!max-w-[560px]",
    "[&>button:last-child]:hidden",
    "[&_label]:text-xs [&_label]:font-light [&_label]:text-[var(--app-text-secondary)]",
    mobile
      ? "[&_input]:h-11 [&_input]:text-base [&_button[role=combobox]]:h-11 [&_button[role=combobox]]:text-[15px]"
      : "[&_input]:h-9 [&_input]:text-[13px] [&_button[role=combobox]]:h-9 [&_button[role=combobox]]:text-[13px]",
    "[&_input]:rounded-[6px] [&_input]:border-0 [&_input]:bg-[var(--app-surface-solid)] [&_input]:font-light [&_input]:text-[var(--app-text-primary)] [&_input]:placeholder:text-[var(--app-text-tertiary)] [&_input]:shadow-none [&_input]:ring-0",
    "[&_textarea]:rounded-[6px] [&_textarea]:border-0 [&_textarea]:bg-[var(--app-surface-solid)] [&_textarea]:text-[13px] [&_textarea]:font-light [&_textarea]:text-[var(--app-text-primary)] [&_textarea]:placeholder:text-[var(--app-text-tertiary)] [&_textarea]:shadow-none [&_textarea]:ring-0",
    "[&_button[role=combobox]]:rounded-[6px] [&_button[role=combobox]]:border-0 [&_button[role=combobox]]:bg-[var(--app-surface-solid)] [&_button[role=combobox]]:font-light [&_button[role=combobox]]:text-[var(--app-text-primary)] [&_button[role=combobox]]:shadow-none",
    "[&_[data-radix-collection-item]]:text-sm",
    "[&_input:focus-visible]:ring-1 [&_input:focus-visible]:ring-primary/70",
    "[&_textarea:focus-visible]:ring-1 [&_textarea:focus-visible]:ring-primary/70",
    "[&_button[role=combobox]:focus-visible]:ring-1 [&_button[role=combobox]:focus-visible]:ring-primary/70",
  );

  const showSection = (id: LeadFormSectionId, fieldId?: string) => {
    setActiveTab(id);
    setOpenSections((current) => current.includes(id) ? current : [...current, id]);
    setSectionRequest({ id, fieldId });
  };


  const validateBasicStep = () => {
    const nextErrors: LeadFormErrors = {};

    if (!formData.name.trim()) {
      nextErrors.name = 'Informe o nome do lead';
    }

    if (!formData.phone && !formData.email.trim()) {
      nextErrors.contact = 'Informe pelo menos um telefone ou email';
    }

    if (formData.phone && !hasValidPhone) {
      nextErrors.phone = 'Telefone inválido. Informe DDI + DDD + número (ex.: +55 11 99999-9999).';
    }

    if (formData.email.trim() && !hasValidEmail) {
      nextErrors.email = 'E-mail inválido. Use o formato nome@dominio.com';
    }

    const firstError = nextErrors.name || nextErrors.contact || nextErrors.phone || nextErrors.email;
    if (firstError) {
      setErrors(prev => ({ ...omitBasicErrors(prev), ...nextErrors }));
      toast.error(firstError);
      const field = nextErrors.name ? 'name' : nextErrors.email && !nextErrors.contact && !nextErrors.phone ? 'email' : 'phone';
      showSection('basic', `${fieldIdPrefix}-lead-${field}`);
      return false;
    }

    setErrors(prev => omitBasicErrors(prev));
    return true;
  };

  const validateProfileStep = () => {
    const nextErrors: LeadFormErrors = {};
    const cpfDigits = formData.cpf.replace(/\D/g, '');
    const cnpjDigits = formData.cnpj.replace(/\D/g, '');

    if (formData.person_type === 'individual' && formData.cpf && cpfDigits.length !== 11) {
      nextErrors.cpf = 'CPF incompleto';
    }
    if (formData.person_type === 'company' && formData.cnpj && cnpjDigits.length !== 14) {
      nextErrors.cnpj = 'CNPJ incompleto';
    }
    if (formData.birth_date) {
      const birthDate = new Date(`${formData.birth_date}T00:00:00`);
      if (Number.isNaN(birthDate.getTime()) || birthDate > new Date()) {
        nextErrors.birth_date = 'Data de nascimento inválida';
      }
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors((previous) => ({ ...previous, ...nextErrors }));
      toast.error(Object.values(nextErrors)[0]);
      showSection('profile');
      return false;
    }

    setErrors((previous) => {
      const next = { ...previous };
      delete next.cpf;
      delete next.cnpj;
      delete next.birth_date;
      return next;
    });
    return true;
  };

  const validateManagementStep = () => {
    if (!formData.assigned_user_id && !formData.auto_distribute) {
      toast.error('Selecione o responsável');
      showSection('management');
      return false;
    }

    if (!formData.pipeline_id) {
      toast.error('Selecione a pipeline');
      showSection('management');
      return false;
    }

    if (!formData.stage_id) {
      toast.error('Selecione o estágio');
      showSection('management');
      return false;
    }

    if (formData.deal_status === 'won' && !hasPermission('lead_operate')) {
      toast.error('Seu perfil não possui permissão para registrar um negócio ganho.');
      showSection('management');
      return false;
    }

    if (formData.deal_status === 'lost' && !formData.lost_reason.trim()) {
      setErrors((previous) => ({ ...previous, lost_reason: 'Informe o motivo da perda' }));
      toast.error('Informe o motivo da perda');
      showSection('management');
      return false;
    }

    return true;
  };

  const handleFormKeyDown = (e: React.KeyboardEvent<HTMLFormElement>) => {
    if (e.key !== 'Enter' || e.defaultPrevented) return;
    if (submissionAttemptRef.current || isSubmitting) { e.preventDefault(); return; }
    const target = e.target as HTMLElement;
    if (
      target.tagName === 'TEXTAREA'
      || target.tagName === 'BUTTON'
      || target.closest('[role="combobox"]')
    ) {
      return;
    }
    // One long form: Enter inside a field must not create the lead halfway through.
    e.preventDefault();
  };

  const handleStepChange = (step: string) => {
    if (submissionAttemptRef.current || isSubmitting) return;
    const section = LEAD_FORM_SECTIONS.find((item) => item.id === step);
    if (section) showSection(section.id);
  };

  const handleUndoEdits = () => {
    if (submissionAttemptRef.current || isSubmitting || !editBaseForm) return;
    setFormData(editBaseForm);
    setPendingAttachments([]);
    setErrors({});
  };

  // Preserve form/attachment state in memory while Pipeline revalidates, without rendering private data.
  if (accessBlocked) return null;

  const pipelineName = pipelines.find((pipeline) => pipeline.id === formData.pipeline_id)?.name || '';
  const stageName = stages.find((stage) => stage.id === formData.stage_id)?.name || '';
  const assigneeName = allUsers.find((candidate) => candidate.id === formData.assigned_user_id)?.name || '';
  const editChangeCount = isEditMode && editBaseForm
    ? Object.keys(changedLeadFields(buildLeadEditFields(editBaseForm, parseCurrencyInput), buildLeadEditFields(formData, parseCurrencyInput))).length + pendingAttachments.length
    : 0;
  const filled = {
    basic: hasRequiredLeadIdentity,
    profile: Boolean(formData.cpf || formData.cnpj || formData.profissao || formData.empresa || formData.birth_date || formData.corporate_name),
    qualification: Boolean(formData.finalidade_compra || formData.faixa_valor_imovel || formData.renda_familiar
      || typeof formData.procura_financiamento === 'boolean' || typeof formData.is_own_resource === 'boolean' || typeof formData.trabalha === 'boolean'),
    interest: Boolean(formData.valor_interesse || formData.interest_property_ids.length > 0),
    management: isEditMode || hasRequiredManagement,
    notes: Boolean(formData.feedback.trim() || pendingAttachments.length > 0),
  } satisfies Record<LeadFormSectionId, boolean>;
  const summaries: Partial<Record<LeadFormSectionId, string>> = {
    profile: [formData.person_type === 'company' ? formData.corporate_name : formData.cpf ? 'CPF informado' : '', formData.profissao, formData.empresa].filter(Boolean).join(' · '),
    qualification: [formData.finalidade_compra, formData.faixa_valor_imovel, formData.procura_financiamento === true ? 'vai financiar' : ''].filter(Boolean).join(' · '),
    interest: [formData.interest_property_ids.length > 0 ? `${formData.interest_property_ids.length} ${formData.interest_property_ids.length === 1 ? 'imóvel' : 'imóveis'}` : '', formData.valor_interesse].filter(Boolean).join(' · '),
    notes: [formData.feedback.trim().slice(0, 60), pendingAttachments.length > 0 ? `${pendingAttachments.length} documento(s)` : ''].filter(Boolean).join(' · '),
    management: hasRequiredManagement
      ? [pipelineName, stageName, formData.auto_distribute ? 'Roleta do funil' : assigneeName].filter(Boolean).join(' › ')
      : undefined,
  };
  const canCollapse = (id: LeadFormSectionId) => id !== 'basic' && (!isEditMode || (mobile && id !== 'management'));
  const sectionProps = (id: LeadFormSectionId) => ({
    id,
    domId: leadFormSectionDomId(fieldIdPrefix, id),
    collapsed: canCollapse(id) && !openSections.includes(id),
    disabled: isSubmitting,
    onToggle: canCollapse(id) ? () => {
      if (submissionAttemptRef.current || isSubmitting) return;
      const closing = openSections.includes(id);
      setOpenSections(closing ? openSections.filter((section) => section !== id) : [...openSections, id]);
      setActiveTab(closing ? 'basic' : id);
    } : undefined,
    summary: summaries[id],
  });
  const fromConversation = Boolean(formData.conversation_id);
  const sourceField = (
    <div className="space-y-1.5">
      <Label>Origem</Label>
      <LeadSourceSelect
        key={`${editableLead?.id || 'new'}-${open ? 'open' : 'closed'}`}
        value={formData.source}
        disabled={isSubmitting}
        onValueChange={(value) => updateField('source', value)}
      />
    </div>
  );
  const submitLabel = isSubmitting
    ? isEditMode ? 'Salvando…' : 'Criando…'
    : isEditMode ? editChangeCount > 0 ? `Salvar ${editChangeCount} ${editChangeCount === 1 ? 'alteração' : 'alterações'}` : 'Salvar' : 'Criar lead';

  const managementSection = (
    <LeadFormSection {...sectionProps('management')} icon={Funnel} title="Atendimento"
      subtitle={isEditMode ? 'Mude funil, etapa e responsável pelo card' : 'Onde o lead entra e quem cuida dele'} tourId="lead-form-management">
      {isEditMode ? (
        <div className="space-y-1.5">
          {[['Funil', pipelineName], ['Etapa', stageName], ['Responsável', assigneeName], ['Situação', dealStatusOptions.find((option) => option.value === formData.deal_status)?.label || 'Aberto']].map(([label, value]) => (
            <div key={label} className="flex items-center justify-between gap-3 rounded-[6px] bg-[var(--app-surface-solid)] px-3 py-2 text-[13px] font-light">
              <span className="text-[var(--app-text-tertiary)]">{label}</span>
              <span className="truncate">{value || '—'}</span>
            </div>
          ))}
          <p className="text-xs font-light text-[var(--app-text-tertiary)]">No card a mudança fica no histórico e a cadência da etapa acompanha.</p>
        </div>
      ) : (
        <div className="space-y-3">
          <LeadManagementFields
            formData={formData}
            errors={errors}
            isSubmitting={isSubmitting}
            canSelectTeam={canSelectTeam}
            canUploadAttachments={canUploadAttachments}
            fieldIdPrefix={fieldIdPrefix}
            teams={teams}
            users={users}
            pipelines={pipelines}
            stages={stages}
            onScopeChange={handleScopeChange}
            updateField={updateField}
            currentUserId={profile?.id}
            canAutoDistribute={hasPermission('distribution_manage')}
          />
        </div>
      )}
    </LeadFormSection>
  );

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetContent
        data-tour="pipeline-new-lead"
        ref={dialogContentRef}
        side="right"
        className={leadDialogSurfaceClass}
        overlayClassName={cn("!bg-black/25", !isEditMode && "![backdrop-filter:none]")}
        onInteractOutside={handleInteractOutside}
        onOpenAutoFocus={(event) => {
          // The close button is the first focusable element; start typing in the name instead (on the phone, wait for a tap).
          event.preventDefault();
          if (!isEditMode && window.matchMedia('(min-width: 768px)').matches) document.getElementById(`${fieldIdPrefix}-lead-name`)?.focus({ preventScroll: true });
        }}
      >
        <header className={cn('flex shrink-0 items-center gap-2.5 px-4 pb-2 pt-4', mobile && 'px-4')}>
          <span className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[6px] bg-primary/50 text-white">
            {fromConversation ? <MessageCircle strokeWidth={1.5} className="h-4 w-4" /> : <User strokeWidth={1.5} className="h-4 w-4" />}
          </span>
          <div className="min-w-0 flex-1">
            <SheetTitle className="text-[14px] font-normal leading-tight text-[var(--app-text-primary)]">{isEditMode ? 'Editar lead' : 'Novo lead'}</SheetTitle>
            <SheetDescription className="truncate text-[10px] font-light text-[var(--app-text-tertiary)]">
              {isEditMode
                ? editableLead?.name || 'Carregando…'
                : [pipelineName, stageName].filter(Boolean).join(' › ') || 'Escolha o funil em Atendimento'}
            </SheetDescription>
          </div>
          <button type="button" aria-label="Fechar" disabled={isSubmitting} onClick={() => handleOpenChange(false)}
            className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[6px] bg-[var(--app-surface-soft)] text-[var(--app-text-secondary)] hover:bg-[var(--app-surface-hover)] hover:text-[var(--app-text-primary)]">
            <X strokeWidth={1.5} className="h-4 w-4" />
          </button>
        </header>

        {!attachmentRecovery && !editReadDenied && (
          <nav aria-label="Partes do formulário" data-tour="lead-form-tabs" className="flex shrink-0 gap-1 overflow-x-auto px-4 pb-2.5 [scrollbar-width:none]">
            {(isEditMode ? LEAD_FORM_SECTIONS : createFormSections).map((section) => (
              <button key={section.id} type="button" data-tour={section.tourId} aria-current={activeTab === section.id ? 'true' : undefined}
                disabled={isSubmitting} onClick={() => handleStepChange(section.id)}
                className={cn('flex h-7 shrink-0 items-center gap-1.5 rounded-[6px] px-2.5 text-[12px] transition-colors',
                  activeTab === section.id ? 'bg-[var(--app-surface-soft)] font-normal text-[var(--app-text-primary)]' : 'font-light text-[var(--app-text-tertiary)] hover:text-[var(--app-text-primary)]')}>
                {filled[section.id] && <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-emerald-500" />}
                {section.id === 'interest' && customSectionLabel ? customSectionLabel : section.label}
              </button>
            ))}
          </nav>
        )}

        {isEditMode && isLoadingEditLead && (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-[var(--app-surface)]/95">
            <div className="flex items-center gap-2 text-sm text-[var(--app-text-secondary)]">
              <Loader2 className="h-4 w-4 animate-spin text-primary" />
              Carregando dados do lead...
            </div>
          </div>
        )}

        {isEditMode && editBaseVersion !== undefined && persistedLead?.updated_at !== editBaseVersion && !attachmentRecovery && <div role="status" className="mx-4 mb-2 flex flex-wrap items-center justify-between gap-2 rounded-[8px] bg-[var(--app-surface-soft)] px-3 py-2 text-xs font-light">
          <span>O contato recebeu uma atualização. Sua edição foi preservada.</span>
          <Button type="button" variant="outline" disabled={isSubmitting} onClick={() => {
            if (!submissionAttemptRef.current && !isSubmitting) setReloadEditOpen(true);
          }}>Recarregar dados atuais</Button>
        </div>}
        {draftRestored && (
          <div className="mx-4 mb-2 flex items-center justify-between gap-2 rounded-[8px] bg-[var(--app-surface-soft)] px-3 py-2">
            <div className="flex items-center gap-2 text-xs font-light text-[var(--app-text-secondary)]">
              <FileText strokeWidth={1.5} className="h-4 w-4 flex-shrink-0" />
              <span>Rascunho restaurado</span>
            </div>
            <button
              type="button"
              disabled={isSubmitting}
              onClick={discardDraft}
              className="flex items-center gap-1 text-xs font-light text-primary hover:text-primary/80"
            >
              <X className="h-3 w-3" />
              Descartar
            </button>
          </div>
        )}

        {editReadDenied ? <div role="alert" className="p-6 text-sm">Você não pode mais editar este contato ou ele foi excluído. Feche a edição e atualize a lista.</div> : attachmentRecovery ? <LeadAttachmentRecovery {...attachmentRecovery} canUpload={attachmentRecovery.canUpload && canUploadAttachments} onRunningChange={setIsSubmitting} /> : <form noValidate onSubmit={handleSubmit} onKeyDown={handleFormKeyDown} aria-busy={isSubmitting} onPointerDownCapture={handleDraftInteractionCapture} onClickCapture={handleDraftInteractionCapture} onChangeCapture={handleDraftInteractionCapture} onKeyDownCapture={handleDraftInteractionCapture} className="flex min-h-0 flex-1 flex-col">
          <div ref={formBodyRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4">
            <fieldset disabled={isSubmitting} className="m-0 min-w-0 space-y-2 border-0 p-0">
              {fromConversation && (
                <div className="flex gap-2.5 rounded-[8px] bg-emerald-500/10 p-3">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] bg-emerald-600 text-white"><MessageCircle strokeWidth={1.5} className="h-4 w-4" /></span>
                  <div className="min-w-0">
                    <p className="text-[13px] font-normal text-emerald-900 dark:text-emerald-200">Vindo da conversa no WhatsApp</p>
                    <p className="text-xs font-light text-emerald-800 dark:text-emerald-300">
                      Nome e telefone vieram da conversa. {futureOnly ? 'As próximas mensagens vão para o card.' : 'A conversa vai junto para o card.'}
                    </p>
                  </div>
                </div>
              )}

              <LeadFormSection {...sectionProps('basic')} icon={User} title="Contato" subtitle="Nome e pelo menos um meio de contato" tourId="lead-form-basic">
                <LeadContactFields
                  formData={formData}
                  errors={errors}
                  fieldIdPrefix={fieldIdPrefix}
                  isSubmitting={isSubmitting}
                  updateField={updateField}
                  sourceField={sourceField}
                  phoneNotice={!isEditMode && !fromConversation ? <LeadPhoneMatchNotice phone={formData.phone} enabled={open && hasValidPhone && Boolean(formData.phone)} /> : null}
                />
              </LeadFormSection>

              {!isEditMode && managementSection}

              <LeadFormSection {...sectionProps('profile')} icon={Briefcase} title="Perfil" subtitle="Ajuda na proposta e no contrato" tourId="lead-form-profile">
                <LeadProfileFields formData={formData} errors={errors} isSubmitting={isSubmitting} updateField={updateField} />
              </LeadFormSection>

              <LeadFormSection {...sectionProps('qualification')} icon={Target} title="Qualificação" subtitle="O que o corretor precisa saber antes de ligar">
                <LeadQualificationFields formData={formData} fieldIdPrefix={fieldIdPrefix} isSubmitting={isSubmitting} updateField={updateField} />
              </LeadFormSection>

              <LeadFormSection {...sectionProps('interest')} icon={Home} title={customSectionLabel ?? 'O que procura'} subtitle={customSectionLabel ? 'Informações próprias do seu negócio' : 'Tipo, região, valor e imóveis de interesse'} tourId="lead-form-interest">
                {showCustomFields && (
                  <LeadCustomFieldsFields definitions={customFields} values={customValues} disabled={isSubmitting} idPrefix={fieldIdPrefix}
                    onChange={(key, value) => setCustomDraft({ identity: formIdentity, values: { ...customValues, [key]: value } })} />
                )}
                {!isEditMode && hasPropertiesModule && (
                  <LeadSearchCriteriaFields criteria={searchCriteria} disabled={isSubmitting} canSearch={canViewProperties}
                    onChange={(patch) => setCriteriaDraft({ identity: formIdentity, criteria: { ...searchCriteria, ...patch } })} />
                )}
                <LeadInterestFields
                  interestValue={formData.valor_interesse}
                  updateField={updateField}
                  isSubmitting={isSubmitting}
                  hasPropertiesModule={hasPropertiesModule}
                  canViewProperties={canViewProperties}
                  propertiesLoading={propertiesLoading}
                  selectedInterestProperties={selectedInterestProperties}
                  properties={properties}
                  onSelectProperty={handleSelectProperty}
                  onRemoveProperty={handleRemoveProperty}
                />
              </LeadFormSection>

              {isEditMode && managementSection}

              <LeadFormSection {...sectionProps('notes')} icon={FileText} title={isEditMode ? 'Observação' : 'Observação e documentos'} subtitle="Vão para o histórico do card">
                <LeadNotesFields
                  feedback={formData.feedback}
                  fieldIdPrefix={fieldIdPrefix}
                  isEditMode={isEditMode}
                  isSubmitting={isSubmitting}
                  canUploadAttachments={canUploadAttachments}
                  pendingAttachments={pendingAttachments}
                  updateField={updateField}
                  onSelectAttachments={handleAttachmentSelection}
                  onRemoveAttachment={handleRemoveAttachment}
                />
              </LeadFormSection>
            </fieldset>
          </div>

          <footer className={cn('shrink-0 space-y-2 border-t border-[var(--app-border)] px-4 pt-3', mobile ? 'pb-5' : 'pb-4')}>
            {isEditMode && (
              <div className="flex min-h-6 items-center gap-2 text-xs font-light text-[var(--app-text-tertiary)]">
                {editChangeCount > 0 ? (
                  <>
                    <span className="rounded-full bg-primary/10 px-2 py-0.5 text-primary">{editChangeCount} {editChangeCount === 1 ? 'alteração' : 'alterações'}</span>
                    <span className="flex-1" />
                    <button type="button" onClick={handleUndoEdits} disabled={isSubmitting} className="flex items-center gap-1 hover:text-[var(--app-text-primary)]">
                      <Undo2 strokeWidth={1.5} className="h-3.5 w-3.5" />Desfazer tudo
                    </button>
                  </>
                ) : <span>Nenhuma alteração ainda</span>}
              </div>
            )}
            <div className="flex gap-2">
              <Button type="button" variant="ghost" disabled={isSubmitting}
                className={cn('rounded-[6px] bg-[var(--app-surface-soft)] px-4 font-light shadow-none hover:bg-[var(--app-surface-hover)]', mobile ? 'h-12 text-[15px]' : 'h-10 text-[13px]')}
                onClick={() => { if (!submissionAttemptRef.current && !isSubmitting) handleOpenChange(false); }}>
                Cancelar
              </Button>
              <Button
                data-tour="lead-form-submit"
                type="submit"
                className={cn('flex-1 gap-1.5 rounded-[6px] bg-primary font-normal text-primary-foreground shadow-none hover:bg-primary/90 disabled:opacity-40', mobile ? 'h-12 text-[15px]' : 'h-10 text-[13px]')}
                disabled={accessPending || isSubmitting || isLoadingEditLead || sensitiveProfileError || (isEditMode && !hasRequiredLeadIdentity)}
              >
                {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check strokeWidth={1.5} className="h-4 w-4" />}
                {submitLabel}
              </Button>
            </div>
          </footer>
        </form>}
        <AlertDialog open={reloadEditOpen} onOpenChange={setReloadEditOpen}>
          <AlertDialogContent>
            <AlertDialogHeader><AlertDialogTitle>Recarregar o contato?</AlertDialogTitle><AlertDialogDescription>As alterações ainda não salvas deste formulário serão descartadas. Os dados atuais do contato serão carregados.</AlertDialogDescription></AlertDialogHeader>
            <AlertDialogFooter><AlertDialogCancel>Manter minha edição</AlertDialogCancel><AlertDialogAction disabled={isSubmitting} onClick={() => {
              if (submissionAttemptRef.current || isSubmitting || !persistedLead || isLoadingEditLead) return;
              const initial = getEmptyFormData();
              editBaseFormRef.current = initial;
              setEditBaseForm(initial);
              editBaseLeadRef.current = persistedLead;
              setEditBaseVersion(persistedLead.updated_at);
              setFormData(initial);
              setPendingAttachments([]);
              setErrors({});
              setActiveTab('basic');
            }}>Recarregar e descartar edição</AlertDialogAction></AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </SheetContent>
    </Sheet>
  );
}
