import { InternationalPhoneInput } from '@/components/shared/forms/InternationalPhoneInput';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import type { ReactNode } from 'react';
import type { LeadFormData, LeadFormErrors, UpdateLeadFormField } from '@/components/features/leads/lead-form/lead-form-data';

type LeadContactFieldsProps = {
  formData: Pick<LeadFormData, 'person_type' | 'name' | 'phone' | 'email'>;
  errors: Pick<LeadFormErrors, 'name' | 'phone' | 'email' | 'contact'>;
  fieldIdPrefix: string;
  isSubmitting: boolean;
  updateField: UpdateLeadFormField;
  /** Shown right under the phone, e.g. when that number already has a card. */
  phoneNotice?: ReactNode;
  sourceField?: ReactNode;
};

export function LeadContactFields({
  formData,
  errors,
  fieldIdPrefix,
  isSubmitting,
  updateField,
  phoneNotice,
  sourceField,
}: LeadContactFieldsProps) {
  const fieldIds = {
    name: `${fieldIdPrefix}-lead-name`,
    contact: `${fieldIdPrefix}-lead-contact`,
    phone: `${fieldIdPrefix}-lead-phone`,
    email: `${fieldIdPrefix}-lead-email`,
  };
  const describedBy = (...ids: Array<string | false | null | undefined>) => ids.filter(Boolean).join(' ') || undefined;
  return (
    <div className="space-y-2.5">
      <div className="grid gap-2.5 sm:grid-cols-2">
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor={fieldIds.name}>
            {formData.person_type === 'company' ? 'Nome do contato / responsável' : 'Nome'} <span className="text-primary">*</span>
          </Label>
          <Input
            id={fieldIds.name}
            value={formData.name}
            onChange={(e) => updateField('name', e.target.value)}
            placeholder={formData.person_type === 'company' ? 'Pessoa responsável pelo contato' : 'Nome do lead'}
            required
            aria-invalid={Boolean(errors.name)}
            aria-describedby={errors.name ? `${fieldIds.name}-error` : undefined}
          />
          {errors.name ? (
            <p id={`${fieldIds.name}-error`} className="text-xs font-medium text-destructive" role="alert">
              {errors.name}
            </p>
          ) : null}
        </div>
        <div className={cn('space-y-1.5', sourceField && 'sm:col-span-2')}>
          <Label htmlFor={fieldIds.phone}>Telefone</Label>
          <InternationalPhoneInput
            id={fieldIds.phone}
            disabled={isSubmitting}
            value={formData.phone}
            onChange={(value) => updateField('phone', value)}
            placeholder="(00) 00000-0000"
            aria-invalid={Boolean(errors.phone || errors.contact)}
            aria-describedby={describedBy(
              errors.phone && `${fieldIds.phone}-error`,
              errors.contact && `${fieldIds.contact}-error`,
            )}
          />
          {errors.phone ? (
            <p id={`${fieldIds.phone}-error`} className="text-xs font-medium text-destructive" role="alert">
              {errors.phone}
            </p>
          ) : null}
        </div>
        {sourceField}
        <div className="space-y-1.5">
          <Label htmlFor={fieldIds.email}>E-mail</Label>
          <Input
            id={fieldIds.email}
            type="email"
            value={formData.email}
            onChange={(e) => updateField('email', e.target.value)}
            placeholder="email@exemplo.com"
            pattern="^[^\s@]+@[^\s@]+\.[^\s@]{2,}$"
            aria-invalid={Boolean(errors.email || errors.contact)}
            aria-describedby={describedBy(
              errors.email && `${fieldIds.email}-error`,
              errors.contact && `${fieldIds.contact}-error`,
            )}
            title="Informe um email válido (ex: nome@dominio.com)"
          />
          {errors.email ? (
            <p id={`${fieldIds.email}-error`} className="text-xs font-medium text-destructive" role="alert">
              {errors.email}
            </p>
          ) : null}
        </div>
      </div>
      {phoneNotice}
      {errors.contact ? (
        <p id={`${fieldIds.contact}-error`} className="-mt-1 text-xs font-medium text-destructive" role="alert">
          {errors.contact}
        </p>
      ) : null}

    </div>
  );
}
