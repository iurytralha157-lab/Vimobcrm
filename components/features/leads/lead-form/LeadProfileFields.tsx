import { useState } from 'react';
import { ChevronDown, Plus } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { LeadFormSegmented, LEAD_FORM_OPTIONS } from '@/components/features/leads/lead-form/LeadFormSection';
import { maskCNPJ, maskCPF, maskRG } from '@/lib/masks';
import type { LeadFormData, LeadFormErrors, UpdateLeadFormField } from '@/components/features/leads/lead-form/lead-form-data';

type LeadProfileFieldsProps = {
  formData: Pick<LeadFormData,
    | 'person_type' | 'gender' | 'social_name' | 'birth_date' | 'cpf' | 'rg' | 'profissao'
    | 'corporate_name' | 'trade_name' | 'cnpj' | 'state_registration' | 'cargo' | 'empresa'
  >;
  errors: Pick<LeadFormErrors, 'birth_date' | 'cpf' | 'cnpj'>;
  isSubmitting: boolean;
  updateField: UpdateLeadFormField;
};

const errorText = (message?: string) => message ? <p className="text-xs font-medium text-destructive">{message}</p> : null;

export function LeadProfileFields({
  formData,
  errors,
  isSubmitting,
  updateField,
}: LeadProfileFieldsProps) {
  // Rarely used fields start folded, unless the lead already has one of them filled.
  const [showMore, setShowMore] = useState(() => Boolean(formData.gender || formData.social_name || formData.rg || formData.cargo || formData.state_registration));
  const toggle = (
    <button type="button" onClick={() => setShowMore((value) => !value)}
      className="flex items-center gap-1 text-xs font-light text-primary hover:text-primary/80">
      {showMore ? <ChevronDown strokeWidth={1.5} className="h-3.5 w-3.5" /> : <Plus strokeWidth={1.5} className="h-3.5 w-3.5" />}
      {showMore ? 'Menos campos' : formData.person_type === 'individual' ? 'RG, nome social, gênero e cargo' : 'Inscrição estadual e cargo'}
    </button>
  );

  return (
    <div className="space-y-2.5">
      <LeadFormSegmented label="Tipo de pessoa" value={formData.person_type} disabled={isSubmitting}
        options={[{ value: 'individual', label: 'Pessoa física' }, { value: 'company', label: 'Pessoa jurídica' }]}
        onChange={(value) => updateField('person_type', value)} />

      {formData.person_type === 'individual' ? (
        <div className="grid gap-2.5 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label>CPF</Label>
            <Input value={formData.cpf} onChange={(e) => updateField('cpf', maskCPF(e.target.value))} placeholder="000.000.000-00" inputMode="numeric" aria-invalid={Boolean(errors.cpf)} />
            {errorText(errors.cpf)}
          </div>
          {/* iOS gives date fields a minimum width that pushes the form sideways; min-w-0 and no native look keep it inside the block. */}
          <div className="min-w-0 space-y-1.5">
            <Label>Nascimento</Label>
            <Input type="date" className="min-w-0 max-w-full max-md:appearance-none max-md:[-webkit-appearance:none]" value={formData.birth_date} max={new Date().toISOString().slice(0, 10)} onChange={(e) => updateField('birth_date', e.target.value)} aria-invalid={Boolean(errors.birth_date)} />
            {errorText(errors.birth_date)}
          </div>
          <div className="space-y-1.5">
            <Label>Profissão</Label>
            <Input value={formData.profissao} onChange={(e) => updateField('profissao', e.target.value)} placeholder="Área de atuação" />
          </div>
          <div className="space-y-1.5">
            <Label>Empresa</Label>
            <Input value={formData.empresa} onChange={(e) => updateField('empresa', e.target.value)} placeholder="Onde trabalha" />
          </div>
          {showMore && (
            <>
              <div className="space-y-1.5">
                <Label>RG</Label>
                <Input value={formData.rg} onChange={(e) => updateField('rg', maskRG(e.target.value))} placeholder="00.000.000-0" inputMode="numeric" />
              </div>
              <div className="space-y-1.5">
                <Label>Nome social</Label>
                <Input value={formData.social_name} onChange={(e) => updateField('social_name', e.target.value)} placeholder="Como prefere ser chamado(a)" />
              </div>
              <div className="space-y-1.5">
                <Label>Gênero</Label>
                <Select disabled={isSubmitting} value={formData.gender || '__none__'} onValueChange={(value) => updateField('gender', value === '__none__' ? '' : value as typeof formData.gender)}>
                  <SelectTrigger><SelectValue placeholder="Selecione" /></SelectTrigger>
                  <SelectContent className={LEAD_FORM_OPTIONS}>
                    <SelectItem value="__none__">Não informado</SelectItem>
                    <SelectItem value="male">Masculino</SelectItem>
                    <SelectItem value="female">Feminino</SelectItem>
                    <SelectItem value="other">Outro</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Cargo</Label>
                <Input value={formData.cargo} onChange={(e) => updateField('cargo', e.target.value)} placeholder="Ex.: gerente, diretor" />
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="grid gap-2.5 sm:grid-cols-2">
          <div className="space-y-1.5 sm:col-span-2">
            <Label>Razão social</Label>
            <Input value={formData.corporate_name} onChange={(e) => updateField('corporate_name', e.target.value)} placeholder="Razão social da empresa" />
          </div>
          <div className="space-y-1.5">
            <Label>Nome fantasia</Label>
            <Input value={formData.trade_name} onChange={(e) => updateField('trade_name', e.target.value)} placeholder="Nome comercial" />
          </div>
          <div className="space-y-1.5">
            <Label>CNPJ</Label>
            <Input value={formData.cnpj} onChange={(e) => updateField('cnpj', maskCNPJ(e.target.value))} placeholder="00.000.000/0000-00" inputMode="numeric" aria-invalid={Boolean(errors.cnpj)} />
            {errorText(errors.cnpj)}
          </div>
          {showMore && (
            <>
              <div className="space-y-1.5">
                <Label>Inscrição estadual</Label>
                <Input value={formData.state_registration} onChange={(e) => updateField('state_registration', e.target.value)} placeholder="Opcional" />
              </div>
              <div className="space-y-1.5">
                <Label>Cargo do contato</Label>
                <Input value={formData.cargo} onChange={(e) => updateField('cargo', e.target.value)} placeholder="Ex.: sócio, comprador" />
              </div>
            </>
          )}
        </div>
      )}
      {toggle}
    </div>
  );
}
