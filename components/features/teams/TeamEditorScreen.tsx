"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Camera,
  Check,
  Clock3,
  Copy,
  CopyCheck,
  Crown,
  IdCard,
  Loader2,
  RefreshCw,
  Save,
  Search,
  ShieldX,
  UserPlus,
  Users,
} from "lucide-react";
import { toast } from "sonner";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { FormWizardDiscardDialog } from "@/components/shared/forms/FormWizardDiscardDialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { useAuth } from "@/contexts/AuthContext";
import { useTeamMembersAvailability } from "@/hooks/use-member-availability";
import { useOrganizationPresenceList } from "@/hooks/presence";
import {
  useCreateTeam,
  useTeam,
  useTeamEditorSnapshot,
  useReloadTeamEditor,
  useUpdateTeam,
} from "@/hooks/use-teams";
import { useUserAccessScope } from "@/hooks/use-user-access-scope";
import { useUserPermissions } from "@/hooks/use-user-permissions";
import { useUsers } from "@/hooks/use-users";
import {
  teamsAPI,
  type MemberAvailability,
  type Team,
  type CreateTeamInput,
} from "@/lib/api/teams";
import { VimobAPIError } from "@/lib/api/vimob-client";
import { createUUID } from "@/lib/client-id";
import { getInitials } from "@/lib/user-display";
import { normalizeSearchText } from "@/lib/search-text";
import { cn } from "@/lib/utils";
import { getVisibleTeamMemberIds, sameTeamMemberIds } from "@/lib/teams/team-editor-snapshot";
import { clearTeamCreateIntent, readTeamCreateIntent, saveTeamCreateIntent, teamCreateIntentKey, teamCreationErrorConfirmsNoResult, type StoredTeamCreateIntent, type TeamCreateIntent } from "@/lib/teams/team-create-intent";

import {
  DAYS_OF_WEEK,
  availabilityTimeOptions,
  availabilityWeekReviewReason,
  availabilityToWeek,
  createDefaultAvailabilityWeek,
  isValidAvailabilityWeek,
  toAvailabilityInput,
  type DaySchedule,
  type AvailabilityWeekReviewReason,
} from "./availability-week";
import { isAvailabilityClock } from "@/lib/teams/availability-clock";
import type { VimobAPIRequestIntent } from "@/lib/api/vimob-client";
import { assertManagementRequestIntent, captureManagementRequestIntent } from "@/lib/api/management-request";
import { TeamChangeHistory } from "./TeamChangeHistory";
import { TeamOperationalOverview } from "./TeamOperationalOverview";
import { TeamCreationPreview } from "@/components/features/teams/TeamCreationPreview";
import {
  TEAM_BUTTON,
  TEAM_EDITOR_CONTROLS,
  TEAM_HINT,
  TEAM_ICON_BLOCK,
  TEAM_INPUT,
  TEAM_LABEL,
  TEAM_PRIMARY_BUTTON,
  TEAM_ROW,
  TEAM_SMALL_BUTTON,
  TeamSection,
  TeamSummaryTile,
  teamChipClassName,
} from "./team-editor-ui";
import { TeamEditorDialogShell, TeamEditorWorkspace } from "./team-editor-dialog";

/** `embedded`: opened over Gestão › Equipes, which already provides the page around the pop-up. */
type TeamEditorScreenProps =
  ({ mode: "create"; teamId?: never; duplicateFromId?: string } | { mode: "edit"; teamId: string }) & { embedded?: boolean };

interface MemberSelection {
  userId: string;
  isLeader: boolean;
}

type ScheduleWarning = AvailabilityWeekReviewReason;

const MANAGEMENT_TEAMS_URL = "/crm/management?tab=teams";
const TEAM_EDITOR_LOADING_PANEL_HEIGHT_CLASS = "h-[600px]";
const TEAM_EDITOR_STEPS = [
  { id: "identity", label: "Identificação", description: "Nome, logo e situação" },
  { id: "members", label: "Membros e liderança", description: "Quem atende e quem lidera" },
  { id: "schedule", label: "Escala de atendimento", description: "Dias e horários de cada um" },
  { id: "review", label: "Revisão", description: "Conferir e salvar" },
];
type TeamEditorStep = "identity" | "members" | "schedule" | "review" | "history";
type TeamSchedulePresetId = "business" | "always" | "weekend";
/** Quick fills for one member's week; each keeps at least one active day. */
const TEAM_SCHEDULE_PRESETS: { id: TeamSchedulePresetId; label: string }[] = [
  { id: "business", label: "Comercial" },
  { id: "always", label: "Plantão 24h" },
  { id: "weekend", label: "Fim de semana" },
];
function buildSchedulePresetWeek(preset: TeamSchedulePresetId): DaySchedule[] {
  return Array.from({ length: 7 }, (_, day) => {
    if (preset === "always") return { day_of_week: day, is_active: true, is_all_day: true, start_time: "08:00", end_time: "18:00" };
    if (preset === "weekend") return { day_of_week: day, is_active: day === 0 || day === 6, is_all_day: false, start_time: "09:00", end_time: "17:00" };
    return { day_of_week: day, is_active: day >= 1, is_all_day: false, start_time: "08:00", end_time: day === 6 ? "12:00" : "18:00" };
  });
}

function clearConfirmedCreation(attempt: TeamCreateIntent) {
  try { clearTeamCreateIntent(window.sessionStorage, attempt.organizationId, attempt.userId); } catch { /* A confirmed response must not become an error because storage was disabled. */ }
}

function buildEditorFingerprint({
  name,
  logoUrl,
  isActive,
  members,
  weeksByUserId,
}: {
  name: string;
  logoUrl: string | null;
  isActive: boolean;
  members: MemberSelection[];
  weeksByUserId: Record<string, DaySchedule[]>;
}) {
  return JSON.stringify({
    name: name.trim(),
    logoUrl: logoUrl || null,
    isActive,
    members: [...members]
      .sort((left, right) => left.userId.localeCompare(right.userId))
      .map((member) => ({
        ...member,
        availability: [...(weeksByUserId[member.userId] || [])].sort(
          (left, right) => left.day_of_week - right.day_of_week,
        ),
      })),
  });
}

export default function TeamEditorScreen(props: TeamEditorScreenProps) {
  const isEditing = props.mode === "edit";
  const teamId = isEditing ? props.teamId : null;
  const title = isEditing ? "Editar equipe" : "Nova equipe";
  const embedded = props.embedded === true;
  /** Creating from a copy: members, leaders and weeks of this team fill the new one. */
  const duplicateFromId = props.mode === "create" ? props.duplicateFromId || null : null;
  const duplicateAppliedRef = useRef<string | null>(null);
  const router = useRouter();
  const wizardId = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const initializedRef = useRef<string | null>(null);
  const submitInFlightRef = useRef(false);
  const creationAttemptRef = useRef<TeamCreateIntent | null>(null);

  const { activeOrganization, profile } = useAuth();
  const organizationId = activeOrganization.organizationId || null;
  const userId = profile?.id || null;
  const userIdRef = useRef(userId);
  useEffect(() => { userIdRef.current = userId; }, [userId]);
  const organizationRef = useRef(organizationId);
  useEffect(() => { organizationRef.current = organizationId; }, [organizationId]);
  const currentTeamIdRef = useRef(teamId);
  const mountedRef = useRef(true);
  const submitOperationRef = useRef<AbortController | null>(null);
  const reloadOperationRef = useRef<AbortController | null>(null);
  useEffect(() => { currentTeamIdRef.current = teamId; }, [teamId]);
  useEffect(() => { mountedRef.current = true; return () => {
    mountedRef.current = false;
    submitOperationRef.current?.abort();
    reloadOperationRef.current?.abort();
  }; }, []);
  const access = useUserAccessScope();
  const { hasPermission, isLoading: permissionsLoading } = useUserPermissions();
  const canManageAllTeams =
    access.isAdmin || (!access.isTeamLeader && hasPermission("team_manage"));
  const canCheckCreationRecovery = !isEditing && Boolean(organizationId && userId) && hasPermission("team_manage");
  const canAccessEditor = isEditing
    ? canManageAllTeams ||
      (hasPermission("team_manage") && access.isTeamLeader && access.ledTeamIds.includes(props.teamId))
    : canManageAllTeams || canCheckCreationRecovery;

  const editorSnapshotQuery = useTeamEditorSnapshot(teamId, {
    enabled: isEditing && canAccessEditor,
  });
  const duplicateSourceQuery = useTeamEditorSnapshot(duplicateFromId, {
    enabled: !isEditing && Boolean(duplicateFromId) && canManageAllTeams,
  });
  const teamQuery = useTeam(teamId, {
    enabled: isEditing && canAccessEditor && editorSnapshotQuery.isSuccess,
  });
  const usersQuery = useUsers({ enabled: canAccessEditor && (isEditing || canManageAllTeams) });
  const team = teamQuery.data;
  const teamMemberIds = useMemo(
    () => team?.members?.map((member) => member.id) || [],
    [team?.members],
  );
  const availabilityQuery = useTeamMembersAvailability(teamMemberIds);
  const createTeam = useCreateTeam();
  const updateTeam = useUpdateTeam();
  const reloadTeamEditor = useReloadTeamEditor();

  const [name, setName] = useState("");
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [isActive, setIsActive] = useState(true);
  const [selectedMembers, setSelectedMembers] = useState<MemberSelection[]>([]);
  const [weeksByUserId, setWeeksByUserId] = useState<
    Record<string, DaySchedule[]>
  >({});
  const [warningByUserId, setWarningByUserId] = useState<
    Record<string, ScheduleWarning>
  >({});
  const [confirmedWarnings, setConfirmedWarnings] = useState<Set<string>>(
    new Set(),
  );
  const [activeScheduleUserId, setActiveScheduleUserId] = useState<
    string | null
  >(null);
  const [activeStep, setActiveStep] = useState<TeamEditorStep>("identity");
  const [memberQuery, setMemberQuery] = useState("");
  const [discardOpen, setDiscardOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isReloading, setIsReloading] = useState(false);
  const [saveConflict, setSaveConflict] = useState(false);
  const [isInitialized, setIsInitialized] = useState(false);
  const [savedFingerprint, setSavedFingerprint] = useState<string | null>(null);
  const [baseRevision, setBaseRevision] = useState<number | null>(null);
  const [baseMemberIds, setBaseMemberIds] = useState<string[] | null>(null);
  const [pendingCreation, setPendingCreation] = useState(false);
  const [recoverableCreation, setRecoverableCreation] = useState<StoredTeamCreateIntent | { status: "storage_unavailable" } | null>(null);

  const activeUsers = useMemo(
    () =>
      (usersQuery.data || []).filter(
        (user) => user.is_active !== false && Boolean(user.id),
      ),
    [usersQuery.data],
  );
  const activeUserIds = useMemo(
    () => new Set(activeUsers.map((user) => user.id)),
    [activeUsers],
  );
  const presenceQuery = useOrganizationPresenceList({
    enabled: canAccessEditor && activeUsers.length > 0,
  });
  const presenceByUserId = useMemo(
    () =>
      new Map(
        (presenceQuery.data?.users || []).map((presence) => [
          presence.user_id,
          presence,
        ]),
      ),
    [presenceQuery.data?.users],
  );
  const selectedUserIds = useMemo(
    () => new Set(selectedMembers.map((member) => member.userId)),
    [selectedMembers],
  );

  useEffect(() => {
    if (!logoFile) return;
    const objectUrl = URL.createObjectURL(logoFile);
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) setLogoPreview(objectUrl);
    });
    return () => {
      cancelled = true;
      URL.revokeObjectURL(objectUrl);
    };
  }, [logoFile]);

  const hydrateTeamEditor = useCallback((
    currentTeam: Team,
    availability: MemberAvailability[],
  ) => {
    submitInFlightRef.current = false;
    setIsSubmitting(false);
    setIsReloading(false);
    const weeks: Record<string, DaySchedule[]> = {};
    const warnings: Record<string, ScheduleWarning> = {};
    for (const member of currentTeam.members || []) {
      const saved = availability.filter(
        (entry) => entry.team_member_id === member.id,
      );
      weeks[member.user_id] = availabilityToWeek(saved);
      const reviewReason = availabilityWeekReviewReason(saved);
      if (reviewReason) warnings[member.user_id] = reviewReason;
    }
    const members = (currentTeam.members || []).map((member) => ({
      userId: member.user_id,
      isLeader: member.is_leader || false,
    }));

    setName(currentTeam.name);
    setLogoUrl(currentTeam.logo_url || null);
    setLogoFile(null);
    setLogoPreview(null);
    setIsActive(currentTeam.is_active !== false);
    setSelectedMembers(members);
    setWeeksByUserId(weeks);
    setWarningByUserId(warnings);
    setConfirmedWarnings(new Set());
    setActiveScheduleUserId(currentTeam.members?.[0]?.user_id || null);
    setSavedFingerprint(
      buildEditorFingerprint({
        name: currentTeam.name,
        logoUrl: currentTeam.logo_url || null,
        isActive: currentTeam.is_active !== false,
        members,
        weeksByUserId: weeks,
      }),
    );
    setBaseRevision(currentTeam.revision);
    setBaseMemberIds(getVisibleTeamMemberIds(currentTeam));
    setSaveConflict(false);
    setIsInitialized(true);
  }, []);

  useEffect(() => {
    if (!canAccessEditor) return;
    if (!isEditing) {
      const key = `create:${organizationId || "pending"}:${userId || "pending"}`;
      if (initializedRef.current === key) return;
      initializedRef.current = key;
      creationAttemptRef.current = null;
      setPendingCreation(false);
      try {
        // Synchronize the external session-storage snapshot only when this
        // principal's create scope opens; React state is not its source.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setRecoverableCreation(organizationId && userId ? readTeamCreateIntent(window.sessionStorage, organizationId, userId) : null);
      }
      catch { setRecoverableCreation({ status: "storage_unavailable" }); }
      submitInFlightRef.current = false;
      setIsSubmitting(false);
      setIsReloading(false);
      setActiveStep("identity");
      setName("");
      setLogoUrl(null);
      setLogoFile(null);
      setIsActive(true);
      setSelectedMembers([]);
      setWeeksByUserId({});
      setWarningByUserId({});
      setConfirmedWarnings(new Set());
      setActiveScheduleUserId(null);
      setBaseRevision(null);
      setBaseMemberIds(null);
      setSaveConflict(false);
      setSavedFingerprint(
        buildEditorFingerprint({
          name: "",
          logoUrl: null,
          isActive: true,
          members: [],
          weeksByUserId: {},
        }),
      );
      setIsInitialized(true);
      return;
    }

    const snapshot = editorSnapshotQuery.data;
    if (!snapshot || editorSnapshotQuery.isFetching) return;
    const key = `edit:${organizationId}:${snapshot.team.id}`;
    if (initializedRef.current === key) return;
    initializedRef.current = key;
    hydrateTeamEditor(snapshot.team, snapshot.availability);
  }, [
    canAccessEditor,
    editorSnapshotQuery.data,
    editorSnapshotQuery.isFetching,
    hydrateTeamEditor,
    isEditing,
    organizationId,
    userId,
  ]);

  // Copy of a team: runs once, after the empty create form is ready. Nothing is saved until "Criar equipe".
  const duplicateSource = duplicateSourceQuery.data;
  useEffect(() => {
    if (isEditing || !isInitialized || !duplicateFromId || !duplicateSource || usersQuery.data === undefined) return;
    if (duplicateAppliedRef.current === duplicateFromId) return;
    duplicateAppliedRef.current = duplicateFromId;
    const stillActive = new Set(usersQuery.data.filter((user) => user.is_active !== false).map((user) => user.id));
    const sourceMembers = (duplicateSource.team.members || []).filter((member) => stillActive.has(member.user_id));
    const weeks: Record<string, DaySchedule[]> = {};
    const warnings: Record<string, ScheduleWarning> = {};
    for (const member of sourceMembers) {
      const saved = duplicateSource.availability.filter((entry) => entry.team_member_id === member.id);
      weeks[member.user_id] = availabilityToWeek(saved);
      const reviewReason = availabilityWeekReviewReason(saved);
      if (reviewReason) warnings[member.user_id] = reviewReason;
    }
    queueMicrotask(() => {
      if (!mountedRef.current) return;
      setName(`${duplicateSource.team.name} (cópia)`);
      setSelectedMembers(sourceMembers.map((member) => ({ userId: member.user_id, isLeader: member.is_leader || false })));
      setWeeksByUserId(weeks);
      setWarningByUserId(warnings);
      setConfirmedWarnings(new Set());
      setActiveScheduleUserId(sourceMembers[0]?.user_id || null);
    });
  }, [duplicateFromId, duplicateSource, isEditing, isInitialized, usersQuery.data]);

  const isLoading =
    (!isEditing && Boolean(duplicateFromId) && canManageAllTeams && duplicateSourceQuery.isLoading) ||
    permissionsLoading ||
    access.isLoading ||
    (canCheckCreationRecovery && !isInitialized) ||
    (canAccessEditor && usersQuery.isLoading) ||
    (isEditing && editorSnapshotQuery.isLoading) ||
    (isEditing && !isInitialized && editorSnapshotQuery.isFetching) ||
    (isEditing && teamQuery.isLoading) ||
    (isEditing && teamMemberIds.length > 0 && availabilityQuery.isLoading);
  const accessScopeError =
    access.isError && !access.hasTenantTeamScope && !canManageAllTeams
      ? access.error
      : null;
  const queryError =
    (editorSnapshotQuery.data === undefined ? editorSnapshotQuery.error : null) ||
    (teamQuery.data === undefined ? teamQuery.error : null) ||
    (usersQuery.data === undefined ? usersQuery.error : null) ||
    (availabilityQuery.data === undefined ? availabilityQuery.error : null);
  const hasStaleEditorData = Boolean(
    (access.isError && (access.hasTenantTeamScope || canManageAllTeams)) ||
    (editorSnapshotQuery.isError && editorSnapshotQuery.data !== undefined) ||
    (teamQuery.isError && teamQuery.data !== undefined) ||
    (usersQuery.isError && usersQuery.data !== undefined) ||
    (availabilityQuery.isError && availabilityQuery.data !== undefined),
  );

  const savedMemberByUserId = useMemo(
    () =>
      new Map((team?.members || []).map((member) => [member.user_id, member])),
    [team?.members],
  );
  const selectedScheduleUsers = activeUsers.filter((user) =>
    selectedUserIds.has(user.id),
  );
  const activeScheduleUser =
    activeUsers.find((user) => user.id === activeScheduleUserId) ||
    selectedScheduleUsers[0];
  const activeScheduleSelection = activeScheduleUser
    ? selectedMembers.find((member) => member.userId === activeScheduleUser.id)
    : undefined;
  const activeWeek = activeScheduleUser
    ? weeksByUserId[activeScheduleUser.id]
    : undefined;

  const unresolvedWarnings = Object.keys(warningByUserId).filter(
    (userId) => selectedUserIds.has(userId) && !confirmedWarnings.has(userId),
  );
  const allWeeksValid = selectedMembers.every((member) =>
    isValidAvailabilityWeek(weeksByUserId[member.userId] || []),
  );
  const editorFingerprint = buildEditorFingerprint({
    name,
    logoUrl,
    isActive,
    members: selectedMembers,
    weeksByUserId,
  });
  const hasUnsavedChanges =
    Boolean(logoFile) ||
    editorFingerprint !== savedFingerprint ||
    Object.keys(warningByUserId).some(
      (userId) => selectedUserIds.has(userId) && confirmedWarnings.has(userId),
    );
  const hasRevisionConflict =
    saveConflict ||
    Boolean(
      isEditing &&
        team &&
        baseRevision !== null &&
        (team.revision !== baseRevision ||
          (baseMemberIds !== null &&
            !sameTeamMemberIds(getVisibleTeamMemberIds(team), baseMemberIds))),
    );
  const canSubmit = !recoverableCreation && ((pendingCreation && canAccessEditor && !isSubmitting && !isReloading) || (
    isInitialized &&
    (isEditing || canManageAllTeams) &&
    (!isEditing || (baseRevision !== null && baseMemberIds !== null)) &&
    Boolean(name.trim()) &&
    allWeeksValid &&
    unresolvedWarnings.length === 0 &&
    hasUnsavedChanges &&
    !hasRevisionConflict &&
    !hasStaleEditorData &&
    !isSubmitting &&
    !isReloading));

  const closeEditor = () => {
    if (isSubmitting || isReloading) return;
    if (pendingCreation || recoverableCreation) { router.push(MANAGEMENT_TEAMS_URL); return; }
    if (isInitialized && hasUnsavedChanges) {
      setDiscardOpen(true);
      return;
    }
    router.push(MANAGEMENT_TEAMS_URL);
  };
  const restoreCreationAttempt = () => {
    if (recoverableCreation?.status !== "ready") return;
    const attempt = recoverableCreation.intent;
    if (attempt.organizationId !== organizationId || attempt.userId !== userId) return;
    const members = (attempt.input.members || []).map((member) => ({ userId: member.userId, isLeader: member.isLeader || false }));
    setName(attempt.input.name);
    setLogoUrl(attempt.input.logo_url || null);
    setLogoFile(null);
    setLogoPreview(null);
    setIsActive(attempt.input.is_active !== false);
    setSelectedMembers(members);
    setWeeksByUserId(Object.fromEntries((attempt.input.members || []).map((member) => [member.userId, availabilityToWeek(member.availability || [])])));
    setWarningByUserId({});
    setConfirmedWarnings(new Set());
    setActiveScheduleUserId(members[0]?.userId || null);
    creationAttemptRef.current = attempt;
    setPendingCreation(true);
    setRecoverableCreation(null);
    setActiveStep("review");
  };
  const acknowledgeExpiredCreation = () => {
    if (recoverableCreation?.status !== "review_required" || !organizationId || !userId) return;
    try {
      const key = teamCreateIntentKey(organizationId, userId)!;
      window.sessionStorage.removeItem(key);
      if (window.sessionStorage.getItem(key) !== null) throw new Error("Storage did not clear the prior attempt");
      setRecoverableCreation(null);
    } catch { toast.error("O armazenamento da sessão continua indisponível."); }
  };
  const toggleMember = (userId: string) => {
    const savedMember = savedMemberByUserId.get(userId);
    if (!canManageAllTeams && savedMember?.is_leader) return;

    setSelectedMembers((current) => {
      const exists = current.some((member) => member.userId === userId);
      if (exists) return current.filter((member) => member.userId !== userId);
      return [...current, { userId, isLeader: false }];
    });
    if (!weeksByUserId[userId]) {
      setWeeksByUserId((current) => ({
        ...current,
        [userId]: createDefaultAvailabilityWeek(),
      }));
    }
    setActiveScheduleUserId(userId);
  };

  const toggleLeader = (userId: string) => {
    if (!canManageAllTeams) return;
    setSelectedMembers((current) =>
      current.map((member) =>
        member.userId === userId
          ? { ...member, isLeader: !member.isLeader }
          : member,
      ),
    );
  };

  const updateSchedule = (
    userId: string,
    dayOfWeek: number,
    update: Partial<DaySchedule>,
  ) => {
    setWeeksByUserId((current) => ({
      ...current,
      [userId]: (current[userId] || createDefaultAvailabilityWeek()).map(
        (entry) =>
          entry.day_of_week === dayOfWeek ? { ...entry, ...update } : entry,
      ),
    }));
  };

  const applyScheduleToAllDays = (userId: string, sourceDayOfWeek: number) => {
    setWeeksByUserId((current) => {
      const week = current[userId] || createDefaultAvailabilityWeek();
      const source = week.find((entry) => entry.day_of_week === sourceDayOfWeek);
      if (!source) return current;
      return {
        ...current,
        [userId]: week.map((entry) =>
          entry.is_active
            ? {
                ...entry,
                is_all_day: source.is_all_day,
                start_time: source.start_time,
                end_time: source.end_time,
              }
            : entry,
        ),
      };
    });
  };

  const applyScheduleToAllMembers = (sourceUserId: string) => {
    setWeeksByUserId((current) => {
      const sourceWeek = current[sourceUserId];
      if (!sourceWeek) return current;
      const next: typeof current = { ...current };
      selectedMembers.forEach((member) => {
        if (member.userId === sourceUserId) return;
        next[member.userId] = sourceWeek.map((entry) => ({ ...entry }));
      });
      return next;
    });
  };

  const applySchedulePreset = (userId: string, preset: TeamSchedulePresetId) => {
    setWeeksByUserId((current) => ({ ...current, [userId]: buildSchedulePresetWeek(preset) }));
  };

  const confirmScheduleWarning = (userId: string, checked: boolean) => {
    setConfirmedWarnings((current) => {
      const next = new Set(current);
      if (checked) next.add(userId);
      else next.delete(userId);
      return next;
    });
  };

  const uploadLogo = async (intent: VimobAPIRequestIntent) => {
    if (!canManageAllTeams || !logoFile) return logoUrl;
    const allowedTypes = ["image/jpeg", "image/png", "image/webp", "image/gif"];
    if (!allowedTypes.includes(logoFile.type)) {
      throw new Error("Use uma imagem JPG, PNG, WEBP ou GIF.");
    }
    if (logoFile.size > 5 * 1024 * 1024) {
      throw new Error("A logo deve ter no máximo 5 MB.");
    }
    return teamsAPI.uploadLogo(logoFile, organizationId, intent);
  };

  const handleLoadCurrentVersion = async () => {
    if (!isEditing || !team || isReloading) return;
    setIsReloading(true);
    const controller = new AbortController();
    reloadOperationRef.current = controller;
    const intent = captureManagementRequestIntent(controller.signal);
    try {
      const current = await reloadTeamEditor(team.id, intent);
      controller.signal.throwIfAborted();
      assertManagementRequestIntent(intent);
      if (!mountedRef.current || organizationRef.current !== organizationId || currentTeamIdRef.current !== teamId) return;
      if (!current) throw new Error("Não foi possível carregar a versão atual da equipe.");
      initializedRef.current = `edit:${organizationId}:${current.team.id}`;
      hydrateTeamEditor(current.team, current.availability);
      void usersQuery.refetch();
    } catch (error) {
      if (!mountedRef.current || organizationRef.current !== organizationId || currentTeamIdRef.current !== teamId || controller.signal.aborted) return;
      toast.error(
        error instanceof Error
          ? error.message
          : "Não foi possível carregar a versão atual da equipe.",
      );
    } finally {
      if (reloadOperationRef.current === controller) reloadOperationRef.current = null;
      if (mountedRef.current && organizationRef.current === organizationId && currentTeamIdRef.current === teamId) setIsReloading(false);
    }
  };

  const handleSubmit = async () => {
    if (!organizationId) return;
    if (!isEditing && !userId) return;
    if (submitInFlightRef.current) return;
    if (!canSubmit) {
      if (hasRevisionConflict) {
        toast.error("Carregue a versão atual da equipe antes de salvar.");
      } else if (unresolvedWarnings.length > 0) {
        toast.error(
          "Confirme a regularização das escalas antigas antes de salvar.",
        );
      } else {
        toast.error("Revise o nome e os sete dias da escala de cada membro.");
      }
      return;
    }

    submitInFlightRef.current = true;
    setIsSubmitting(true);
    const submittedOrganizationId = organizationId;
    const submittedUserId = userId;
    const controller = new AbortController();
    submitOperationRef.current = controller;
    const intent = captureManagementRequestIntent(controller.signal);
    const assertCurrentIntent = () => { controller.signal.throwIfAborted(); assertManagementRequestIntent(intent); };
    const isCreationReplay = !isEditing && Boolean(creationAttemptRef.current);
    const isCurrentSubmission = () => mountedRef.current && organizationRef.current === submittedOrganizationId && userIdRef.current === submittedUserId && currentTeamIdRef.current === teamId;
    try {
      if (!isEditing && creationAttemptRef.current) {
        const attempt = creationAttemptRef.current;
        await createTeam.mutateAsync({ ...attempt, intent });
        assertCurrentIntent();
        clearConfirmedCreation(attempt);
        if (isCurrentSubmission()) {
          creationAttemptRef.current = null;
          setPendingCreation(false);
          router.push(MANAGEMENT_TEAMS_URL);
        }
        return;
      }
      if (isEditing && logoFile && baseRevision !== null && baseMemberIds !== null) {
        const fresh = await teamQuery.refetch();
        assertCurrentIntent();
        if (!isCurrentSubmission()) return;
        if (fresh.isError) throw fresh.error;
        if (
          !fresh.data ||
          fresh.data.revision !== baseRevision ||
          !sameTeamMemberIds(getVisibleTeamMemberIds(fresh.data), baseMemberIds)
        ) {
          setSaveConflict(true);
          toast.error("A equipe mudou em outra sessão. Suas alterações foram preservadas.");
          return;
        }
      }
      assertCurrentIntent();
      const finalLogoUrl = await uploadLogo(intent);
      assertCurrentIntent();
      if (!isCurrentSubmission()) return;
      if (logoFile && finalLogoUrl) {
        // Keep a successful upload for retry after a transient mutation error.
        setLogoUrl(finalLogoUrl);
        setLogoFile(null);
        setLogoPreview(null);
      }
      const validMembers = selectedMembers.filter((member) =>
        activeUserIds.has(member.userId),
      );
      if (validMembers.length !== selectedMembers.length) {
        toast.info("Membros inativos foram removidos antes de salvar.");
      }
      const members = validMembers.map((member) => ({
        ...member,
        availability: toAvailabilityInput(weeksByUserId[member.userId]),
      }));

      if (isEditing) {
        if (!team || baseRevision === null || baseMemberIds === null) {
          throw new Error("Não foi possível confirmar a versão atual da equipe.");
        }
        const updatedTeam = await updateTeam.mutateAsync({
          organizationId,
          intent,
          id: team.id,
          expected_revision: baseRevision,
          expected_member_ids: baseMemberIds,
          members,
          preserveLeadership: !canManageAllTeams,
          ...(canManageAllTeams
            ? {
                name: name.trim(),
                logo_url: finalLogoUrl || null,
                is_active: isActive,
              }
            : {}),
        });
        assertCurrentIntent();
        if (!isCurrentSubmission()) return;
        const savedLogoUrl = updatedTeam.logo_url || finalLogoUrl || null;
        setSavedFingerprint(
          buildEditorFingerprint({
            name,
            logoUrl: savedLogoUrl,
            isActive,
            members: validMembers,
            weeksByUserId,
          }),
        );
        setSelectedMembers(validMembers);
        setBaseRevision(updatedTeam.revision);
        setBaseMemberIds(getVisibleTeamMemberIds(updatedTeam));
        setSaveConflict(false);
        setLogoUrl(savedLogoUrl);
        setLogoFile(null);
        setLogoPreview(null);
        setWarningByUserId({});
        setConfirmedWarnings(new Set());
        // The editor is a pop-up: once saved, it closes and the list shows the result.
        router.push(MANAGEMENT_TEAMS_URL);
      } else {
        const input: CreateTeamInput = {
          name: name.trim(),
          logo_url: finalLogoUrl || null,
          is_active: true,
          members,
        };
        const attempt: TeamCreateIntent = { input, idempotencyKey: createUUID(), organizationId, userId: userId! };
        if (!saveTeamCreateIntent(window.sessionStorage, attempt)) throw new Error("Não foi possível preservar a tentativa neste navegador. Libere o armazenamento da sessão antes de criar a equipe.");
        creationAttemptRef.current = attempt;
        setPendingCreation(true);
        await createTeam.mutateAsync({ ...attempt, intent });
        assertCurrentIntent();
        clearConfirmedCreation(attempt);
        if (isCurrentSubmission()) {
          creationAttemptRef.current = null;
          setPendingCreation(false);
          router.push(MANAGEMENT_TEAMS_URL);
        }
      }
    } catch (error) {
      if (!isCurrentSubmission() || controller.signal.aborted) return;
      // Validation/authorization errors confirm no creation. Timeout/network/
      // server errors retain the original payload and key for a safe replay.
      if (!isEditing && error instanceof VimobAPIError && teamCreationErrorConfirmsNoResult(error, isCreationReplay)) {
        if (creationAttemptRef.current) clearConfirmedCreation(creationAttemptRef.current);
        creationAttemptRef.current = null;
        setPendingCreation(false);
      }
      console.error("Error saving team editor:", error);
      if (
        error instanceof VimobAPIError &&
        error.code === "team_revision_conflict"
      ) {
        setSaveConflict(true);
        void teamQuery.refetch();
        toast.error("A equipe mudou em outra sessão. Suas alterações foram preservadas.");
        return;
      }
      toast.error(
        error instanceof Error
          ? error.message
          : "Não foi possível salvar a equipe.",
      );
    } finally {
      if (submitOperationRef.current === controller) submitOperationRef.current = null;
      if (isCurrentSubmission()) {
        submitInFlightRef.current = false;
        setIsSubmitting(false);
      }
    }
  };

  const discardDialog = (<FormWizardDiscardDialog open={discardOpen} onOpenChange={setDiscardOpen} busy={isSubmitting || isReloading} onConfirm={() => router.push(MANAGEMENT_TEAMS_URL)} />);

  if (isLoading) {
    return (
      <TeamEditorShell title={title} onClose={closeEditor} busy={isSubmitting || isReloading} discardDialog={discardDialog} embedded={embedded}>
        <TeamEditorLoading isEditing={isEditing} />
      </TeamEditorShell>
    );
  }

  if (accessScopeError) {
    return (
      <TeamEditorShell title={title} onClose={closeEditor} busy={isSubmitting || isReloading} discardDialog={discardDialog} embedded={embedded}>
        <EditorMessage
          icon={AlertTriangle}
          title="Não foi possível validar seu acesso"
          description="Confira sua conexão e tente novamente. Nenhuma alteração foi enviada."
          action={
            <Button
              type="button"
              onClick={() => void access.refetch()}
              className={TEAM_PRIMARY_BUTTON}
            >
              <RefreshCw className="h-4 w-4" />
              Tentar novamente
            </Button>
          }
        />
      </TeamEditorShell>
    );
  }

  if (!canAccessEditor || (!isEditing && !canManageAllTeams && !recoverableCreation && !pendingCreation)) {
    return (
      <TeamEditorShell title={title} onClose={closeEditor} busy={isSubmitting || isReloading} discardDialog={discardDialog} embedded={embedded}>
        <EditorMessage
          icon={ShieldX}
          title="Acesso não disponível"
          description={
            isEditing
              ? "Você só pode editar equipes dentro do seu escopo de liderança."
              : "Somente administradores ou perfis com gestão de equipes podem criar uma equipe."
          }
        />
      </TeamEditorShell>
    );
  }

  if (queryError || (isEditing && !team)) {
    return (
      <TeamEditorShell title={title} onClose={closeEditor} busy={isSubmitting || isReloading} discardDialog={discardDialog} embedded={embedded}>
        <EditorMessage
          icon={AlertTriangle}
          title={
            isEditing
              ? "Não foi possível carregar a equipe"
              : "Não foi possível preparar a nova equipe"
          }
          description="Confira sua conexão e tente novamente. Nenhuma alteração foi enviada."
          action={
            <Button
              type="button"
              onClick={() => {
                if (isEditing) {
                  void editorSnapshotQuery.refetch();
                }
                usersQuery.refetch();
                void access.refetch();
              }}
              className={TEAM_PRIMARY_BUTTON}
            >
              <RefreshCw className="h-4 w-4" />
              Tentar novamente
            </Button>
          }
        />
      </TeamEditorShell>
    );
  }

  const previewMembers = selectedMembers.flatMap((member) => {
    const user = activeUsers.find((candidate) => candidate.id === member.userId);
    return user ? [{
      id: user.id,
      name: user.name || "Usuário",
      avatarUrl: user.avatar_url,
      isLeader: member.isLeader,
      week: weeksByUserId[member.userId] || [],
    }] : [];
  });
  const draftPreview = (
    <TeamCreationPreview
      name={name}
      logoUrl={logoPreview || logoUrl}
      members={previewMembers}
    />
  );
  const leaderCount = selectedMembers.filter((member) => member.isLeader).length;
  const memberSummary = selectedMembers.length === 0
    ? "Sem membros"
    : `${selectedMembers.length} ${selectedMembers.length === 1 ? "membro" : "membros"} · ${leaderCount === 0 ? "sem líder" : `${leaderCount} ${leaderCount === 1 ? "líder" : "líderes"}`}`;
  const presenceLabelFor = (userId: string) => {
    const presence = presenceByUserId.get(userId);
    return !presenceQuery.canViewPresence
      ? null
      : presenceQuery.isPending
        ? "Carregando presença"
        : presenceQuery.isError
          ? "Presença indisponível"
          : presence?.presence_status === "online"
            ? "Online agora"
            : presence?.presence_status === "idle"
              ? "Ausente"
              : presence
                ? "Offline"
                : "Sem dados de presença";
  };
  const scheduleLabelFor = (userId: string) =>
    warningByUserId[userId] || !isValidAvailabilityWeek(weeksByUserId[userId] || [])
      ? "Revisar escala"
      : "Escala pronta";
  /** Members whose week blocks saving: flagged and not yet confirmed, or not a valid week. */
  const membersToReview = selectedScheduleUsers.filter((user) =>
    unresolvedWarnings.includes(user.id) || !isValidAvailabilityWeek(weeksByUserId[user.id] || []),
  );
  const normalizedMemberQuery = normalizeSearchText(memberQuery);
  /** Everyone in one grid: the team first, then who can still be added; the search narrows both. */
  const memberCards = [
    ...activeUsers.filter((user) => selectedUserIds.has(user.id)),
    ...activeUsers.filter((user) => !selectedUserIds.has(user.id)),
  ].filter((user) => !normalizedMemberQuery || normalizeSearchText(user.name || "").includes(normalizedMemberQuery));
  const statusText = isSubmitting
    ? isEditing
      ? "Salvando alterações..."
      : "Criando equipe..."
    : hasRevisionConflict
      ? "A equipe mudou. Carregue a versão atual antes de salvar."
    : canSubmit
      ? "Tudo pronto para salvar."
      : isEditing && !hasUnsavedChanges
        ? "Nenhuma alteração para salvar."
        : unresolvedWarnings.length > 0
          ? "Revise e confirme as escalas sinalizadas."
          : "Preencha o nome e mantenha uma escala válida para cada membro.";
  const editorSteps = [
    ...TEAM_EDITOR_STEPS.map((step) => ({
      ...step,
      done: step.id === "identity"
        ? Boolean(name.trim())
        : step.id === "members"
          ? selectedMembers.length > 0
          : step.id === "schedule"
            ? selectedMembers.length > 0 && allWeeksValid && unresolvedWarnings.length === 0
            : false,
    })),
    ...(isEditing && team ? [{ id: "history", label: "Histórico", description: "O que mudou na equipe", done: false }] : []),
  ];
  const statusBadge = isEditing ? (
    <span className={cn("inline-flex h-5 shrink-0 items-center rounded-[6px] px-2 text-[10px] font-normal", isActive ? "bg-[#e8f6ee] text-[#166c3b] dark:bg-emerald-500/15 dark:text-emerald-300" : "bg-[rgba(15,23,42,.06)] text-[#5c5c5c] dark:bg-white/[.08] dark:text-[var(--app-text-secondary)]")}>
      {isActive ? "Ativa" : "Inativa"}
    </span>
  ) : null;

  return (
    <>
      <TeamEditorWorkspace
        steps={editorSteps.map((step) => ({
          ...step,
          disabled: isSubmitting || isReloading,
          buttonId: `${wizardId}-${step.id}-tab`,
          panelId: `${wizardId}-${step.id}-panel`,
          tourId: `management-team-step-${step.id}`,
        }))}
        activeStep={activeStep}
        onStepChange={(step) => {
          if (!isSubmitting && !isReloading && editorSteps.some((entry) => entry.id === step)) {
            setActiveStep(step as TeamEditorStep);
          }
        }}
        title={title}
        subtitle={isEditing && team?.name ? team.name : duplicateSource ? `Cópia de ${duplicateSource.team.name}` : "Preencha as partes e crie a equipe"}
        leading={(
          <Avatar className="h-9 w-9 shrink-0 rounded-[8px]">
            <AvatarImage src={logoPreview || logoUrl || undefined} />
            <AvatarFallback className="rounded-[8px] bg-[rgba(255,69,41,.5)] text-[12px] font-light text-white">
              {getInitials(name || "Equipe", { fallback: "?" })}
            </AvatarFallback>
          </Avatar>
        )}
        titleBadge={statusBadge}
        overview={isEditing && team ? (
          <TeamOperationalOverview team={team} availability={availabilityQuery.data || []} activeUserIds={usersQuery.isSuccess ? activeUserIds : undefined} />
        ) : undefined}
        aside={draftPreview}
        onClose={closeEditor}
        busy={isSubmitting || isReloading}
        embedded={embedded}
        status={{ text: statusText, tone: canSubmit ? "ready" : "pending" }}
        actions={(
          <>
            <Button type="button" className={cn(TEAM_BUTTON, "h-10 px-4 md:text-[13px]")} onClick={closeEditor} disabled={isSubmitting || isReloading}>
              Cancelar
            </Button>
            <Button
              type="button"
              data-tour="management-team-save"
              onClick={handleSubmit}
              disabled={!canSubmit}
              aria-busy={isSubmitting}
              className={cn(TEAM_PRIMARY_BUTTON, "h-10 md:text-[13px]")}
            >
              {isSubmitting ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : isEditing ? (
                <Save className="mr-2 h-4 w-4" />
              ) : (
                <Check className="mr-2 h-4 w-4" />
              )}
              {isSubmitting
                ? isEditing
                  ? "Salvando..."
                  : "Criando..."
                : isEditing
                  ? "Salvar alterações"
                  : "Criar equipe"}
            </Button>
          </>
        )}
      >
        <div
          data-tour="management-team-editor"
          id={`${wizardId}-${activeStep}-panel`}
          role="tabpanel"
          aria-labelledby={`${wizardId}-${activeStep}-tab`}
          tabIndex={0}
          className="flex min-h-full flex-col gap-[14px] text-[12px] font-light focus-visible:outline-none"
        >
          {pendingCreation && !isEditing && !isSubmitting && (
            <p role="status" className="rounded-[8px] bg-amber-500/10 p-3 text-[11px] text-amber-700 dark:text-amber-300">
              A resposta da criação não foi confirmada. Os dados foram preservados. Repetir usa a mesma tentativa e recupera a equipe, sem criar uma cópia.
            </p>
          )}
          {recoverableCreation && !isEditing && (
            <div role="status" className="space-y-2 rounded-[8px] bg-amber-500/10 p-3 text-[11px] text-amber-700 dark:text-amber-300">
              <p>{recoverableCreation.status === "ready"
                ? "Uma criação anterior está sem resposta confirmada. Recupere os dados para revisar e repetir a mesma tentativa."
                : recoverableCreation.status === "storage_unavailable"
                  ? "Não foi possível conferir as tentativas salvas neste navegador. Libere o armazenamento da sessão e atualize a página antes de criar outra equipe."
                  : "A tentativa anterior expirou ou não pôde ser recuperada. Confira o resultado na lista de equipes antes de continuar."}</p>
              <div className="flex flex-wrap gap-2">
                {recoverableCreation.status === "ready" && <Button type="button" onClick={restoreCreationAttempt} className={TEAM_BUTTON}>Recuperar tentativa</Button>}
                <Button type="button" asChild className={TEAM_BUTTON}><Link href={MANAGEMENT_TEAMS_URL}>Ver equipes</Link></Button>
                {recoverableCreation.status === "review_required" && canManageAllTeams && <Button type="button" onClick={acknowledgeExpiredCreation} className={TEAM_BUTTON}>Conferi a lista e quero iniciar uma nova criação</Button>}
              </div>
            </div>
          )}
        {hasStaleEditorData && (
          <div
            role="status"
            className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-[8px] bg-amber-500/10 px-3 py-2 text-[11px] text-amber-700 dark:text-amber-300"
          >
            <span>Alguns dados podem estar desatualizados. A verificação preserva suas alterações.</span>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                if (isEditing) {
                  void editorSnapshotQuery.refetch();
                }
                usersQuery.refetch();
                void access.refetch();
              }}
              className={TEAM_SMALL_BUTTON}
            >
              <RefreshCw className="h-3 w-3" />
              Verificar dados atuais
            </Button>
          </div>
        )}

        {isEditing && hasRevisionConflict && (
          <div
            role="alert"
            className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-[8px] bg-amber-500/10 px-3 py-2 text-[11px] text-amber-700 dark:text-amber-300"
          >
            <span>
              Esta equipe foi alterada em outra sessão. Suas alterações estão
              preservadas. Recarregue a versão atual antes de salvar.
            </span>
            <Button
              type="button"
              variant="ghost"
              onClick={() => void handleLoadCurrentVersion()}
              disabled={isReloading}
              className={TEAM_SMALL_BUTTON}
            >
              {isReloading ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <RefreshCw className="h-3 w-3" />
              )}
              Descartar alterações e carregar versão atual
            </Button>
          </div>
        )}
          <fieldset disabled={isSubmitting || isReloading || pendingCreation || Boolean(recoverableCreation) || (!isEditing && !canManageAllTeams)} className={cn("flex min-w-0 flex-1 flex-col gap-[14px] border-0 p-0 [&>section[data-team-panel]]:flex-1", TEAM_EDITOR_CONTROLS)}>
          {activeStep === "identity" && (
        <TeamSection
          tourId="management-team-identity"
          icon={IdCard}
          title="Identificação"
          description="Nome, logo e se a equipe recebe leads"
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
            <div className="flex shrink-0 flex-col items-center gap-2">
              <button
                type="button"
                className="group relative h-[72px] w-[72px] shrink-0 overflow-hidden rounded-[8px] bg-[rgba(255,69,41,.5)] text-white transition-colors enabled:hover:bg-[#ff4529] disabled:cursor-default"
                onClick={() => fileInputRef.current?.click()}
                disabled={!canManageAllTeams}
                aria-label="Alterar logo da equipe"
              >
                <Avatar className="h-full w-full rounded-[8px]">
                  <AvatarImage src={logoPreview || logoUrl || undefined} />
                  <AvatarFallback className="rounded-[8px] bg-transparent text-[20px] font-light text-white">
                    {getInitials(name || "Equipe", { fallback: "?" })}
                  </AvatarFallback>
                </Avatar>
                {canManageAllTeams && (
                  <span className="absolute inset-0 grid place-items-center bg-[#ff4529] opacity-0 transition-opacity group-hover:opacity-100">
                    <Camera className="h-4 w-4" />
                  </span>
                )}
              </button>
              {canManageAllTeams && <span className={TEAM_HINT}>Toque para trocar</span>}
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              className="hidden"
              onChange={(event) => setLogoFile(event.target.files?.[0] || null)}
            />
            <div className="flex min-w-0 flex-1 flex-col gap-[10px]">
              <div className="flex flex-col gap-[5px]">
                <label htmlFor="team-name" className={TEAM_LABEL}>
                  Nome da equipe <span className="text-[#d6331a]">*</span>
                </label>
                <input
                  id="team-name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  disabled={!canManageAllTeams}
                  maxLength={120}
                  placeholder="Ex.: Equipe Comercial"
                  className={TEAM_INPUT}
                />
              </div>
              {isEditing && canManageAllTeams && (
                <div className={cn(TEAM_ROW, "justify-between")}>
                  <div className="min-w-0">
                    <p className="m-0 text-[12px] text-[#151515] dark:text-[var(--app-text-primary)]">Equipe ativa</p>
                    <p className={TEAM_HINT}>Desativada, não recebe leads de nenhuma fila</p>
                  </div>
                  <Switch
                    checked={isActive}
                    onCheckedChange={setIsActive}
                    aria-label="Equipe ativa"
                  />
                </div>
              )}
            </div>
          </div>
        </TeamSection>
          )}
          {activeStep === "members" && (
          <TeamSection
            tourId="management-team-members"
            data-team-panel="members"
            icon={Users}
            title="Membros e liderança"
          >
            <label className="relative block w-full max-w-[300px]">
              <span className="sr-only">Buscar usuário por nome</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8f959b]" aria-hidden="true" />
              <input
                value={memberQuery}
                onChange={(event) => setMemberQuery(event.target.value)}
                placeholder="Buscar por nome"
                className={cn(TEAM_INPUT, "pl-8")}
              />
            </label>
            {/* One grid for everyone: who is in the team shows up selected, in orange. */}
            <div
              data-team-members-scroll
              className="scrollbar-thin grid max-h-[min(480px,52dvh)] min-h-0 grid-cols-2 content-start gap-2 overflow-y-auto focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-primary/30 sm:grid-cols-3 md:grid-cols-4"
              role="region"
              aria-label="Lista rolável de membros"
              tabIndex={0}
            >
              {memberCards.map((user) => {
                const selection = selectedMembers.find((member) => member.userId === user.id);
                const selected = Boolean(selection);
                const lockedLeader = !canManageAllTeams && savedMemberByUserId.get(user.id)?.is_leader;
                const presence = presenceByUserId.get(user.id);
                const presenceLabel = presenceLabelFor(user.id);
                return (
                  <div
                    key={user.id}
                    data-selected={selected ? "true" : undefined}
                    className={cn(
                      "relative flex min-w-0 flex-col items-center gap-[6px] rounded-[8px] px-2 py-2.5 text-center transition-colors",
                      selected ? "bg-[rgba(255,69,41,.5)] text-white" : "bg-white text-[#151515] hover:bg-[#fff1ec] dark:bg-white/[.06] dark:text-[var(--app-text-primary)] dark:hover:bg-white/[.1]",
                    )}
                  >
                    {/* The whole block adds or removes the person; Líder and Escala sit above it. */}
                    <button
                      type="button"
                      onClick={() => toggleMember(user.id)}
                      disabled={selected && lockedLeader}
                      aria-pressed={selected}
                      aria-label={`${selected ? "Remover" : "Adicionar"} ${user.name || "usuário"}`}
                      className="absolute inset-0 cursor-pointer rounded-[8px] border-0 bg-transparent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-primary disabled:cursor-not-allowed"
                    />
                    <span className="pointer-events-none relative shrink-0">
                      <Avatar className="h-9 w-9">
                        <AvatarImage src={user.avatar_url || undefined} />
                        <AvatarFallback className={cn("text-[11px] font-light text-white", selected ? "bg-white/25" : "bg-[rgba(255,69,41,.5)]")}>
                          {getInitials(user.name, { fallback: "?" })}
                        </AvatarFallback>
                      </Avatar>
                      {presenceQuery.canViewPresence && presence && (
                        <span
                          className={cn(
                            "absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-white",
                            presence.presence_status === "online"
                              ? "bg-success"
                              : presence.presence_status === "idle"
                                ? "bg-warning"
                                : "bg-[#8f959b]",
                          )}
                          aria-hidden="true"
                        />
                      )}
                    </span>
                    <span className="pointer-events-none relative w-full min-w-0">
                      <span className="block truncate text-[12px]" title={user.name || undefined}>{user.name || "Usuário"}</span>
                      <span className={cn("block truncate text-[10px]", selected ? "text-white/85" : "text-[#666] dark:text-[var(--app-text-secondary)]")}>
                        {selected ? scheduleLabelFor(user.id) : presenceLabel || "Fora da equipe"}
                      </span>
                    </span>
                    {selected && (
                      <span className="relative flex w-full gap-1">
                        <button
                          type="button"
                          aria-pressed={Boolean(selection?.isLeader)}
                          aria-label={`${selection?.isLeader ? "Remover liderança de" : "Definir como líder"} ${user.name || "usuário"}`}
                          onClick={() => toggleLeader(user.id)}
                          disabled={!canManageAllTeams}
                          className={cn(
                            "inline-flex h-7 min-w-0 flex-1 items-center justify-center gap-1 rounded-[6px] border-0 px-1.5 text-[11px] transition-colors disabled:cursor-not-allowed",
                            selection?.isLeader ? "bg-white font-normal text-[#d6331a]" : "bg-white/20 font-light text-white hover:bg-white/30",
                          )}
                        >
                          <Crown className="h-3 w-3 shrink-0" aria-hidden="true" /> Líder
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setActiveScheduleUserId(user.id);
                            setActiveStep("schedule");
                          }}
                          aria-pressed={activeScheduleUser?.id === user.id}
                          aria-label={`Ver escala de ${user.name || "usuário"}`}
                          title="Ver escala"
                          className="grid h-7 w-7 shrink-0 place-items-center rounded-[6px] border-0 bg-white/20 text-white transition-colors hover:bg-white/30"
                        >
                          <Clock3 className="h-3 w-3" aria-hidden="true" />
                        </button>
                      </span>
                    )}
                  </div>
                );
              })}
              {memberCards.length === 0 && (
                <p className="col-span-full m-0 px-1 py-2 text-[12px] text-[#666] dark:text-[var(--app-text-secondary)]">
                  {normalizedMemberQuery ? "Ninguém encontrado com esse nome." : "Nenhum usuário ativo para adicionar."}
                </p>
              )}
            </div>
            <p className={TEAM_HINT}>Clique na pessoa para pôr na equipe e clique de novo para tirar. O líder vê os leads de toda a equipe e recebe os avisos de atraso junto com o gestor.</p>
          </TeamSection>
          )}
          {activeStep === "schedule" && (
          <TeamSection
            tourId="management-team-schedule"
            data-team-panel="schedule"
            icon={Clock3}
            title="Escala de atendimento"
            description="Dias e horários em que cada membro recebe leads"
            actions={activeScheduleUser && activeScheduleSelection && selectedMembers.length > 1 ? (
              <button
                type="button"
                onClick={() => applyScheduleToAllMembers(activeScheduleUser.id)}
                className={cn(teamChipClassName(false), "gap-1.5")}
                title="Aplicar esta escala a todos os membros da equipe"
              >
                <CopyCheck className="h-3 w-3" />
                Aplicar a todos
              </button>
            ) : undefined}
          >
            {selectedScheduleUsers.length > 0 && (
              <div className="flex gap-1.5 overflow-x-auto pb-0.5" role="group" aria-label="Escolher membro">
                {selectedScheduleUsers.map((user) => {
                  const selected = user.id === activeScheduleUser?.id;
                  return (
                    <button
                      key={user.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setActiveScheduleUserId(user.id)}
                      className={cn(teamChipClassName(selected), "shrink-0 pl-1")}
                    >
                      <Avatar className="h-5 w-5">
                        <AvatarImage src={user.avatar_url || undefined} />
                        <AvatarFallback className={cn("text-[8px] font-normal text-white", selected ? "bg-white/25" : "bg-[rgba(255,69,41,.5)]")}>
                          {getInitials(user.name, { fallback: "?" })}
                        </AvatarFallback>
                      </Avatar>
                      {(user.name || "Usuário").split(" ")[0]}
                      {(warningByUserId[user.id] || !isValidAvailabilityWeek(weeksByUserId[user.id] || [])) && <AlertTriangle className="h-3 w-3" aria-label="Revisar escala" />}
                    </button>
                  );
                })}
              </div>
            )}
            {activeScheduleUser && activeScheduleSelection && activeWeek ? (
              <div className="flex min-h-0 flex-1 flex-col gap-[10px]">
                <div className={cn(TEAM_ROW, "flex-wrap gap-y-2")}>
                  <span className="min-w-0 flex-1 basis-[180px]">
                    <span className="block text-[12px] text-[#151515] dark:text-[var(--app-text-primary)]">Modelo rápido</span>
                    <span className={TEAM_HINT}>Preenche a semana de {activeScheduleUser.name}</span>
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {TEAM_SCHEDULE_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => applySchedulePreset(activeScheduleUser.id, preset.id)}
                        className={cn(teamChipClassName(false), "bg-[#f4f5f6] dark:bg-white/[.04]")}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                {warningByUserId[activeScheduleUser.id] && (
                  <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-[6px] bg-amber-500/10 px-2.5 py-2 text-amber-700 dark:text-amber-300">
                    <div className="flex min-w-0 items-center gap-2">
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                      <p className="text-[11px] font-normal">
                        {warningByUserId[activeScheduleUser.id] === "invalid" ? "Corrija os horários pendentes e confirme esta escala." : "Revise esta escala antes de salvar."}
                      </p>
                    </div>
                    <label className="flex h-7 cursor-pointer items-center gap-2 rounded-[6px] bg-amber-500/10 px-2 !text-[11px]">
                      <input
                        type="checkbox"
                        checked={confirmedWarnings.has(activeScheduleUser.id)}
                        onChange={(event) =>
                          confirmScheduleWarning(
                            activeScheduleUser.id,
                            event.target.checked,
                          )
                        }
                        className="h-3.5 w-3.5 rounded-[4px] accent-primary"
                      />
                      Escala revisada
                    </label>
                  </div>
                )}

                <div
                  data-team-schedule-scroll
                  className="scrollbar-thin flex min-h-0 flex-col gap-1.5 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-primary/30"
                  role="region"
                  aria-label={`Escala semanal de ${activeScheduleUser.name}`}
                  tabIndex={0}
                >
                  {activeWeek.map((day) => (
                    <div
                      key={day.day_of_week}
                      className={cn(
                        "flex min-h-[42px] min-w-0 flex-nowrap items-center gap-2 rounded-[6px] bg-white px-[11px] py-1.5 dark:bg-white/[.06] xl:gap-[10px]",
                        !day.is_active && "text-[#8f959b] dark:text-[var(--app-text-tertiary)]",
                      )}
                    >
                      <Switch
                        checked={day.is_active}
                        aria-label={`Ativar ${DAYS_OF_WEEK[day.day_of_week]}`}
                        onCheckedChange={(checked) =>
                          updateSchedule(activeScheduleUser.id, day.day_of_week, { is_active: checked })
                        }
                        className="h-4 w-7 [&>span]:h-3 [&>span]:w-3 [&>span]:data-[state=checked]:translate-x-3"
                      />
                      <span className="w-9 shrink-0 truncate text-[12px] xl:w-[92px]" title={DAYS_OF_WEEK[day.day_of_week]}>
                        <span className="xl:hidden">{DAYS_OF_WEEK[day.day_of_week].slice(0, 3)}</span>
                        <span className="hidden xl:inline">{DAYS_OF_WEEK[day.day_of_week]}</span>
                      </span>
                      {day.is_active ? (
                        <>
                          <label className="flex shrink-0 items-center gap-1.5 text-[11px] text-[var(--app-text-secondary)]" title="Dia inteiro (24h)">
                            <Switch
                              checked={day.is_all_day}
                              aria-label={`Atender 24h em ${DAYS_OF_WEEK[day.day_of_week]}`}
                              onCheckedChange={(checked) =>
                                updateSchedule(activeScheduleUser.id, day.day_of_week, { is_all_day: checked })
                              }
                              className="h-4 w-7 [&>span]:h-3 [&>span]:w-3 [&>span]:data-[state=checked]:translate-x-3"
                            />
                            <span className="hidden xl:inline">24h</span>
                          </label>
                          {day.is_all_day ? (
                            <span className="min-w-0 flex-1 truncate text-right text-[12px] text-[#5c5c5c] dark:text-[var(--app-text-secondary)]">
                              Recebe o dia inteiro
                            </span>
                          ) : (
                            <div className="flex min-w-0 flex-1 items-center justify-end gap-1.5">
                              <TimeSelect
                                value={day.start_time}
                                label={`Início de ${DAYS_OF_WEEK[day.day_of_week]}`}
                                onChange={(value) =>
                                  updateSchedule(activeScheduleUser.id, day.day_of_week, { start_time: value })
                                }
                              />
                              <span className="shrink-0 text-[11px] text-[#666] dark:text-[var(--app-text-secondary)]">até</span>
                              <TimeSelect
                                value={day.end_time}
                                label={`Fim de ${DAYS_OF_WEEK[day.day_of_week]}`}
                                onChange={(value) =>
                                  updateSchedule(activeScheduleUser.id, day.day_of_week, { end_time: value })
                                }
                              />
                            </div>
                          )}
                          <button
                            type="button"
                            onClick={() => applyScheduleToAllDays(activeScheduleUser.id, day.day_of_week)}
                            className="grid h-7 w-7 shrink-0 place-items-center rounded-[6px] text-[#666] transition-colors hover:bg-[#f4f5f6] hover:text-[#151515] dark:text-[var(--app-text-secondary)] dark:hover:bg-white/[.06] dark:hover:text-[var(--app-text-primary)]"
                            title={`Aplicar horário de ${DAYS_OF_WEEK[day.day_of_week]} a todos os dias ativos`}
                            aria-label={`Aplicar horário de ${DAYS_OF_WEEK[day.day_of_week]} a todos os dias ativos`}
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                        </>
                      ) : (
                        <span className="min-w-0 flex-1 truncate text-right text-[12px]">
                          Não recebe leads neste dia
                        </span>
                      )}
                    </div>
                  ))}
                </div>
                <p className={TEAM_HINT}>Use o ícone de copiar em um dia para repetir o mesmo horário nos outros dias ativos.</p>
              </div>
            ) : (
              <div className="flex min-h-[220px] flex-1 flex-col items-center justify-center px-5 text-center">
                <span className={cn(TEAM_ICON_BLOCK, "mb-3 h-10 w-10 rounded-[8px]")}>
                  <UserPlus className="h-5 w-5" />
                </span>
                <h3 className="m-0 text-[13px] font-normal">
                  {activeScheduleUser
                    ? `${activeScheduleUser.name || "Usuário"} está fora da equipe`
                    : "Adicione membros para montar a escala"}
                </h3>
                <p className={cn(TEAM_HINT, "mt-1 max-w-sm")}>
                  {activeScheduleUser
                    ? "Ative o vínculo para configurar e salvar a escala."
                    : "Cada membro recebe leads apenas nos dias e horários da escala dele."}
                </p>
                <Button
                  type="button"
                  onClick={() => activeScheduleUser ? toggleMember(activeScheduleUser.id) : setActiveStep("members")}
                  className={cn(TEAM_PRIMARY_BUTTON, "mt-3")}
                >
                  {activeScheduleUser ? "Adicionar à equipe" : "Adicionar membros"}
                </Button>
              </div>
            )}
          </TeamSection>
          )}
          {activeStep === "review" && (
            <TeamSection icon={Check} title="Revisão" description={isEditing ? "Confira antes de salvar" : "Confira antes de criar"}>
              {!name.trim() && (
                <p role="alert" className="rounded-[6px] bg-[#fff1ec] px-3 py-2 text-[11px] text-[#b3330f] dark:bg-[#ff4529]/15 dark:text-[#ff8a73]">Preencha o nome da equipe.</p>
              )}
              {selectedMembers.length > 0 && leaderCount === 0 && (
                <p className="rounded-[6px] bg-[#fff1ec] px-3 py-2 text-[11px] text-[#b3330f] dark:bg-[#ff4529]/15 dark:text-[#ff8a73]">Equipe sem líder: os avisos de atraso vão só para o gestor.</p>
              )}
              {!allWeeksValid && selectedMembers.length > 0 && (
                <p role="alert" className="rounded-[6px] bg-destructive/10 px-3 py-2 text-[11px] text-destructive">
                  Há uma escala inválida. Mantenha ao menos um dia ativo, confira os sete dias e use horários inicial e final diferentes.
                </p>
              )}
              {membersToReview.length > 0 && (
                <div role="alert" className="flex flex-col gap-[6px] rounded-[6px] bg-[#fff1ec] px-3 py-2 text-[11px] text-[#b3330f] dark:bg-[#ff4529]/15 dark:text-[#ff8a73]">
                  <p className="m-0">
                    {membersToReview.length === 1 ? "Falta revisar a escala de 1 membro" : `Falta revisar a escala de ${membersToReview.length} membros`} antes de salvar. Abra cada um, corrija os horários pendentes e, se aparecer o aviso, marque &quot;Escala revisada&quot;.
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {membersToReview.map((user) => (
                      <button
                        key={user.id}
                        type="button"
                        onClick={() => {
                          setActiveScheduleUserId(user.id);
                          setActiveStep("schedule");
                        }}
                        className={teamChipClassName(false)}
                        aria-label={`Revisar escala de ${user.name || "usuário"}`}
                      >
                        <Clock3 className="h-3 w-3" aria-hidden="true" /> {user.name || "Usuário"}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div className="grid grid-cols-1 gap-[10px] sm:grid-cols-3">
                <TeamSummaryTile label="Nome">{name.trim() || "—"}</TeamSummaryTile>
                <TeamSummaryTile label="Situação">{isActive ? "Ativa" : "Inativa"}</TeamSummaryTile>
                <TeamSummaryTile label="Membros">{memberSummary}</TeamSummaryTile>
              </div>
            </TeamSection>
          )}
          {activeStep === "history" && isEditing && team && <TeamChangeHistory teamId={team.id} />}
          </fieldset>
        </div>
      </TeamEditorWorkspace>
      {discardDialog}
    </>
  );
}

/** Loading, error and no-access states, in the same pop-up as the editor. */
function TeamEditorShell({ title, onClose, busy, children, discardDialog, embedded }: {
  embedded: boolean;
  title: string;
  onClose: () => void;
  busy: boolean;
  children: ReactNode;
  discardDialog: ReactNode;
}) {
  return (
    <>
      <TeamEditorDialogShell title={title} onClose={onClose} busy={busy} embedded={embedded}>{children}</TeamEditorDialogShell>
      {discardDialog}
    </>
  );
}

function TimeSelect({
  value,
  label,
  onChange,
}: {
  value: string;
  label: string;
  onChange: (value: string) => void;
}) {
  return (
    <Select value={isAvailabilityClock(value) ? value : undefined} onValueChange={onChange}>
      <SelectTrigger
        aria-label={label}
        className="h-[34px] w-[84px] min-w-[66px] shrink rounded-[6px] border-0 bg-[#f4f5f6] px-2 text-[12px] font-light shadow-none dark:bg-white/[.04] max-md:h-11"
      >
        <SelectValue placeholder="Revisar horário" />
      </SelectTrigger>
      <SelectContent className="max-h-[260px] rounded-[8px] border-0 p-1">
        {availabilityTimeOptions(value).map((time) => (
          <SelectItem
            key={time}
            value={time}
            className="rounded-[6px] text-[12px] font-light"
          >
            {time}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function TeamEditorLoading({ isEditing }: { isEditing: boolean }) {
  return (
    <div className="w-full space-y-3 pb-8">
      <Skeleton className="h-8 w-40 rounded-[6px]" />
      {isEditing && (
        <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
          {Array.from({ length: 5 }).map((_, index) => (
            <Skeleton key={index} className="h-[70px] rounded-[8px]" />
          ))}
        </div>
      )}
      <Skeleton className="h-16 w-full rounded-[8px]" />
      <div
        className={cn(
          "grid min-w-0 gap-3 lg:grid-cols-[minmax(300px,0.42fr)_minmax(0,0.58fr)]",
          isEditing &&
            "2xl:grid-cols-[minmax(340px,420px)_minmax(400px,1fr)_minmax(260px,320px)]",
        )}
      >
        {Array.from({ length: isEditing ? 3 : 2 }).map((_, index) => (
          <Skeleton
            key={index}
            className={cn(
              TEAM_EDITOR_LOADING_PANEL_HEIGHT_CLASS,
              "rounded-[8px]",
            )}
          />
        ))}
      </div>
    </div>
  );
}

function EditorMessage({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: typeof AlertTriangle;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="mx-auto flex min-h-[52vh] w-full max-w-[720px] flex-col items-center justify-center rounded-[8px] bg-[var(--app-surface-solid)] px-5 py-10 text-center">
      <span className={cn(TEAM_ICON_BLOCK, "mb-3 h-10 w-10")}>
        <Icon className="h-5 w-5" />
      </span>
      <h2 className="m-0 text-[14px] font-normal">{title}</h2>
      <p className="mt-1 max-w-md text-[12px] font-light leading-[18px] text-[var(--app-text-tertiary)]">
        {description}
      </p>
      {action && <div className="mt-4">{action}</div>}
      <Button
        asChild
        variant="ghost"
        className={cn(TEAM_BUTTON, "mt-3")}
      >
        <Link href={MANAGEMENT_TEAMS_URL}>Voltar para Gestão</Link>
      </Button>
    </div>
  );
}
