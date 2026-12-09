import type { LeadCustomFieldDefinition } from '@/lib/api/lead-custom-fields';

/** How a stored custom value is shown. Values are kept as typed; only dates are reshaped. */
export function formatLeadCustomFieldValue(definition: Pick<LeadCustomFieldDefinition, 'type'>, value: string | null | undefined): string | null {
  const text = value?.trim();
  if (!text) return null;
  if (definition.type === 'date') {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
    if (match) return `${match[3]}/${match[2]}/${match[1]}`;
  }
  return text;
}

export function leadCustomFieldInputMode(type: LeadCustomFieldDefinition['type']): 'text' | 'decimal' | 'tel' {
  if (type === 'number' || type === 'currency') return 'decimal';
  if (type === 'phone') return 'tel';
  return 'text';
}
