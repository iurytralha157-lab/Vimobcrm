import { useEffect, useMemo, useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronsUpDown,
  Eye,
  FileText,
  Home,
  Plus,
  RefreshCw,
  Route,
  Tag,
  Trash2,
  UserRound,
} from "lucide-react";
import { useProperties } from "@/hooks/use-properties";
import { MetaForm, MetaFormConfig, type MetaFormQuestion, useSaveFormConfig } from "@/hooks/use-meta-forms";
import { useManagedQueueSchedules, useQueueHours, useRoundRobins } from "@/hooks/use-round-robins";
import { useOrganizationUsers } from "@/hooks/use-users";
import { SearchableTagPicker } from "@/components/shared/SearchableTagPicker";
import { PropertyPickerDialog } from "@/components/features/properties/PropertyPickerDialog";
import { DistributionQueueEditor } from "@/components/features/round-robin/DistributionQueueEditor";
import { useCreateQueueAdvanced } from "@/hooks/use-create-queue-advanced";
import { useOrganizationModules } from "@/hooks/use-organization-modules";
import { useUserPermissions } from "@/hooks/use-user-permissions";
import { useTags } from "@/hooks/use-tags";
import { searchTextIncludes } from "@/lib/search-text";
import { cn } from "@/lib/utils";
import { VimobAPIError } from "@/lib/api/vimob-error";
import { metaFormMappingConflictsSchema, type MetaFormMappingConflict } from "@/lib/validation/integrations";
import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { META_CHIP_CLASS, META_DIALOG_CLOSE_CLASS, MetaAvatarStack, MetaIconChip, MetaPersonAvatar, MetaSection, MetaSegmented } from "./meta-ui";

interface MetaFormConfigDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  form: MetaForm | null;
  config?: MetaFormConfig;
  questionLookup?: MetaFormQuestionLookup;
  integrationId: string;
  pageName?: string | null;
  instagramUsername?: string | null;
  /** Live "receiving leads" state; kept apart from `config` so a refetch never resets unsaved edits. */
  isActive?: boolean;
  onToggleActive?: (nextActive: boolean) => void;
  toggleActivePending?: boolean;
  onRequestDelete?: () => void;
  /** Shown as "‹ Formulários" when the editor was opened from the forms pop-up. */
  onBack?: () => void;
}

export type MetaFormQuestionLookup =
  | { status: "loading" | "unavailable" }
  | { status: "loaded"; questions: MetaFormQuestion[] };

type AssigneeMode = "queue" | "person";

const LEAD_FIELDS = [
  { key: "name", label: "Nome" },
  { key: "email", label: "E-mail" },
  { key: "phone", label: "Telefone" },
  { key: "message", label: "Mensagem" },
  { key: "cargo", label: "Cargo" },
  { key: "empresa", label: "Empresa" },
  { key: "cidade", label: "Cidade" },
  { key: "bairro", label: "Bairro" },
  { key: "custom", label: "Campo extra" },
];

const FALLBACK_META_FIELDS = [
  { key: "full_name", label: "Full name", type: "text" },
  { key: "email", label: "Email", type: "email" },
  { key: "phone_number", label: "Phone number", type: "phone" },
  { key: "message", label: "Mensagem", type: "text" },
];

function getEditorQuestions(questions: MetaFormQuestion[] | undefined, config?: MetaFormConfig, conflicts: MetaFormMappingConflict[] = []): MetaFormQuestion[] {
  const byKey = new Map(questions?.filter(({ key }) => key).map((question) => [question.key, question]));
  for (const key of [...Object.keys(config?.field_mapping ?? {}), ...(config?.custom_fields_config ?? []), ...conflicts.flatMap(({ fields }) => fields)]) {
    if (!key || byKey.has(key)) continue;
    byKey.set(key, FALLBACK_META_FIELDS.find((field) => field.key === key) ?? { key, label: key, type: "text" });
  }
  return byKey.size ? [...byKey.values()] : FALLBACK_META_FIELDS;
}

const PURPOSE_OPTIONS = ["Venda", "Aluguel", "Temporada", "Permuta"];

const standardFieldSources: Record<string, string[]> = {
  name: ["full_name", "nome_completo", "name", "nome", "first_name"],
  email: ["email", "e-mail"],
  phone: ["phone_number", "phone", "telefone", "whatsapp"],
  message: ["message", "mensagem"],
  cidade: ["city", "cidade"],
  bairro: ["neighborhood", "bairro"],
};

function suggestFieldMapping(questions: MetaFormQuestion[]): Record<string, string> {
  const mapping: Record<string, string> = {};
  for (const [target, sources] of Object.entries(standardFieldSources)) {
    for (const source of sources) {
      const matches = questions.filter(({ key }) => key.trim().toLowerCase() === source);
      if (matches.length !== 1) continue;
      mapping[matches[0].key] = target;
      break;
    }
  }
  return mapping;
}

function formatLeadCount(value?: number | null) {
  const count = value ?? 0;
  return `${count.toLocaleString("pt-BR")} lead${count === 1 ? "" : "s"}`;
}

export function MetaFormConfigDialog({
  open,
  onOpenChange,
  form,
  config,
  questionLookup,
  integrationId,
  pageName,
  instagramUsername,
  isActive,
  onToggleActive,
  toggleActivePending = false,
  onRequestDelete,
  onBack,
}: MetaFormConfigDialogProps) {
  const [propertyId, setPropertyId] = useState("");
  const [roundRobinId, setRoundRobinId] = useState("");
  const [assigneeMode, setAssigneeMode] = useState<AssigneeMode>("queue");
  const [assignedUserId, setAssignedUserId] = useState("");
  const [purpose, setPurpose] = useState("Venda");
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [fieldMapping, setFieldMapping] = useState<Record<string, string>>({});
  const [mappingConflicts, setMappingConflicts] = useState<MetaFormMappingConflict[]>([]);
  const [customFields, setCustomFields] = useState<string[]>([]);
  const [queueEditorOpen, setQueueEditorOpen] = useState(false);
  const [queuePickerOpen, setQueuePickerOpen] = useState(false);
  const [queueSearch, setQueueSearch] = useState("");
  const [userPickerOpen, setUserPickerOpen] = useState(false);
  const [userSearch, setUserSearch] = useState("");
  const saveInFlightRef = useRef(false);

  const { hasModule } = useOrganizationModules();
  const { hasPermission } = useUserPermissions();
  const hasPropertiesModule = hasModule("properties");
  const canViewProperties =
    hasPropertiesModule &&
    (hasPermission("property_view") || hasPermission("property_manage"));
  const canManageDistribution = hasPermission("distribution_manage");
  const managedSchedules = useManagedQueueSchedules(open && queueEditorOpen && canManageDistribution);
  const queueHours = useQueueHours(open && queueEditorOpen && canManageDistribution);
  const { data: properties } = useProperties(undefined, {}, {
    enabled: open && canViewProperties,
  });
  const {
    data: allRoundRobins = [],
    isLoading: roundRobinsLoading,
    isFetching: roundRobinsFetching,
    isError: roundRobinsError,
  } = useRoundRobins({
    enabled: open && canManageDistribution,
  });
  const { data: organizationUsers = [], isLoading: usersLoading } = useOrganizationUsers({ enabled: open });
  const tagsQuery = useTags({ enabled: open });
  const saveConfig = useSaveFormConfig();
  const createQueue = useCreateQueueAdvanced();
  const roundRobins = useMemo(
    () => open
      ? allRoundRobins
          .filter((queue) => queue.is_active)
          .sort((a, b) => a.name.localeCompare(b.name))
      : [],
    [allRoundRobins, open],
  );
  const selectedRoundRobin = useMemo(
    () => roundRobins.find((queue) => queue.id === roundRobinId),
    [roundRobinId, roundRobins],
  );
  const matchingRoundRobins = useMemo(
    () => queueSearch.trim()
      ? roundRobins.filter((queue) => searchTextIncludes(queue.name, queueSearch))
      : roundRobins,
    [queueSearch, roundRobins],
  );
  const activeUsers = useMemo(
    () => organizationUsers
      .filter((user) => user.is_active !== false)
      .sort((a, b) => (a.name || "").localeCompare(b.name || "")),
    [organizationUsers],
  );
  const selectedUser = useMemo(
    () => organizationUsers.find((user) => user.id === assignedUserId),
    [assignedUserId, organizationUsers],
  );
  const matchingUsers = useMemo(
    () => userSearch.trim()
      ? activeUsers.filter((user) => searchTextIncludes(user.name || "", userSearch))
      : activeUsers,
    [activeUsers, userSearch],
  );

  useEffect(() => {
    let cancelled = false;

    queueMicrotask(() => {
      if (cancelled) return;
      setMappingConflicts([]);
      setUserSearch("");
      setQueueSearch("");

      if (config) {
        const hasQueue = Boolean(config.round_robin_id);
        setPropertyId(config.property_id || "");
        setRoundRobinId(config.round_robin_id || "");
        setAssigneeMode(!hasQueue && config.assigned_user_id ? "person" : "queue");
        setAssignedUserId(config.assigned_user_id || "");
        setPurpose(config.purpose || "Venda");
        setSelectedTags(config.auto_tags || []);
        setFieldMapping(config.field_mapping || {});
        setCustomFields(config.custom_fields_config || []);
        return;
      }

      const questions = form?.questions?.length ? form.questions : FALLBACK_META_FIELDS;
      setPropertyId("");
      setRoundRobinId("");
      setAssigneeMode("queue");
      setAssignedUserId("");
      setPurpose("Venda");
      setSelectedTags([]);
      setFieldMapping(suggestFieldMapping(questions));
      setCustomFields([]);
    });

    return () => {
      cancelled = true;
    };
  }, [config, form, open]);

  if (!open || !form) return null;

  const formQuestions = getEditorQuestions(
    questionLookup?.status === "loaded" ? questionLookup.questions : form.questions,
    config,
    mappingConflicts,
  );
  const inheritedTargets = new Map(mappingConflicts.flatMap(({ target, fields }) =>
    target === "source" ? [] : fields.map((field) => [field, target] as const)
  ));
  const conflictingFields = new Set(mappingConflicts.flatMap(({ fields }) => fields));
  const targetFor = (key: string) => fieldMapping[key] || inheritedTargets.get(key) || "_ignore";
  const mappedCount = formQuestions.filter(({ key }) => targetFor(key) !== "_ignore").length;
  const unmappedCount = formQuestions.length - mappedCount;

  const updateFieldMapping = (metaField: string, crmField: string) => {
    setFieldMapping((prev) => {
      const matching = metaField.trim().toLowerCase();
      const next = Object.fromEntries(Object.entries(prev).filter(([key]) => key.trim().toLowerCase() !== matching));
      return { ...next, [metaField]: crmField };
    });

    if (crmField === "custom" && !customFields.includes(metaField)) {
      setCustomFields((prev) => [...prev, metaField]);
    } else if (crmField !== "custom" && customFields.includes(metaField)) {
      setCustomFields((prev) => prev.filter((field) => field !== metaField));
    }
  };

  const toggleTag = (tagId: string) => {
    setSelectedTags((prev) =>
      prev.includes(tagId)
        ? prev.filter((id) => id !== tagId)
        : [...prev, tagId]
    );
  };

  const isNewConfig = !config;
  const receiving = isActive ?? config?.is_active ?? true;
  // Without distribution permission the stored queue is kept untouched, so the
  // routing choice is only editable when no queue is stored yet.
  const assigneeModeLocked = !canManageDistribution && Boolean(config?.round_robin_id);
  const personMissing = assigneeMode === "person" && !assignedUserId;

  const handleSave = async () => {
    if (saveInFlightRef.current || personMissing) return;
    saveInFlightRef.current = true;

    try {
      const defaultValues: Record<string, unknown> = {
        ...(config?.default_values || {}),
        purpose,
        auto_tags: selectedTags,
      };
      if (propertyId) {
        defaultValues.property_id = propertyId;
      } else {
        delete defaultValues.property_id;
        delete defaultValues.interest_property_id;
      }

      const queueMode = assigneeMode === "queue";
      // undefined = leave the stored direct recipient alone (and stay compatible
      // with an API that does not know the field); null = clear it.
      const assignedUserChange = queueMode
        ? (config?.assigned_user_id ? null : undefined)
        : assignedUserId || null;

      await saveConfig.mutateAsync({
        integrationId,
        formId: form.id,
        formName: form.name,
        propertyId: propertyId || null,
        roundRobinId: queueMode ? roundRobinId || null : null,
        assignedUserId: assignedUserChange,
        purpose,
        source: config?.source || null,
        sourceDetails: config?.source_details || null,
        defaultValues,
        autoTags: selectedTags,
        fieldMapping,
        customFieldsConfig: customFields,
        isActive: config?.is_active ?? true,
      });

      handleOpenChange(false);
    } catch (error) {
      if (error instanceof VimobAPIError && error.code === "meta_form_mapping_conflict") {
        setMappingConflicts(metaFormMappingConflictsSchema.safeParse(error.responseData).data ?? []);
      }
    } finally {
      saveInFlightRef.current = false;
    }
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!saveConfig.isPending) {
      if (!nextOpen) {
        setQueuePickerOpen(false);
        setQueueSearch("");
        setUserPickerOpen(false);
        setUserSearch("");
      }
      onOpenChange(nextOpen);
    }
  };

  const tagNames = (tagsQuery.data || [])
    .filter((tag) => selectedTags.includes(tag.id))
    .map((tag) => tag.name);
  const mappedFieldLabels = Array.from(new Set(
    formQuestions
      .map(({ key }) => targetFor(key))
      .filter((target) => target !== "_ignore")
      .map((target) => LEAD_FIELDS.find((field) => field.key === target)?.label ?? target),
  ));
  const recipientSummary = assigneeMode === "person"
    ? selectedUser?.name
      ? `${selectedUser.name}, direto (sem fila)`
      : "Escolha quem recebe"
    : selectedRoundRobin
      ? `Fila ${selectedRoundRobin.name}`
      : roundRobinId
        ? "Fila de distribuição"
        : "Regra padrão da organização";

  const header = (
    <DialogHeader className="flex-row items-center gap-2.5 space-y-0 pb-2 pl-4 pr-[62px] pt-3 text-left">
      {onBack && (
        <Button
          type="button"
          variant="ghost"
          className="h-8 shrink-0 gap-1 rounded-[6px] bg-[var(--app-surface-soft)] px-2 text-[12px] font-light shadow-none hover:bg-[var(--app-surface-hover)]"
          onClick={onBack}
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          Formulários
        </Button>
      )}
      <MetaIconChip icon={FileText} size="lg" />
      <div className="min-w-0 flex-1">
        <DialogTitle className="flex min-w-0 items-center gap-2 text-[14px] font-normal leading-5">
          <span className="truncate">{form.name}</span>
          {isNewConfig && (
            <Badge variant="secondary" className={cn(META_CHIP_CLASS, "bg-[var(--app-surface-soft)]")}>Novo</Badge>
          )}
        </DialogTitle>
        <DialogDescription className="truncate text-[10px] font-light text-[var(--app-text-tertiary)]">
          {[
            pageName || "Página conectada",
            instagramUsername ? `@${instagramUsername}` : null,
            config ? formatLeadCount(config.leads_received) : "ainda não configurado",
          ].filter(Boolean).join(" · ")}
        </DialogDescription>
      </div>
      {config && onToggleActive ? (
        <label className="flex shrink-0 items-center gap-2 text-[12px] font-light text-[var(--app-text-secondary)]">
          {receiving ? "Recebendo leads" : "Pausado"}
          <Switch
            checked={receiving}
            disabled={toggleActivePending}
            onCheckedChange={(next) => onToggleActive(next)}
            aria-label={receiving ? "Parar de receber leads deste formulário" : "Voltar a receber leads deste formulário"}
          />
        </label>
      ) : isNewConfig ? (
        <span className="hidden shrink-0 text-[12px] font-light text-[var(--app-text-tertiary)] sm:inline">
          Começa a receber ao salvar
        </span>
      ) : null}
    </DialogHeader>
  );

  const fieldsSection = (
    <MetaSection
      icon={FileText}
      title="Campos do lead"
      description="Ligue cada pergunta do formulário a um campo do Vimob"
      aside={
        <Badge variant="secondary" className={cn(META_CHIP_CLASS, "tabular-nums")}>
          {mappedCount} de {formQuestions.length}
        </Badge>
      }
      className="lg:min-h-full"
    >
      {questionLookup?.status === "loading" && (
        <p role="status" className="text-[12px] font-light text-[var(--app-text-tertiary)]">Carregando perguntas da Meta...</p>
      )}
      {questionLookup?.status === "unavailable" && (
        <p role="status" className="text-[12px] font-light text-[var(--app-text-tertiary)]">Perguntas da Meta indisponíveis. Os campos salvos estão abaixo.</p>
      )}
      {mappingConflicts.length > 0 && (
        <div role="alert" className="rounded-[6px] bg-destructive/10 p-2.5 text-[12px] font-light text-[var(--app-text-primary)]">
          <p className="font-normal">Revise as perguntas em conflito antes de salvar.</p>
          <ul className="mt-1 space-y-1">
            {mappingConflicts.map(({ target, fields }) => (
              <li key={`${target}:${fields.join(",")}`}>
                <strong className="font-normal">{LEAD_FIELDS.find(({ key }) => key === target)?.label ?? "Pergunta duplicada"}</strong>
                {" · "}{fields.map((field) => formQuestions.find(({ key }) => key === field)?.label ?? field).join(", ")}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="hidden grid-cols-[minmax(0,1fr)_18px_200px] gap-2 px-2.5 sm:grid">
        <span className="text-[10px] font-normal uppercase tracking-[0.06em] text-[var(--app-text-tertiary)]">Pergunta na Meta</span>
        <span />
        <span className="text-[10px] font-normal uppercase tracking-[0.06em] text-[var(--app-text-tertiary)]">Vai para</span>
      </div>
      <div className="flex flex-col gap-1.5">
        {formQuestions.map((question) => {
          const target = targetFor(question.key);
          const ignored = target === "_ignore";
          const conflicting = conflictingFields.has(question.key);
          return (
            <div
              key={question.key}
              className={cn(
                "grid grid-cols-1 items-center gap-2 rounded-[6px] bg-[var(--app-surface-solid)] py-1 pl-3 pr-1 sm:grid-cols-[minmax(0,1fr)_18px_200px]",
                conflicting && "ring-1 ring-inset ring-destructive/50",
              )}
            >
              <div className="min-w-0">
                <p className="truncate text-[12px] font-light text-[var(--app-text-primary)]" title={question.label || question.key}>
                  {question.label || question.key}
                </p>
                {question.label && question.label !== question.key && (
                  <p className="truncate text-[10px] font-light text-[var(--app-text-tertiary)]">{question.key}</p>
                )}
              </div>
              <ArrowRight className="hidden h-3.5 w-3.5 text-[var(--app-text-tertiary)] sm:block" aria-hidden="true" />
              <Select value={target} onValueChange={(value) => updateFieldMapping(question.key, value)}>
                <SelectTrigger
                  aria-label={`Campo do Vimob para ${question.label || question.key}`}
                  className={cn(
                    // Bloco cinza sobre a linha branca (o estilo do pop-up deixaria branco): mostra que é um campo para clicar.
                    "!h-[34px] rounded-[6px] border-0 !bg-[var(--app-surface-soft)] !text-[12px] font-light shadow-none hover:!bg-[var(--app-surface-hover)] max-sm:!h-11",
                    ignored && "text-[var(--app-text-tertiary)] ring-1 ring-inset ring-amber-500/50",
                  )}
                >
                  <SelectValue placeholder="Selecione" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="_ignore">Não usar</SelectItem>
                  {LEAD_FIELDS.map((field) => (
                    <SelectItem key={field.key} value={field.key}>{field.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          );
        })}
      </div>
      <p className="mt-auto pt-1 text-[11px] font-light leading-4 text-[var(--app-text-tertiary)]">
        Use &quot;Campo extra&quot; para guardar no lead uma pergunta que não tem campo próprio. A origem (campanha, anúncio e formulário) entra sozinha.
      </p>
    </MetaSection>
  );

  const queuePicker = canManageDistribution ? (
    <Popover
      open={queuePickerOpen}
      onOpenChange={(nextOpen) => {
        setQueuePickerOpen(nextOpen);
        if (!nextOpen) setQueueSearch("");
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={queuePickerOpen}
          aria-busy={roundRobinsLoading || roundRobinsFetching}
          disabled={roundRobinsLoading}
          className="h-11 w-full justify-between gap-2 rounded-[6px] border-0 bg-[var(--app-surface-solid)] px-3 font-light shadow-none hover:bg-[var(--app-surface-hover)]"
        >
          <span className="flex min-w-0 items-center gap-2.5">
            <Route className="h-4 w-4 shrink-0 text-[var(--app-text-tertiary)]" aria-hidden="true" />
            <span className="flex min-w-0 flex-col items-start leading-4">
              <span className="truncate text-[13px]">
                {roundRobinsLoading
                  ? "Carregando filas..."
                  : selectedRoundRobin?.name || (roundRobinId ? "Fila indisponível" : "Sem fila")}
              </span>
              <span className="truncate text-[11px] text-[var(--app-text-tertiary)]">
                {selectedRoundRobin
                  ? `${selectedRoundRobin.members.filter((member) => member.is_active !== false).length} participantes`
                  : "Usa a regra padrão da organização"}
              </span>
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-2">
            {selectedRoundRobin && (
              <MetaAvatarStack
                people={selectedRoundRobin.members
                  .filter((member) => member.user && member.is_active !== false)
                  .map((member) => ({ id: member.id, name: member.user?.name, avatar_url: member.user?.avatar_url }))}
              />
            )}
            <ChevronsUpDown className="h-4 w-4 opacity-50" />
          </span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="z-[160] w-[var(--radix-popover-trigger-width)] min-w-64 p-1">
        <Command shouldFilter={false}>
          <CommandInput placeholder="Buscar fila..." value={queueSearch} onValueChange={setQueueSearch} />
          <CommandList className="max-h-64">
            {roundRobinsError && (
              <p className="px-2 py-3 text-center text-sm text-destructive">Não foi possível carregar as filas.</p>
            )}
            {!roundRobinsError && matchingRoundRobins.length === 0 && (
              <p className="px-2 py-3 text-center text-sm text-muted-foreground">Nenhuma fila encontrada.</p>
            )}
            <CommandGroup>
              <CommandItem
                value="sem fila"
                onSelect={() => {
                  setRoundRobinId("");
                  setQueueSearch("");
                  setQueuePickerOpen(false);
                }}
              >
                <Check className={cn("mr-2 h-4 w-4", roundRobinId ? "opacity-0" : "opacity-100")} />
                Sem fila
              </CommandItem>
              {matchingRoundRobins.map((queue) => (
                <CommandItem
                  key={queue.id}
                  value={`${queue.name} ${queue.id}`}
                  onSelect={() => {
                    setRoundRobinId(queue.id);
                    setQueueSearch("");
                    setQueuePickerOpen(false);
                  }}
                >
                  <Check className={cn("mr-2 h-4 w-4", roundRobinId === queue.id ? "opacity-100" : "opacity-0")} />
                  <span className="truncate">{queue.name}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  ) : (
    <div className="rounded-[6px] bg-[var(--app-surface-solid)] px-3 py-2.5">
      <p className="flex items-center gap-2 text-[12px] font-normal text-[var(--app-text-primary)]">
        <Route className="h-3.5 w-3.5 text-[var(--app-text-tertiary)]" />
        Fila de distribuição
      </p>
      <p className="mt-1 text-[11px] font-light text-[var(--app-text-tertiary)]">
        Seu perfil não pode consultar ou alterar filas. A configuração atual será preservada.
      </p>
    </div>
  );

  const personPicker = (
    <Popover
      open={userPickerOpen}
      onOpenChange={(nextOpen) => {
        setUserPickerOpen(nextOpen);
        if (!nextOpen) setUserSearch("");
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={userPickerOpen}
          aria-busy={usersLoading}
          disabled={usersLoading}
          className={cn(
            "h-11 w-full justify-between gap-2 rounded-[6px] border-0 bg-[var(--app-surface-solid)] px-3 font-light shadow-none hover:bg-[var(--app-surface-hover)]",
            personMissing && "ring-1 ring-inset ring-amber-500/60",
          )}
        >
          <span className="flex min-w-0 items-center gap-2.5">
            {selectedUser ? (
              <MetaPersonAvatar name={selectedUser.name} src={selectedUser.avatar_url} />
            ) : (
              <UserRound className="h-4 w-4 shrink-0 text-[var(--app-text-tertiary)]" aria-hidden="true" />
            )}
            <span className={cn("truncate text-[13px]", !selectedUser && "text-[var(--app-text-tertiary)]")}>
              {usersLoading
                ? "Carregando usuários..."
                : selectedUser?.name || (assignedUserId ? "Usuário indisponível" : "Escolher quem recebe")}
            </span>
          </span>
          <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="z-[160] w-[var(--radix-popover-trigger-width)] min-w-64 p-1">
        <Command shouldFilter={false}>
          <CommandInput placeholder="Buscar usuário..." value={userSearch} onValueChange={setUserSearch} />
          <CommandList className="max-h-64">
            {matchingUsers.length === 0 && (
              <p className="px-2 py-3 text-center text-sm text-muted-foreground">Nenhum usuário encontrado.</p>
            )}
            <CommandGroup>
              {matchingUsers.map((user) => (
                <CommandItem
                  key={user.id}
                  value={`${user.name} ${user.id}`}
                  onSelect={() => {
                    setAssignedUserId(user.id);
                    setUserSearch("");
                    setUserPickerOpen(false);
                  }}
                >
                  <Check className={cn("mr-2 h-4 w-4", assignedUserId === user.id ? "opacity-100" : "opacity-0")} />
                  <MetaPersonAvatar name={user.name} src={user.avatar_url} className="mr-2 h-5 w-5" />
                  <span className="truncate">{user.name}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );

  const routingSection = (
    <MetaSection icon={Route} title="Atendimento" description="Para onde o lead vai e quem atende">
      <div className="flex flex-col gap-1.5">
        <span className="text-[12px] font-light text-[var(--app-text-secondary)]">Finalidade</span>
        <MetaSegmented
          label="Finalidade"
          value={purpose}
          onChange={setPurpose}
          options={PURPOSE_OPTIONS.map((option) => ({ value: option, label: option }))}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center">
          <span className="flex-1 text-[12px] font-light text-[var(--app-text-secondary)]">Quem recebe</span>
          {assigneeMode === "queue" && canManageDistribution && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 rounded-[6px] bg-primary px-2.5 text-[11px] font-light text-white shadow-none hover:bg-primary/90 hover:text-white"
              onClick={() => setQueueEditorOpen(true)}
            >
              <Plus className="mr-1 h-3.5 w-3.5" />
              Nova fila
            </Button>
          )}
        </div>
        <MetaSegmented<AssigneeMode>
          label="Quem recebe"
          value={assigneeMode}
          onChange={setAssigneeMode}
          disabled={assigneeModeLocked}
          options={[
            { value: "queue", label: "Fila de distribuição", icon: Route },
            { value: "person", label: "Uma pessoa", icon: UserRound },
          ]}
        />
        {assigneeMode === "queue" ? queuePicker : personPicker}
        <p className="text-[11px] font-light leading-4 text-[var(--app-text-tertiary)]">
          {assigneeMode === "person"
            ? selectedUser?.name
              ? `Todo lead deste formulário vai direto para ${selectedUser.name.split(" ")[0]}, sem precisar criar fila.`
              : "Escolha o usuário que recebe todos os leads deste formulário."
            : roundRobinId
              ? "Os leads se revezam entre os participantes da fila."
              : "Sem fila, o lead segue a regra padrão de distribuição da organização."}
        </p>
      </div>
    </MetaSection>
  );

  const propertySection = (
    <MetaSection icon={Home} title="Imóvel e tags" description="Preenche o interesse do lead e marca o card">
      {canViewProperties && (
        <div className="flex flex-col gap-1.5">
          <span className="text-[12px] font-light text-[var(--app-text-secondary)]">Imóvel do anúncio (opcional)</span>
          <div className="flex gap-2">
            <div className="min-w-0 flex-1">
              <PropertyPickerDialog
                properties={properties || []}
                selectedPropertyId={propertyId || null}
                onSelect={(property) => setPropertyId(property.id)}
              />
            </div>
            {propertyId && (
              <Button
                type="button"
                variant="ghost"
                className="h-10 rounded-[6px] bg-[var(--app-surface-solid)] px-3 text-[12px] font-light shadow-none"
                onClick={() => setPropertyId("")}
              >
                Limpar
              </Button>
            )}
          </div>
        </div>
      )}
      <div className="flex flex-col gap-1.5">
        <span className="flex items-center gap-1.5 text-[12px] font-light text-[var(--app-text-secondary)]">
          <Tag className="h-3.5 w-3.5" aria-hidden="true" />
          Tags que o lead recebe
        </span>
        <SearchableTagPicker
          tags={tagsQuery.data || []}
          selectedTagIds={selectedTags}
          onToggleTag={toggleTag}
          loading={tagsQuery.isLoading || tagsQuery.isFetching}
          error={tagsQuery.error}
          placeholder="Selecionar tags"
          maxSelected={100}
        />
      </div>
    </MetaSection>
  );

  const previewSection = (
    <MetaSection icon={Eye} title="Como o lead vai chegar" description="Resumo do que este formulário faz com cada lead">
      <div className="flex flex-col gap-2 rounded-[6px] bg-[var(--app-surface-solid)] p-3">
        <div className="flex flex-wrap gap-1.5">
          <Badge variant="secondary" className="rounded-[6px] border-0 font-light">Meta · {form.name}</Badge>
          <Badge variant="secondary" className="rounded-[6px] border-0 font-light">{purpose}</Badge>
          {propertyId && <Badge variant="secondary" className="rounded-[6px] border-0 font-light">Imóvel vinculado</Badge>}
          {tagNames.map((name) => (
            <Badge key={name} variant="secondary" className="font-light">{name}</Badge>
          ))}
        </div>
        <p className="text-[12px] font-light text-[var(--app-text-secondary)]">
          <span className="text-[var(--app-text-tertiary)]">Recebe: </span>
          {recipientSummary}
        </p>
        <p className="text-[12px] font-light text-[var(--app-text-secondary)]">
          <span className="text-[var(--app-text-tertiary)]">Campos preenchidos: </span>
          {mappedFieldLabels.length ? mappedFieldLabels.join(", ") : "nenhum"}
        </p>
      </div>
    </MetaSection>
  );

  return (
    <>
    <Dialog key={form.id} open={open} onOpenChange={handleOpenChange}>
      <DialogContent className={cn("flex h-[min(860px,calc(100dvh-24px))] w-[calc(100vw-24px)] max-w-[1220px] flex-col gap-0 overflow-hidden rounded-[8px] border-0 bg-[var(--app-surface-solid)] p-0 shadow-none sm:max-w-[1220px]", META_DIALOG_CLOSE_CLASS)}>
        {header}

        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="grid gap-[14px] px-4 pb-4 pt-1 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
            <div className="flex min-w-0 flex-col">{fieldsSection}</div>
            <div className="flex min-w-0 flex-col gap-[14px]">
              {routingSection}
              {propertySection}
              {previewSection}
            </div>
          </div>
        </div>

        <DialogFooter className="flex-row flex-wrap items-center gap-2 border-t border-[var(--app-border)] px-4 py-3 sm:justify-between sm:space-x-0">
          <div className="flex min-w-0 items-center gap-2">
            {config && onRequestDelete && (
              <Button
                type="button"
                variant="ghost"
                className="h-[34px] rounded-[6px] bg-[var(--app-surface-soft)] px-3 text-[12px] font-light text-[var(--app-text-secondary)] shadow-none hover:bg-[var(--app-surface-hover)] hover:text-destructive"
                onClick={onRequestDelete}
                disabled={saveConfig.isPending}
              >
                <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                Excluir configuração
              </Button>
            )}
            {unmappedCount > 0 && (
              <span className="flex items-center gap-1 rounded-[6px] bg-amber-500/10 px-2 py-0.5 text-[11px] font-light text-amber-700 dark:text-amber-300">
                <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                {unmappedCount} pergunta{unmappedCount === 1 ? "" : "s"} sem campo
              </span>
            )}
          </div>
          <div className="ml-auto flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              className="h-[34px] rounded-[6px] bg-[var(--app-surface-soft)] px-4 text-[12px] font-light shadow-none hover:bg-[var(--app-surface-hover)]"
              onClick={() => handleOpenChange(false)}
              disabled={saveConfig.isPending}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              className="h-[34px] min-w-[120px] rounded-[6px] bg-primary px-4 text-[12px] font-normal text-primary-foreground shadow-none hover:bg-primary/90"
              onClick={handleSave}
              disabled={saveConfig.isPending || personMissing}
              title={personMissing ? "Escolha quem recebe os leads" : undefined}
            >
              {saveConfig.isPending ? <RefreshCw className="mr-2 h-4 w-4 animate-spin" /> : <Check className="mr-2 h-4 w-4" />}
              {isNewConfig ? "Salvar e começar a receber" : "Salvar"}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    {canManageDistribution && (
      <DistributionQueueEditor
        open={queueEditorOpen}
        managedSchedulesAvailable={managedSchedules.isSuccess && managedSchedules.data}
        queueHoursAvailable={queueHours.isSuccess && queueHours.data}
        managedSchedulesChecking={managedSchedules.isPending || (managedSchedules.isError && managedSchedules.isFetching)}
        onRetryManagedSchedules={managedSchedules.isError ? () => void managedSchedules.refetch() : undefined}
        onOpenChange={setQueueEditorOpen}
        onSave={async (data) => {
          const createdQueue = await createQueue.mutateAsync(data);
          setAssigneeMode("queue");
          setRoundRobinId(createdQueue.id);
        }}
      />
    )}
    </>
  );
}
