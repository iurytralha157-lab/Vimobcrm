/**
 * What makes a rule of the column act on a lead, in the words shown to people.
 * The column settings and the lead history read the same names.
 */
export const STAGE_MOVEMENT_TRIGGER_TITLES = {
  agent_contact: 'Corretor fez contato',
  lead_message: 'Lead respondeu',
  appointment_scheduled: 'Visita ou reunião agendada',
  appointment_completed: 'Visita ou reunião realizada',
  appointment_no_show: 'Cliente não compareceu',
  appointment_cancelled: 'Visita ou reunião cancelada',
  lead_silent: 'Lead sem responder',
  deal_won: 'Lead marcado como ganho',
  deal_lost: 'Lead marcado como perdido',
} as const;

/** Null for a trigger this version does not know (a newer API may record one). */
export function stageMovementTriggerTitle(kind: unknown): string | null {
  return typeof kind === 'string' && Object.hasOwn(STAGE_MOVEMENT_TRIGGER_TITLES, kind)
    ? STAGE_MOVEMENT_TRIGGER_TITLES[kind as keyof typeof STAGE_MOVEMENT_TRIGGER_TITLES]
    : null;
}

/**
 * The triggers a rule of the whole pipeline may have: the ones that mean the
 * same in any column. The contact triggers depend on where the lead is.
 */
export const STAGE_MOVEMENT_PIPELINE_TRIGGER_KINDS: readonly string[] = [
  'appointment_scheduled',
  'appointment_completed',
  'appointment_no_show',
  'appointment_cancelled',
  'lead_silent',
  'deal_won',
  'deal_lost',
];
