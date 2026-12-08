import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { getCurrentTimeForInput, getBrasiliaTime } from "@/lib/utils";
import {
  useCreateScheduleEvent,
  useCompleteScheduleEvent,
  useScheduleCapabilities,
  useScheduleEvents,
  useRescheduleScheduleEvent,
  useUpdateScheduleEvent,
  useDeleteScheduleEvent,
  EventType,
  ScheduleEvent,
  ScheduleEventVisibility,
  ScheduleOutcome,
} from "@/hooks/use-schedule-events";
import { useScheduleUsers } from "@/hooks/use-schedule-users";
import { useLeads } from "@/hooks/use-leads";
import { useProperties, useProperty } from "@/hooks/use-properties";
import { useScheduleComments } from "@/hooks/use-schedule-comments";
import { useScheduleEventAssignees } from "@/hooks/use-schedule-event-assignees";
import { useTeams } from "@/hooks/use-teams";
import { useGoogleCalendarStatus } from "@/hooks/use-google-calendar";
import { PropertyPreviewDialog } from "@/components/features/properties/PropertyPreviewDialog";
import { useOrganizationModules } from "@/hooks/use-organization-modules";
import { useUserPermissions } from "@/hooks/use-user-permissions";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useAuth } from "@/contexts/AuthContext";
import { scheduleClockInputSchema } from "@/lib/validation/schedule";
import { cn } from "@/lib/utils";
import {
  buildScheduleEventInterval,
  buildScheduleEventTimingPatch,
  getScheduleAllDaySpan,
} from "@/lib/schedule-event-draft";
import {
  EventCommentsSection,
  EventDaySection,
  EventFormFooter,
  EventFormHeader,
  EventLeadSection,
  EventNoticesSection,
  EventNotesField,
  EventPeopleSection,
  EventPlaceSection,
  EventPropertySection,
  EventRepeatVisibilitySection,
  EventStatusBlock,
  EventTimeSection,
  EventTitleField,
  EventTypeSection,
  type InlineOutcomeOption,
} from "@/components/features/schedule/event-sheet/EventFormSections";
import { BTN, SS, Warn } from "@/components/features/schedule/event-sheet/event-form-ui";
import { getGoogleSyncFeedback } from "@/components/features/schedule/google-sync-presentation";
import {
  getScheduleOutcomeLabel,
  getSimpleScheduleCompletionOutcome,
  DEFAULT_SCHEDULE_TIME_ZONE,
  isAttendanceScheduleType,
  scheduleStatusForOutcome,
  shouldPreserveAttendanceHistory,
} from "@/lib/schedule-outcome";
import {
  formatScheduleZonedTime,
  getLocalScheduleCivilDateKey,
  getNextScheduleCivilDate,
  getScheduleCivilDateKey,
  scheduleCivilDateKeyToLocalDate,
  scheduleCivilDateTimeToDate,
  scheduleFutureCivilDateTimeToDate,
} from "@/lib/schedule-time-zone";
import {
  applyTeamSelection,
  buildAutoScheduleTitle,
  buildDisplayAssignees,
  formatPropertyPrice,
  formatScheduleDayShort,
  formatScheduleTimestamp,
  getAvailableAssignees,
  getDefaultDurationMinutes,
  getQuickDayOptions,
  getReminderSelectValue,
  getStoredDurationMinutes,
  getSchedulePerformerName,
  inferSchedulePlaceKind,
  isRecurrenceRule,
  parseReminderSelectValue,
  reminderOptions,
  scheduleTimeChips,
  type RecurrenceRule,
  type SchedulePlaceKind,
} from "@/components/features/schedule/event-sheet/model";

interface EventSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  event?: ScheduleEvent | null;
  defaultUserId?: string;
  defaultDate?: Date;
  defaultTime?: string;
  defaultType?: EventType;
  /** Title suggested for a new activity (e.g. "Retornar contato com Ana"); the user can edit it. */
  defaultTitle?: string;
  leadId?: string;
  leadName?: string;
  /** Lead phone shown under the lead name, when the caller already has it. */
  leadPhone?: string | null;
  /** Open straight on the result step of an existing visit/meeting ("Concluir" or "Remarcar" from the lead card). */
  initialOutcome?: "pick" | "rescheduled";
}

interface ScheduleDraftStart {
  date: Date;
  time: string;
  preferredStartTime: string | null;
}

function getNextScheduleQuarterHourDraft(
  value: Date | string | number,
  timeZone: string,
): ScheduleDraftStart | null {
  const instant = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(instant.getTime())) return null;

  const quarterHour = 15 * 60 * 1000;
  const nextInstant = new Date(
    Math.floor(instant.getTime() / quarterHour) * quarterHour + quarterHour,
  );
  const civilDate = getScheduleCivilDateKey(nextInstant, timeZone);
  const date = civilDate ? scheduleCivilDateKeyToLocalDate(civilDate) : null;
  const time = formatScheduleZonedTime(nextInstant, timeZone);
  return date && scheduleClockInputSchema.safeParse(time).success
    ? { date, time, preferredStartTime: nextInstant.toISOString() }
    : null;
}

function getInitialScheduleDraft({
  defaultDate,
  defaultTime,
  now,
  timeZone,
}: {
  defaultDate?: Date;
  defaultTime?: string;
  now: Date;
  timeZone: string;
}): ScheduleDraftStart {
  const fallback = getNextScheduleQuarterHourDraft(now, timeZone);
  const currentCivilDate = getScheduleCivilDateKey(now, timeZone);
  const currentDate = currentCivilDate
    ? scheduleCivilDateKeyToLocalDate(currentCivilDate)
    : null;
  const currentTime = formatScheduleZonedTime(now, timeZone);
  const safeFallback =
    fallback ||
    (currentDate && scheduleClockInputSchema.safeParse(currentTime).success
      ? {
          date: currentDate,
          time: currentTime,
          preferredStartTime: now.toISOString(),
        }
      : {
          date: getBrasiliaTime(),
          time: getCurrentTimeForInput(),
          preferredStartTime: null,
        });

  if (!defaultDate || Number.isNaN(defaultDate.getTime())) return safeFallback;

  const civilDate = getLocalScheduleCivilDateKey(defaultDate);
  const date = scheduleCivilDateKeyToLocalDate(civilDate);
  if (!date) return safeFallback;

  const parsedDefaultTime = scheduleClockInputSchema.safeParse(defaultTime);
  const localClock = `${String(defaultDate.getHours()).padStart(2, "0")}:${String(
    defaultDate.getMinutes(),
  ).padStart(2, "0")}`;
  const time = parsedDefaultTime.success ? parsedDefaultTime.data : localClock;
  const hasExplicitTime =
    parsedDefaultTime.success ||
    defaultDate.getHours() !== 0 ||
    defaultDate.getMinutes() !== 0 ||
    defaultDate.getSeconds() !== 0;

  if (civilDate === currentCivilDate) {
    if (!hasExplicitTime) return safeFallback;
    const futureStart = scheduleFutureCivilDateTimeToDate(
      civilDate,
      time,
      timeZone,
      now,
    );
    if (!futureStart) return safeFallback;
    return {
      date,
      time,
      preferredStartTime: futureStart.toISOString(),
    };
  }

  return { date, time, preferredStartTime: null };
}

export function EventSheet({
  open,
  onOpenChange,
  event,
  defaultUserId,
  defaultDate,
  defaultTime,
  defaultType,
  defaultTitle,
  leadId,
  leadName,
  leadPhone,
  initialOutcome,
}: EventSheetProps) {
  const { activeOrganization } = useAuth();
  const organizationId = activeOrganization.organizationId;
  const { hasPermission } = useUserPermissions();
  const { hasModule } = useOrganizationModules();
  const hasAgendaModule = hasModule("agenda");
  const canManageSchedule = hasAgendaModule && hasPermission("schedule_manage");
  const scheduleCapabilitiesQuery = useScheduleCapabilities({
    enabled: open && hasAgendaModule,
  });
  const scheduleCapabilities = scheduleCapabilitiesQuery.data;
  const scheduleTimeZone =
    scheduleCapabilities?.timeZone || DEFAULT_SCHEDULE_TIME_ZONE;
  const scheduleTimeZoneReady =
    scheduleCapabilitiesQuery.isSuccess &&
    Boolean(scheduleCapabilities?.timeZone?.trim());
  const canViewProperties =
    hasModule("properties") &&
    (hasPermission("property_view") || hasPermission("property_manage"));
  const isExisting = !!event;
  const isMasked = Boolean(event?.is_masked);
  const isCompleted = !isMasked && [
    "completed",
    "no_show",
    "cancelled",
    "canceled",
  ].includes(event?.status || "");
  const canReopen =
    !isAttendanceScheduleType(event?.event_type) &&
    (event?.status === "completed" ||
      ((event?.status === "cancelled" || event?.status === "canceled") &&
        event?.outcome !== "rescheduled"));
  const outcomeEventType: EventType = [
    "call",
    "email",
    "meeting",
    "task",
    "message",
    "visit",
  ].includes(event?.event_type || "")
    ? (event?.event_type as EventType)
    : "task";
  const requiresAttendanceOutcome = isAttendanceScheduleType(outcomeEventType);
  const preservesAppointmentTiming = isExisting && requiresAttendanceOutcome;
  const hasAttendanceHistoryLink =
    Boolean(event?.rescheduled_from_event_id || event?.rescheduled_to_event_id);
  const preservesAttendanceHistory =
    shouldPreserveAttendanceHistory(outcomeEventType, event?.status) ||
    hasAttendanceHistoryLink;
  const [isEditing, setIsEditing] = useState(false);
  // `users`: quem pode ser dono da atividade. `allUsers`: qualquer colega ativo, que pode ir junto.
  const { data: users = [], allUsers } = useScheduleUsers({
    enabled: open && hasAgendaModule,
  });
  const outcomeUsers =
    event?.user_id && !users.some((user) => user.id === event.user_id)
      ? [
          {
            id: event.user_id,
            name: event.user?.name || "Responsável do evento",
            avatar_url: event.user?.avatar_url || null,
          },
          ...users,
        ]
      : users;
  const { data: teams = [] } = useTeams({
    enabled: open && canManageSchedule && !isMasked && isEditing,
  });
  const createEvent = useCreateScheduleEvent();
  const updateEvent = useUpdateScheduleEvent();
  const completeEvent = useCompleteScheduleEvent();
  const rescheduleEvent = useRescheduleScheduleEvent();
  const deleteEvent = useDeleteScheduleEvent();
  // Result chosen in "Como foi?" (inline, inside the form).
  const [outcomeChoice, setOutcomeChoice] = useState<string | null>(null);
  const [outcomeNotes, setOutcomeNotes] = useState("");
  const [outcomeError, setOutcomeError] = useState<string | null>(null);
  // A request to open on the result step ("Remarcar" from the lead card) is
  // honored once per opening, only when the form's own "Como foi?" allows it.
  const outcomeRequest = open && event && initialOutcome ? `${event.id}:${initialOutcome}` : null;
  const [handledOutcomeRequest, setHandledOutcomeRequest] = useState<string | null>(null);
  if (outcomeRequest !== handledOutcomeRequest) {
    setHandledOutcomeRequest(outcomeRequest);
    if (outcomeRequest && canManageSchedule && !isMasked && !isCompleted && requiresAttendanceOutcome) {
      setOutcomeChoice(initialOutcome === "rescheduled" ? "rescheduled" : null);
    }
  }

  const locked =
    !canManageSchedule || isMasked || isCompleted || (isExisting && !isEditing);

  const [selectedType, setSelectedType] = useState<EventType>("task");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [location, setLocation] = useState("");
  const [primaryUserId, setPrimaryUserId] = useState("");
  const [visibility, setVisibility] =
    useState<ScheduleEventVisibility>("default");
  const [date, setDate] = useState<Date | undefined>(undefined);
  const [time, setTime] = useState("");
  const [duration, setDuration] = useState(30);
  const [isAllDay, setIsAllDay] = useState(false);
  const [preferredStartTime, setPreferredStartTime] = useState<string | null>(
    null,
  );
  const [reminderMinutes, setReminderMinutes] = useState<number | null>(30);
  const durationTouched = useRef(false);
  const initializedDraftIdentityRef = useRef<string | null>(null);
  const createRequestRef = useRef<{ signature: string; id: string } | null>(null);
  const [initializedDraftIdentity, setInitializedDraftIdentity] = useState<
    string | null
  >(null);
  const [recurrenceRule, setRecurrenceRule] = useState<RecurrenceRule>("none");

  const draftIdentity = event?.id
    ? `${organizationId || "none"}:event:${event.id}`
    : `${organizationId || "none"}:new:${leadId || ""}:${defaultDate?.getTime() ?? ""}:${defaultTime || ""}:${defaultType || ""}`;
  const draftOrganizationIdRef = useRef(organizationId);

  const [leadSearch, setLeadSearch] = useState("");
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null);
  const [selectedLeadName, setSelectedLeadName] = useState<string | null>(null);
  const [selectedLeadPhone, setSelectedLeadPhone] = useState<string | null>(null);
  const [todayKey, setTodayKey] = useState<string | null>(null);
  const [showLeadSelector, setShowLeadSelector] = useState(false);
  const {
    data: searchedLeads = [],
    isLoading: leadsLoading,
    isFetching: leadsFetching,
    isError: leadsError,
    refetch: refetchLeads,
  } = useLeads(
    { search: leadSearch, limit: 20 },
    { enabled: open && hasAgendaModule && showLeadSelector },
  );

  const [selectedPropertyId, setSelectedPropertyId] = useState<string | null>(
    null,
  );
  const [selectedPropertyLabel, setSelectedPropertyLabel] = useState<
    string | null
  >(null);
  const [propertyPreviewOpen, setPropertyPreviewOpen] = useState(false);
  const [propertyPickerOpen, setPropertyPickerOpen] = useState(false);
  const [propertySearch, setPropertySearch] = useState("");
  const deferredPropertySearch = useDebouncedValue(propertySearch.trim(), 300);
  const {
    data: allProperties = [],
    isLoading: propertiesInitialLoading,
    isFetching: propertiesFetching,
  } = useProperties(
    deferredPropertySearch,
    {},
    {
      enabled:
        hasAgendaModule &&
        canViewProperties &&
        (propertyPickerOpen || propertyPreviewOpen),
      limit: 50,
    },
  );
  const propertiesLoading = propertiesInitialLoading || propertiesFetching;
  const persistedPropertyQuery = useProperty(
    open && hasAgendaModule && canViewProperties && !isMasked ? selectedPropertyId : null,
  );
  const persistedProperty = persistedPropertyQuery.data;
  const previewProperty = useMemo(
    () =>
      selectedPropertyId
        ? persistedProperty || allProperties.find(
            (property) => property.id === selectedPropertyId,
          ) || null
        : null,
    [allProperties, persistedProperty, selectedPropertyId],
  );

  const [showAssigneePicker, setShowAssigneePicker] = useState(false);
  const [selectedTeamId, setSelectedTeamId] = useState("");
  const [draftAssigneeIds, setDraftAssigneeIds] = useState<string[]>([]);
  const [assigneeDraftReady, setAssigneeDraftReady] = useState(true);
  const assigneeFallbackHydratedForEvent = useRef<string | null>(null);
  const {
    assignees,
    isLoading: assigneesLoading,
    isFetching: assigneesFetching,
    isError: assigneesError,
    refetch: refetchAssignees,
  } = useScheduleEventAssignees(
    open && hasAgendaModule && !isMasked ? event?.id : undefined,
  );
  const { comments, addComment, isAdding, isLoading: commentsLoading, isError: commentsError, refetch: refetchComments } = useScheduleComments(
    open && hasAgendaModule && !isMasked ? event?.id : undefined,
  );
  const [commentText, setCommentText] = useState("");
  const isLoading =
    createEvent.isPending ||
    updateEvent.isPending ||
    completeEvent.isPending ||
    rescheduleEvent.isPending ||
    deleteEvent.isPending ||
    isAdding;
  const allDaySpan = useMemo(
    () => event?.is_all_day
      ? getScheduleAllDaySpan(event.start_time, event.end_time, scheduleTimeZone)
      : undefined,
    [event, scheduleTimeZone],
  );

  const assignableUserIds = useMemo(
    () => new Set(users.map((user) => user.id)),
    [users],
  );
  const assignableTeams = useMemo(
    () =>
      teams
        .map((team) => ({
          ...team,
          members: (team.members || []).filter((member) =>
            assignableUserIds.has(member.user?.id || member.user_id),
          ),
        }))
        .filter((team) => team.members.length > 0),
    [assignableUserIds, teams],
  );

  useEffect(() => {
    if (open && !hasAgendaModule) onOpenChange(false);
  }, [hasAgendaModule, onOpenChange, open]);

  useEffect(() => {
    if (draftOrganizationIdRef.current === organizationId) return;
    draftOrganizationIdRef.current = organizationId;
    initializedDraftIdentityRef.current = null;
    queueMicrotask(() => {
      setInitializedDraftIdentity(null);
      setPreferredStartTime(null);
      if (open) onOpenChange(false);
    });
  }, [onOpenChange, open, organizationId]);

  const resetDraft = useCallback((preserveTransientDrafts = false) => {
    createRequestRef.current = null;
    if (event) {
      const parsedStartDate = event.start_time
        ? new Date(event.start_time)
        : getBrasiliaTime();
      const displayDateKey = getScheduleCivilDateKey(
        event.start_time || Date.now(),
        scheduleTimeZone,
      );
      const displayStartDate = displayDateKey
        ? scheduleCivilDateKeyToLocalDate(displayDateKey)
        : null;
      const safeStartDate =
        displayStartDate ||
        (Number.isNaN(parsedStartDate.getTime())
          ? getBrasiliaTime()
          : parsedStartDate);
      const nextDuration = getStoredDurationMinutes({
        start: parsedStartDate,
        end:
          event.start_time && event.end_time ? new Date(event.end_time) : null,
        eventType: event.event_type,
      });
      // Existing activities open ready to edit (approved agenda form).
      setIsEditing(true);
      setSelectedType((event.event_type as EventType) || "task");
      setTitle(event.title || "");
      setDescription(event.description || "");
      setLocation(event.location || "");
      setPrimaryUserId(event.user_id || defaultUserId || "");
      setVisibility(event.visibility || "default");
      setDate(safeStartDate);
      setPreferredStartTime(event.start_time || null);
      setTime(
        event.start_time
          ? formatScheduleZonedTime(event.start_time, scheduleTimeZone)
          : getCurrentTimeForInput(),
      );
      setIsAllDay(Boolean(event.is_all_day));
      setReminderMinutes(event.reminder_minutes ?? null);
      setSelectedLeadId(event.lead_id || null);
      setSelectedLeadName(event.lead?.name || null);
      setSelectedLeadPhone(event.lead?.phone || null);
      setSelectedPropertyId(event.property_id || null);
      setSelectedPropertyLabel(
        event.property
          ? `${event.property.code ? `${event.property.code} · ` : ""}${event.property.title || "Imóvel"}`
          : null,
      );
      setRecurrenceRule(
        isRecurrenceRule(event.recurrence_rule)
          ? event.recurrence_rule
          : "none",
      );
      setDuration(nextDuration);
      const embeddedAssigneeIds = event.assignee_user_ids;
      const hasEmbeddedAssignees = Array.isArray(embeddedAssigneeIds);
      setDraftAssigneeIds(
        hasEmbeddedAssignees
          ? embeddedAssigneeIds.filter((userId) => userId !== event.user_id)
          : [],
      );
      setAssigneeDraftReady(hasEmbeddedAssignees);
      assigneeFallbackHydratedForEvent.current = hasEmbeddedAssignees
        ? event.id
        : null;
      durationTouched.current = false;
    } else {
      setIsEditing(true);
      setSelectedType(defaultType || "task");
      setTitle(defaultTitle || "");
      setDescription("");
      setLocation("");
      setPrimaryUserId(defaultUserId || "");
      setVisibility("default");
      const initialStart = getInitialScheduleDraft({
        defaultDate,
        defaultTime,
        now: new Date(),
        timeZone: scheduleTimeZone,
      });
      setDate(initialStart.date);
      setTime(initialStart.time);
      setPreferredStartTime(initialStart.preferredStartTime);
      setIsAllDay(false);
      setReminderMinutes(30);
      setSelectedLeadId(leadId || null);
      setSelectedLeadName(leadName || null);
      setSelectedLeadPhone(leadPhone || null);
      setSelectedPropertyId(null);
      setSelectedPropertyLabel(null);
      setDuration(getDefaultDurationMinutes(defaultType || "task"));
      setRecurrenceRule("none");
      setDraftAssigneeIds([]);
      setAssigneeDraftReady(true);
      assigneeFallbackHydratedForEvent.current = null;
      durationTouched.current = false;
    }
    setSelectedTeamId(event?.team_id || "");
    setTodayKey(getScheduleCivilDateKey(Date.now(), scheduleTimeZone));
    setOutcomeError(null);
    if (!preserveTransientDrafts) {
      setOutcomeChoice(null);
      setOutcomeNotes("");
      setCommentText("");
    }
    setLeadSearch("");
    setPropertySearch("");
    setShowLeadSelector(false);
    setShowAssigneePicker(false);
    setPropertyPickerOpen(false);
  }, [
    defaultDate,
    defaultTitle,
    defaultTime,
    defaultType,
    defaultUserId,
    event,
    leadId,
    leadName,
    leadPhone,
    scheduleTimeZone,
  ]);

  useEffect(() => {
    if (!open) {
      initializedDraftIdentityRef.current = null;
      queueMicrotask(() => {
        setInitializedDraftIdentity(null);
        setOutcomeChoice(null);
        setCommentText("");
      });
      return;
    }
    if (
      !hasAgendaModule ||
      !scheduleTimeZoneReady ||
      initializedDraftIdentityRef.current === draftIdentity
    ) {
      return;
    }

    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled || initializedDraftIdentityRef.current === draftIdentity) {
        return;
      }
      const preserveTransientDrafts = initializedDraftIdentityRef.current === null;
      initializedDraftIdentityRef.current = draftIdentity;
      resetDraft(preserveTransientDrafts);
      setInitializedDraftIdentity(draftIdentity);
    });
    return () => {
      cancelled = true;
    };
  }, [draftIdentity, hasAgendaModule, open, resetDraft, scheduleTimeZoneReady]);

  const draftReady =
    scheduleTimeZoneReady && initializedDraftIdentity === draftIdentity;
  const draftLocked = locked || !draftReady || isLoading;

  useEffect(() => {
    if (
      !open ||
      !event ||
      Array.isArray(event.assignee_user_ids) ||
      assigneeDraftReady ||
      assigneesLoading ||
      assigneesFetching ||
      assigneesError ||
      assigneeFallbackHydratedForEvent.current === event.id
    ) {
      return;
    }

    queueMicrotask(() => {
      setDraftAssigneeIds(
        assignees
          .map((assignee) => assignee.id)
          .filter((userId) => userId !== event.user_id),
      );
      setAssigneeDraftReady(true);
      assigneeFallbackHydratedForEvent.current = event.id;
    });
  }, [
    assignees,
    assigneeDraftReady,
    assigneesError,
    assigneesFetching,
    assigneesLoading,
    event,
    open,
  ]);

  const endTimePreview = useMemo(() => {
    const interval = buildScheduleEventInterval({
      date,
      time,
      isAllDay: false,
      durationMinutes: duration,
      timeZone: scheduleTimeZone,
      preferredStartTime,
    });
    return interval
      ? formatScheduleZonedTime(interval.endTime, scheduleTimeZone)
      : "";
  }, [date, duration, preferredStartTime, scheduleTimeZone, time]);

  const handleDateChange = (value: Date | undefined) => {
    setPreferredStartTime(null);
    setDate(value);
  };

  const handleTimeChange = (value: string) => {
    setPreferredStartTime(null);
    setTime(value);
  };

  const handleAllDayChange = (value: boolean) => {
    setPreferredStartTime(null);
    setIsAllDay(value);
  };

  const eventUserId = event?.user?.id;
  const eventUserName = event?.user?.name;
  const eventUserAvatarURL = event?.user?.avatar_url || null;

  const allAssignees = useMemo(
    () =>
      buildDisplayAssignees({
        users: allUsers,
        loadedAssignees: assignees,
        draftAssigneeIds,
        primaryUserId,
        eventUser:
          eventUserId && eventUserName
            ? {
                id: eventUserId,
                name: eventUserName,
                avatar_url: eventUserAvatarURL,
              }
            : null,
        isMasked,
      }),
    [
      eventUserAvatarURL,
      eventUserId,
      eventUserName,
      isMasked,
      allUsers,
      primaryUserId,
      assignees,
      draftAssigneeIds,
    ],
  );

  const availableUsers = getAvailableAssignees(
    allUsers,
    primaryUserId,
    draftAssigneeIds,
  );

  const handleTeamSelect = (teamId: string) => {
    setSelectedTeamId(teamId);
    const team = assignableTeams.find((item) => item.id === teamId);
    if (!team) return;

    const memberIds = (team.members || [])
      .map((member) => member.user?.id || member.user_id)
      .filter((id): id is string => Boolean(id));

    const selection = applyTeamSelection({
      memberIds,
      primaryUserId,
      draftAssigneeIds,
    });
    if (selection.primaryUserId !== primaryUserId) {
      setPrimaryUserId(selection.primaryUserId);
    }
    if (selection.draftAssigneeIds.length !== draftAssigneeIds.length) {
      const pendingIds = selection.draftAssigneeIds.filter(
        (userId) => !draftAssigneeIds.includes(userId),
      );
      setDraftAssigneeIds((current) =>
        Array.from(new Set([...current, ...pendingIds])),
      );
    }
  };

  const handleSubmit = async () => {
    if (!canManageSchedule || isMasked || !draftReady || isLoading) return;
    if (appointmentTransitionWithTimingChange) return;
    if (isExisting && !assigneeDraftReady) return;
    if (!effectiveTitle || !date || !primaryUserId) return;
    const interval = buildScheduleEventInterval({
      date,
      time,
      isAllDay,
      durationMinutes: duration,
      timeZone: scheduleTimeZone,
      preferredStartTime,
      allDaySpan,
    });
    if (!interval) return;

    const assigneeIds = draftAssigneeIds.filter(
      (userId) => userId !== primaryUserId,
    );
    const reminderMinutesPayload =
      event &&
      typeof reminderMinutes === "number" &&
      reminderMinutes > 120 &&
      reminderMinutes === event.reminder_minutes
        ? undefined
        : reminderMinutes;

    const sharedPayload = {
      title: effectiveTitle,
      description: description.trim() || undefined,
      event_type: selectedType,
      user_id: primaryUserId,
      lead_id: selectedLeadId || undefined,
      property_id: selectedPropertyId,
      team_id: selectedTeamId || null,
      location: location.trim() || undefined,
      visibility,
      assignee_ids: assigneeIds,
    };

    try {
      if (event) {
        const originalAssigneeIds = (event.assignee_user_ids || assignees.map((assignee) => assignee.id))
          .filter((userId) => userId !== event.user_id);
        const assigneesChanged = originalAssigneeIds.length !== assigneeIds.length ||
          originalAssigneeIds.some((userId) => !assigneeIds.includes(userId));
        await updateEvent.mutateAsync({
          id: event.id,
          expected_updated_at: event.updated_at || undefined,
          ...sharedPayload,
          user_id: primaryUserId !== event.user_id ? primaryUserId : undefined,
          lead_id: selectedLeadId !== event.lead_id ? selectedLeadId : undefined,
          property_id: selectedPropertyId !== event.property_id ? selectedPropertyId : undefined,
          team_id: (selectedTeamId || null) !== (event.team_id || null) ? selectedTeamId || null : undefined,
          assignee_ids: assigneesChanged ? assigneeIds : undefined,
          ...buildScheduleEventTimingPatch({
            preserveAppointmentTiming: preservesAppointmentTiming,
            startTime: timingUnchanged ? event.start_time : interval.startTime,
            endTime: timingUnchanged && event.end_time ? event.end_time : interval.endTime,
            isAllDay,
            reminderMinutes: reminderMinutesPayload,
          }),
          description: description.trim() || null,
          location: location.trim() || null,
        });
      } else {
        const createPayload = {
          ...sharedPayload,
          start_time: interval.startTime,
          end_time: interval.endTime,
          is_all_day: isAllDay,
          reminder_minutes: reminderMinutesPayload,
          recurrence_rule: recurrenceRule,
        };
        const signature = JSON.stringify(createPayload);
        if (createRequestRef.current?.signature !== signature) {
          createRequestRef.current = { signature, id: crypto.randomUUID() };
        }
        await createEvent.mutateAsync({ ...createPayload, client_request_id: createRequestRef.current.id });
      }
      onOpenChange(false);
    } catch {
      // The owning mutation reports the error; keep the form open with its draft intact.
    }
  };

  const handleMarkDone = async () => {
    if (!canManageSchedule || !event || isMasked || isLoading) return;
    if (requiresAttendanceOutcome) return;

    try {
      await completeEvent.mutateAsync({
        id: event.id,
        status: "completed",
        expected_updated_at: event.updated_at || undefined,
        outcome: getSimpleScheduleCompletionOutcome(event.event_type),
      });
      onOpenChange(false);
    } catch {
      // The owning mutation reports the error; keep the activity open.
    }
  };

  const handleOutcomeConfirm = async () => {
    if (!canManageSchedule || !event || isMasked || isLoading || !outcomeChoice) return;
    setOutcomeError(null);
    if (!requiresAttendanceOutcome) {
      await handleMarkDone();
      return;
    }
    const outcome = outcomeChoice as ScheduleOutcome;
    const notes = outcomeNotes.trim();
    try {
      if (outcome === "rescheduled") {
        if (!scheduleTimeZoneReady || !date) return;
        const dateKey = getLocalScheduleCivilDateKey(date);
        const nowMs = Date.now();
        const isToday = dateKey === getScheduleCivilDateKey(nowMs, scheduleTimeZone);
        const interval = isAllDay
          ? buildScheduleEventInterval({
              date,
              time,
              isAllDay: true,
              durationMinutes: duration,
              timeZone: scheduleTimeZone,
              allDaySpan,
            })
          : (() => {
              const start = isToday
                ? scheduleFutureCivilDateTimeToDate(dateKey, time, scheduleTimeZone, nowMs)
                : scheduleCivilDateTimeToDate(dateKey, time, scheduleTimeZone);
              return start
                ? {
                    startTime: start.toISOString(),
                    endTime: new Date(start.getTime() + duration * 60_000).toISOString(),
                  }
                : null;
            })();
        if (!interval || Date.parse(interval.startTime) <= nowMs) {
          setOutcomeError("Escolha um dia e horário que ainda não passaram.");
          return;
        }
        await rescheduleEvent.mutateAsync({
          id: event.id,
          expected_updated_at: event.updated_at || undefined,
          start_time: interval.startTime,
          end_time: interval.endTime,
          is_all_day: isAllDay,
          reminder_minutes:
            reminderMinutes == null || (reminderMinutes >= 0 && reminderMinutes <= 120)
              ? reminderMinutes
              : undefined,
          outcome_notes: notes || null,
        });
        onOpenChange(false);
        return;
      }
      const status = scheduleStatusForOutcome(outcome);
      await completeEvent.mutateAsync({
        id: event.id,
        expected_updated_at: event.updated_at || undefined,
        status,
        outcome,
        outcomeNotes: notes || null,
        performedBy: status === "completed" ? event.user_id || primaryUserId || null : null,
      });
      onOpenChange(false);
    } catch {
      // The owning mutation reports the error; keep the form open with its draft intact.
    }
  };

  const handleReopen = async () => {
    if (!canManageSchedule || !event || isMasked || isLoading) return;
    try {
      await completeEvent.mutateAsync({ id: event.id, status: "scheduled", expected_updated_at: event.updated_at || undefined });
      onOpenChange(false);
    } catch {
      // The owning mutation reports the error; keep the activity open.
    }
  };

  const handleDelete = async () => {
    if (!canManageSchedule || !event || isMasked || preservesAttendanceHistory || isLoading)
      return;
    try {
      await deleteEvent.mutateAsync({ id: event.id });
      onOpenChange(false);
    } catch {
      // The owning mutation reports the error; keep the activity open.
    }
  };

  const handleSendComment = () => {
    if (!canManageSchedule || isMasked || !commentText.trim() || isAdding || isLoading)
      return;
    const submittedComment = commentText.trim();
    addComment(submittedComment, {
      onSuccess: () => {
        setCommentText((current) =>
          current.trim() === submittedComment ? "" : current,
        );
      },
    });
  };

  const handleSheetOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && isLoading) return;
    onOpenChange(nextOpen);
  };
  // ---- Derived view data for the approved agenda form -------------------

  const propertyInfo = useMemo(() => {
    const record = (previewProperty ?? {}) as Record<string, unknown>;
    const text = (key: string) => {
      const value = record[key];
      return typeof value === "string" && value.trim() ? value.trim() : null;
    };
    const price = typeof record.preco === "number" ? record.preco : null;
    const code = text("code");
    const name = text("title");
    const place = [text("bairro"), text("cidade")].filter(Boolean).join(", ");
    return {
      title: [code, name].filter(Boolean).join(" · ") || selectedPropertyLabel,
      shortName: code || name,
      detail:
        [place, price ? formatPropertyPrice(price, text("tipo_de_negocio")) : null]
          .filter(Boolean)
          .join(" · ") || null,
      image: text("imagem_principal"),
      address: [text("endereco"), text("bairro")].filter(Boolean).join(" · ") || null,
    };
  }, [previewProperty, selectedPropertyLabel]);
  const propertyAddress = selectedPropertyId ? propertyInfo.address : null;

  // A visit starts at the property's address once it is known.
  const autoFilledPropertyRef = useRef<string | null>(null);
  useEffect(() => {
    if (
      !open ||
      locked ||
      selectedType !== "visit" ||
      !selectedPropertyId ||
      !propertyAddress ||
      location.trim() ||
      autoFilledPropertyRef.current === selectedPropertyId
    ) {
      return;
    }
    autoFilledPropertyRef.current = selectedPropertyId;
    queueMicrotask(() =>
      setLocation((current) => (current.trim() ? current : propertyAddress)),
    );
  }, [locked, location, open, propertyAddress, selectedPropertyId, selectedType]);

  const placeKind = inferSchedulePlaceKind(location, propertyAddress);
  const handlePlaceKindChange = (kind: SchedulePlaceKind) => {
    const filled = new Set(["Escritório", "Online", propertyAddress || ""]);
    if (kind === "property" && propertyAddress) setLocation(propertyAddress);
    else if (kind === "office") setLocation("Escritório");
    else if (kind === "online") setLocation("Online");
    else if (filled.has(location.trim())) setLocation("");
  };

  const autoTitle = buildAutoScheduleTitle({
    eventType: selectedType,
    leadName: selectedLeadId ? selectedLeadName : null,
    propertyName: selectedPropertyId ? propertyInfo.shortName : null,
  });
  const effectiveTitle = title.trim() || autoTitle;

  const hasValidTime = Boolean(
    buildScheduleEventInterval({
      date,
      time,
      isAllDay,
      durationMinutes: duration,
      timeZone: scheduleTimeZone,
      preferredStartTime,
      allDaySpan,
    }),
  );
  const timingUnchanged = Boolean(event && date &&
    getLocalScheduleCivilDateKey(date) === getScheduleCivilDateKey(event.start_time, scheduleTimeZone) &&
    time === formatScheduleZonedTime(event.start_time, scheduleTimeZone) &&
    isAllDay === Boolean(event.is_all_day) &&
    duration === getStoredDurationMinutes({
      start: new Date(event.start_time),
      end: event.end_time ? new Date(event.end_time) : null,
      eventType: event.event_type,
    }),
  );
  const appointmentTransitionWithTimingChange =
    isExisting && !requiresAttendanceOutcome && isAttendanceScheduleType(selectedType) && !timingUnchanged;
  const canSubmit =
    !draftLocked &&
    effectiveTitle &&
    date &&
    primaryUserId &&
    hasValidTime &&
    !appointmentTransitionWithTimingChange &&
    (!isExisting || assigneeDraftReady);

  const rescheduling = outcomeChoice === "rescheduled";
  const timingLocked = preservesAppointmentTiming && !rescheduling;

  const restoreEventTiming = () => {
    if (!event) return;
    const dateKey = getScheduleCivilDateKey(event.start_time || Date.now(), scheduleTimeZone);
    const restored = dateKey ? scheduleCivilDateKeyToLocalDate(dateKey) : null;
    if (restored) setDate(restored);
    setPreferredStartTime(event.start_time || null);
    setTime(event.start_time ? formatScheduleZonedTime(event.start_time, scheduleTimeZone) : time);
    setIsAllDay(Boolean(event.is_all_day));
    setDuration(
      getStoredDurationMinutes({
        start: new Date(event.start_time),
        end: event.end_time ? new Date(event.end_time) : null,
        eventType: event.event_type,
      }),
    );
  };

  const handleOutcomeChoice = (value: string | null) => {
    if (rescheduling && value !== "rescheduled") restoreEventTiming();
    setOutcomeError(null);
    setOutcomeChoice(value);
  };

  const dateKey = date ? getLocalScheduleCivilDateKey(date) : null;
  const quickDays = useMemo(() => {
    const today = todayKey ? scheduleCivilDateKeyToLocalDate(todayKey) : null;
    return today ? getQuickDayOptions(today) : [];
  }, [todayKey]);
  const daySummary = date ? formatScheduleDayShort(date) : "";
  const summary = date ? (isAllDay ? `${daySummary} (dia inteiro)` : `${daySummary} às ${time}`) : "";
  const allDayLabel =
    allDaySpan && allDaySpan.dayCount > 1 ? `Dia inteiro · ${allDaySpan.dayCount} dias` : "Dia inteiro";
  const timingSummary = date
    ? `${format(date, "EEEE, dd 'de' MMMM", { locale: ptBR })} · ${
        isAllDay ? allDayLabel : `${time} – ${endTimePreview || "-"}`
      }`
    : "-";

  // Busy times of whoever goes, on the chosen day.
  const busyRange = useMemo(() => {
    if (!dateKey) return null;
    const nextKey = getNextScheduleCivilDate(dateKey);
    const start = scheduleCivilDateTimeToDate(dateKey, "00:00", scheduleTimeZone);
    const end = nextKey ? scheduleCivilDateTimeToDate(nextKey, "00:00", scheduleTimeZone) : null;
    return start && end ? { start, end } : null;
  }, [dateKey, scheduleTimeZone]);
  const busyQuery = useScheduleEvents({
    userId: primaryUserId || undefined,
    startDate: busyRange?.start,
    endDate: busyRange?.end,
    enabled:
      open &&
      hasAgendaModule &&
      draftReady &&
      !draftLocked &&
      !timingLocked &&
      !isAllDay &&
      Boolean(primaryUserId) &&
      Boolean(busyRange),
  });
  const busyEvents = useMemo(
    () =>
      (busyQuery.data ?? []).filter(
        (item) =>
          item.id !== event?.id &&
          !item.is_all_day &&
          !["cancelled", "canceled", "no_show"].includes(item.status || "") &&
          item.outcome !== "rescheduled",
      ),
    [busyQuery.data, event?.id],
  );
  const busyTimes = useMemo(() => {
    const set = new Set<string>();
    if (!dateKey) return set;
    for (const chip of scheduleTimeChips) {
      const start = scheduleCivilDateTimeToDate(dateKey, chip, scheduleTimeZone);
      if (!start) continue;
      const end = start.getTime() + duration * 60_000;
      if (
        busyEvents.some(
          (item) => Date.parse(item.start_time) < end && Date.parse(item.end_time) > start.getTime(),
        )
      ) {
        set.add(chip);
      }
    }
    return set;
  }, [busyEvents, dateKey, duration, scheduleTimeZone]);
  const people = allAssignees;
  const responsibleName =
    people.find((person) => person.primary)?.name || users.find((user) => user.id === primaryUserId)?.name || "";
  const responsibleFirstName = responsibleName.split(/\s+/)[0] || "quem vai";
  const conflictText = useMemo(() => {
    if (isAllDay || !date) return null;
    const interval = buildScheduleEventInterval({
      date,
      time,
      isAllDay: false,
      durationMinutes: duration,
      timeZone: scheduleTimeZone,
      preferredStartTime,
    });
    if (!interval) return null;
    const start = Date.parse(interval.startTime);
    const end = Date.parse(interval.endTime);
    const clash = busyEvents.find(
      (item) => Date.parse(item.start_time) < end && Date.parse(item.end_time) > start,
    );
    if (!clash) return null;
    const what = clash.is_masked || !clash.title ? "um compromisso" : `“${clash.title}”`;
    return `${responsibleFirstName} tem ${what} das ${formatScheduleZonedTime(clash.start_time, scheduleTimeZone)} às ${formatScheduleZonedTime(clash.end_time, scheduleTimeZone)}.`;
  }, [busyEvents, date, duration, isAllDay, preferredStartTime, responsibleFirstName, scheduleTimeZone, time]);

  const googleStatusQuery = useGoogleCalendarStatus({
    enabled: open && hasAgendaModule && !draftLocked,
  });
  const googleConnection = googleStatusQuery.data?.connection;
  const googleConnected = Boolean(
    googleConnection?.sync_enabled && googleConnection.sync_status !== "disconnected",
  );

  const reminderValue = getReminderSelectValue(reminderMinutes);
  const hasLegacyReminder = !reminderOptions.some((option) => option.value === reminderValue);

  const leadFirstName = (selectedLeadName || "").trim().split(/\s+/)[0] || "o cliente";
  const kindWord =
    { visit: "visita", meeting: "reunião", call: "ligação", task: "tarefa", message: "mensagem", email: "conversa" }[
      selectedType
    ] || "atividade";
  const showWhatsApp =
    !draftLocked && Boolean(selectedLeadId) && (selectedType === "visit" || selectedType === "meeting");

  // "Como foi?" — inline result for open activities.
  const outcomeOptions: InlineOutcomeOption[] = useMemo(() => {
    if (!isExisting || isMasked || isCompleted || !canManageSchedule) return [];
    if (!requiresAttendanceOutcome) return [{ value: "simple", label: "Concluída" }];
    return [
      {
        value: outcomeEventType === "visit" ? "visit_completed" : "meeting_completed",
        label: outcomeEventType === "visit" ? "Visita realizada" : "Reunião realizada",
      },
      { value: "no_show", label: "Não compareceu" },
      { value: "cancelled", label: "Cancelada" },
      { value: "rescheduled", label: "Remarcar" },
    ];
  }, [canManageSchedule, isCompleted, isExisting, isMasked, outcomeEventType, requiresAttendanceOutcome]);

  const creatorName = event?.created_by
    ? outcomeUsers.find((user) => user.id === event.created_by)?.name || null
    : null;
  const createdOn = event?.created_at
    ? formatScheduleTimestamp(event.created_at, scheduleTimeZone).split(" ")[0]
    : null;
  const statusLabel = !event
    ? ""
    : event.outcome === "rescheduled"
      ? "Remarcada"
      : event.status === "completed"
        ? requiresAttendanceOutcome ? "Realizada" : "Concluída"
        : event.status === "no_show"
          ? "Não compareceu"
          : event.status === "cancelled" || event.status === "canceled"
            ? "Cancelada"
            : "Agendada";
  const statusTone: "open" | "done" | "warning" | "cancelled" =
    !event || !isCompleted
      ? "open"
      : event.status === "completed"
        ? "done"
        : event.status === "no_show" || event.outcome === "rescheduled"
          ? "warning"
          : "cancelled";
  const statusLine = [
    statusLabel,
    creatorName || createdOn
      ? `criada${creatorName ? ` por ${creatorName}` : ""}${createdOn ? ` em ${createdOn}` : ""}`
      : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const googleFeedback = getGoogleSyncFeedback({
    target: event?.google_sync_target,
    status: event?.google_sync_status,
    isMasked,
  });
  const performerName = event ? getSchedulePerformerName(event) : null;
  const resultLine =
    event && !isMasked && event.outcome
      ? `Resultado: ${getScheduleOutcomeLabel(event.outcome)}${
          event.status === "completed" && performerName
            ? ` · ${requiresAttendanceOutcome ? "realizado" : "concluído"} por ${performerName}`
            : ""
        }${event.completed_at ? ` · ${formatScheduleTimestamp(event.completed_at, scheduleTimeZone)}` : ""}`
      : null;
  const outcomeCta = rescheduling
    ? `Remarcar para ${summary}`
    : requiresAttendanceOutcome
      ? "Registrar resultado"
      : "Marcar como concluída";

  const dialogTitle = !isExisting ? "Nova atividade" : locked ? "Detalhes da atividade" : "Editar atividade";
  const dialogSubtitle = isMasked
    ? "Informações privadas"
    : selectedLeadId
      ? [selectedLeadName || "Lead vinculado", selectedLeadPhone].filter(Boolean).join(" · ")
      : "Sem lead vinculado";
  const cta = isExisting ? "Salvar alterações" : summary ? `Agendar · ${summary}` : "Agendar";

  if (!hasAgendaModule) return null;

  return (
    <>
      <Sheet open={open} onOpenChange={handleSheetOpenChange}>
        <SheetContent
          data-tour="agenda-event-sheet"
          side="right"
          overlayClassName="bg-black/[.28]"
          onOpenAutoFocus={(focusEvent) => focusEvent.preventDefault()}
          className="agenda-event-form outline-none !h-[100dvh] !w-full !max-w-none flex !max-h-[100dvh] flex-col overflow-hidden rounded-none border-0 bg-white p-0 text-[13px] font-light leading-[normal] text-[#151515] antialiased !shadow-none dark:bg-[var(--app-surface-solid)] dark:text-[var(--app-text-primary)] [&>button.absolute.right-4.top-4]:hidden sm:inset-y-auto sm:right-auto sm:left-1/2 sm:top-1/2 sm:!h-auto sm:!max-h-[min(920px,92dvh)] sm:!w-[min(560px,calc(100vw-40px))] sm:!-translate-x-1/2 sm:!-translate-y-1/2 sm:!max-w-[560px] sm:rounded-[12px] sm:!shadow-[0_24px_64px_rgba(0,0,0,.22)]"
          onEscapeKeyDown={(keyboardEvent) => {
            if (isLoading) keyboardEvent.preventDefault();
          }}
          onInteractOutside={(interaction) => {
            const target = interaction.target as HTMLElement | null;
            if (target?.closest('[data-radix-popper-content-wrapper], [role="listbox"], [role="dialog"]')) {
              interaction.preventDefault();
            }
          }}
        >
          <SheetHeader className="sr-only">
            <SheetTitle>{dialogTitle}</SheetTitle>
            <SheetDescription>
              {isExisting
                ? "Consulte ou edite os dados, responsáveis e vínculos desta atividade."
                : "Preencha os dados para adicionar uma atividade à agenda."}
            </SheetDescription>
          </SheetHeader>

          <EventFormHeader
            eventType={selectedType}
            isMasked={isMasked}
            title={dialogTitle}
            subtitle={dialogSubtitle}
            canDelete={canManageSchedule && isExisting && !isMasked && !preservesAttendanceHistory}
            isLoading={isLoading}
            onDelete={() => void handleDelete()}
            onClose={() => handleSheetOpenChange(false)}
          />

          <div className="flex min-h-0 flex-1 flex-col gap-[18px] overflow-y-auto px-5 pb-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {!draftReady && (
              <div role="status" className="rounded-[8px] bg-[#f4f5f6] px-3 py-2.5 dark:bg-white/[.04]">
                {scheduleCapabilitiesQuery.isError || scheduleCapabilitiesQuery.isSuccess ? (
                  <>
                    <p className="m-0">Não foi possível carregar as configurações da agenda.</p>
                    <button
                      type="button"
                      className={cn(BTN, "mt-1.5 h-8 bg-white text-[12px] dark:bg-white/[.08]")}
                      onClick={() => void scheduleCapabilitiesQuery.refetch()}
                    >
                      Tentar novamente
                    </button>
                  </>
                ) : (
                  <p className={SS}>Carregando as configurações da agenda...</p>
                )}
              </div>
            )}

            {isExisting && !isMasked && (
              <EventStatusBlock
                statusLine={statusLine}
                statusTone={statusTone}
                googleLine={
                  googleFeedback && googleFeedback.tone !== "warning"
                    ? googleFeedback.tone === "success"
                      ? `${event?.google_sync_target === "tasks" ? "Google Tasks" : "Google Agenda"} ✓`
                      : googleFeedback.title
                    : null
                }
                googleWarning={googleFeedback?.tone === "warning" ? googleFeedback : null}
                googleDescription={
                  googleFeedback && googleFeedback.tone !== "warning"
                    ? googleFeedback.description
                    : null
                }
                resultLine={resultLine}
                resultNotes={event?.outcome_notes || null}
                outcomes={outcomeOptions}
                selectedOutcome={outcomeChoice}
                outcomeNotes={outcomeNotes}
                showOutcomeNotes={requiresAttendanceOutcome}
                outcomeCta={outcomeCta}
                outcomeCtaDisabled={!draftReady || (rescheduling && (!date || !scheduleTimeZoneReady))}
                outcomeHelp={outcomeError}
                rescheduling={rescheduling}
                canReopen={canManageSchedule && isCompleted && canReopen}
                isLoading={isLoading}
                onOutcomeChange={handleOutcomeChoice}
                onOutcomeNotesChange={setOutcomeNotes}
                onConfirmOutcome={() => void handleOutcomeConfirm()}
                onReopen={() => void handleReopen()}
              />
            )}

            {!isMasked && (
              <EventTypeSection
                value={selectedType}
                disabled={draftLocked}
                typeLocked={hasAttendanceHistoryLink}
                attendanceTypesOnly={preservesAppointmentTiming}
                onChange={(nextType) => {
                  if (preservesAppointmentTiming && !isAttendanceScheduleType(nextType)) return;
                  setSelectedType(nextType);
                  if (!isExisting && !durationTouched.current) {
                    setDuration(getDefaultDurationMinutes(nextType));
                  }
                }}
              />
            )}

            {!isMasked && (
              <EventTitleField
                value={title}
                placeholder={autoTitle}
                disabled={draftLocked}
                onChange={setTitle}
              />
            )}

            <EventLeadSection
              locked={draftLocked}
              isMasked={isMasked}
              isExisting={isExisting}
              leadId={selectedLeadId}
              leadName={selectedLeadName}
              leadPhone={selectedLeadPhone}
              noLeadHelp={
                selectedType === "meeting"
                  ? "Reunião pode ser interna da equipe, sem lead."
                  : "Sem lead, a atividade fica só na agenda."
              }
              pickerOpen={showLeadSelector}
              search={leadSearch}
              leads={searchedLeads}
              leadsLoading={leadsLoading || leadsFetching}
              leadsError={leadsError}
              onRetry={() => void refetchLeads()}
              onPickerOpenChange={setShowLeadSelector}
              onSearchChange={setLeadSearch}
              onSelect={(selectedLead) => {
                setSelectedLeadId(selectedLead.id);
                setSelectedLeadName(selectedLead.name);
                setSelectedLeadPhone(selectedLead.phone || null);
                setShowLeadSelector(false);
                setLeadSearch("");
              }}
              onRemove={() => {
                setSelectedLeadId(null);
                setSelectedLeadName(null);
                setSelectedLeadPhone(null);
              }}
            />

            {canViewProperties && (
              <EventPropertySection
                locked={draftLocked}
                isMasked={isMasked}
                optional={selectedType !== "visit"}
                visitWithoutProperty={selectedType === "visit" && !selectedPropertyId}
                propertyId={selectedPropertyId}
                propertyTitle={propertyInfo.title}
                propertyDetail={propertyInfo.detail}
                propertyImage={propertyInfo.image}
                properties={allProperties}
                propertiesLoading={propertiesLoading}
                onPreview={() => setPropertyPreviewOpen(true)}
                onRemove={() => {
                  setSelectedPropertyId(null);
                  setSelectedPropertyLabel(null);
                }}
                onPickerOpenChange={(nextOpen) => {
                  setPropertyPickerOpen(nextOpen);
                  if (!nextOpen) setPropertySearch("");
                }}
                onSearchChange={setPropertySearch}
                onSelect={(property) => {
                  setSelectedPropertyId(property.id);
                  setSelectedPropertyLabel(
                    `${property.code ? `${property.code} · ` : ""}${property.title || "Imóvel"}`,
                  );
                }}
              />
            )}

            {propertyPreviewOpen && !previewProperty && (
              <div role="status" className="rounded-[8px] bg-[#f4f5f6] px-3 py-2.5 dark:bg-white/[.04]">
                {persistedPropertyQuery.isError ? (
                  <>
                    Não foi possível carregar o imóvel vinculado.{" "}
                    <button type="button" className={cn(BTN, "h-7 text-[12px]")} onClick={() => void persistedPropertyQuery.refetch()}>
                      Tentar novamente
                    </button>
                  </>
                ) : persistedPropertyQuery.isLoading ? "Carregando o imóvel vinculado..." : "Imóvel indisponível para consulta."}
              </div>
            )}

            <EventDaySection
              locked={draftLocked}
              timingLocked={timingLocked}
              timingSummary={timingSummary}
              date={date}
              dateKey={dateKey}
              quickDays={quickDays}
              isAllDay={isAllDay}
              allDayLabel={allDayLabel}
              customDateLabel={date ? daySummary : null}
              onDateChange={handleDateChange}
              onAllDayChange={handleAllDayChange}
            />

            {!draftLocked && !timingLocked && !isAllDay && (
              <EventTimeSection
                time={time}
                duration={duration}
                busyTimes={busyTimes}
                conflict={conflictText}
                onTimeChange={handleTimeChange}
                onDurationChange={(minutes) => {
                  setDuration(minutes);
                  durationTouched.current = true;
                }}
              />
            )}

            {appointmentTransitionWithTimingChange && (
              <Warn title="Mude o tipo sem mudar o horário" role="alert">
                Para transformar esta atividade em visita ou reunião, salve primeiro a mudança de tipo mantendo o horário original. Depois use “Remarcar” em “Como foi?”. O rascunho permanece aqui.
              </Warn>
            )}

            <EventPlaceSection
              locked={draftLocked}
              isMasked={isMasked}
              location={location}
              placeKind={placeKind}
              hasPropertyAddress={Boolean(propertyAddress)}
              onPlaceKindChange={handlePlaceKindChange}
              onLocationChange={setLocation}
            />

            <EventPeopleSection
              isMasked={isMasked}
              locked={draftLocked}
              assigneeDraftReady={assigneeDraftReady}
              assigneesError={assigneesError}
              assigneesFetching={assigneesFetching}
              people={people}
              availableUsers={availableUsers}
              users={users}
              teams={assignableTeams}
              selectedTeamId={selectedTeamId}
              primaryUserId={primaryUserId}
              pickerOpen={showAssigneePicker}
              onRetry={() => void refetchAssignees()}
              onRemove={(userId) =>
                setDraftAssigneeIds((current) => current.filter((id) => id !== userId))
              }
              onPickerOpenChange={setShowAssigneePicker}
              onAdd={(userId) => {
                if (!primaryUserId) setPrimaryUserId(userId);
                else if (!draftAssigneeIds.includes(userId)) {
                  setDraftAssigneeIds((current) => [...current, userId]);
                }
                setShowAssigneePicker(false);
              }}
              onTeamSelect={(teamId) => {
                if (teamId) handleTeamSelect(teamId);
                else setSelectedTeamId("");
              }}
              onPrimaryUserChange={setPrimaryUserId}
            />

            {!isMasked && (
              <EventNoticesSection
                locked={draftLocked}
                reminderValue={reminderValue}
                reminderMinutes={reminderMinutes}
                hasLegacyReminder={hasLegacyReminder}
                responsibleFirstName={responsibleFirstName}
                showWhatsApp={showWhatsApp}
                leadFirstName={leadFirstName}
                confirmationPreview={
                  <>
                    Oi, {leadFirstName}! Sua {kindWord} ficou marcada para{" "}
                    <b className="font-normal">{summary}</b>. Qualquer coisa é só me chamar por aqui.
                  </>
                }
                googleConnected={googleConnected}
                googleChecking={googleStatusQuery.isLoading}
                onReminderChange={(value) => setReminderMinutes(parseReminderSelectValue(value))}
              />
            )}

            {!isMasked && (
              <EventRepeatVisibilitySection
                locked={draftLocked}
                isExisting={isExisting}
                recurrenceRule={recurrenceRule}
                visibility={visibility}
                onRecurrenceChange={(value) => {
                  if (isRecurrenceRule(value)) setRecurrenceRule(value as RecurrenceRule);
                }}
                onVisibilityChange={(value: ScheduleEventVisibility) => setVisibility(value)}
              />
            )}

            <EventNotesField
              locked={draftLocked}
              isMasked={isMasked}
              value={description}
              onChange={setDescription}
            />

            {isExisting && !isMasked && (
              <EventCommentsSection
                comments={comments}
                loading={commentsLoading}
                error={commentsError}
                onRetry={() => void refetchComments()}
                timeZone={scheduleTimeZone}
                text={commentText}
                canComment={canManageSchedule}
                isAdding={isAdding || isLoading}
                onTextChange={setCommentText}
                onSend={handleSendComment}
              />
            )}
          </div>

          <EventFormFooter
            locked={locked}
            isLoading={isLoading}
            canSubmit={Boolean(canSubmit)}
            cta={cta}
            onCancel={() => handleSheetOpenChange(false)}
            onSubmit={() => void handleSubmit()}
          />
        </SheetContent>
      </Sheet>
      <PropertyPreviewDialog
        property={previewProperty}
        open={propertyPreviewOpen}
        onOpenChange={setPropertyPreviewOpen}
        formatPrice={formatPropertyPrice}
      />
    </>
  );
}
