import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { LeadCustomFieldDefinition, LeadCustomFieldValues } from '@/lib/api/lead-custom-fields';
import { leadCustomFieldInputMode } from '@/components/features/leads/lead-form/lead-custom-field-format';

/** The organization's own lead fields (plate, chassis, quota…) inside the lead form. */
export function LeadCustomFieldsFields({ definitions, values, onChange, disabled, idPrefix }: {
  definitions: LeadCustomFieldDefinition[];
  values: LeadCustomFieldValues;
  onChange: (key: string, value: string) => void;
  disabled?: boolean;
  idPrefix: string;
}) {
  if (definitions.length === 0) return null;
  return (
    <div className="grid gap-2.5 sm:grid-cols-2">
      {definitions.map((definition) => {
        const id = `${idPrefix}-custom-${definition.key}`;
        return (
          <div key={definition.key} className="space-y-1.5">
            <Label htmlFor={id}>{definition.label}</Label>
            <Input id={id} type={definition.type === 'date' ? 'date' : 'text'} inputMode={leadCustomFieldInputMode(definition.type)}
              value={values[definition.key] ?? ''} maxLength={500} disabled={disabled} autoComplete="off"
              onChange={(event) => onChange(definition.key, event.target.value)} />
          </div>
        );
      })}
    </div>
  );
}
