import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { LeadFormChips, LeadFormYesNo } from '@/components/features/leads/lead-form/LeadFormSection';
import { formatCurrencyInput, type LeadFormData, type UpdateLeadFormField } from '@/components/features/leads/lead-form/lead-form-data';

export const PURCHASE_PURPOSE_OPTIONS = ['Morar', 'Investir', 'Morar e investir'];
export const PRICE_RANGE_OPTIONS = ['Até R$ 300 mil', 'R$ 300 a 600 mil', 'R$ 600 mil a 1 mi', 'R$ 1 a 2 mi', 'Acima de R$ 2 mi'];

type LeadQualificationFieldsProps = {
  formData: Pick<LeadFormData, 'finalidade_compra' | 'faixa_valor_imovel' | 'renda_familiar' | 'procura_financiamento' | 'is_own_resource' | 'trabalha'>;
  fieldIdPrefix: string;
  isSubmitting: boolean;
  updateField: UpdateLeadFormField;
};

/** What the broker needs to know before calling: purpose, budget and how the purchase is paid. */
export function LeadQualificationFields({ formData, fieldIdPrefix, isSubmitting, updateField }: LeadQualificationFieldsProps) {
  const incomeId = `${fieldIdPrefix}-lead-income`;
  return (
    <div className="space-y-2.5">
      <div className="space-y-1.5">
        <Label>Para quê</Label>
        <LeadFormChips label="Para quê" value={formData.finalidade_compra || ''} options={PURCHASE_PURPOSE_OPTIONS}
          disabled={isSubmitting} onChange={(value) => updateField('finalidade_compra', value)} />
      </div>
      <div className="space-y-1.5">
        <Label>Faixa de valor</Label>
        <LeadFormChips label="Faixa de valor" value={formData.faixa_valor_imovel || ''} options={PRICE_RANGE_OPTIONS}
          disabled={isSubmitting} onChange={(value) => updateField('faixa_valor_imovel', value)} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={incomeId}>Renda familiar</Label>
        <Input id={incomeId} value={formData.renda_familiar} inputMode="decimal" placeholder="R$ 0,00"
          onChange={(event) => updateField('renda_familiar', formatCurrencyInput(event.target.value))} />
      </div>
      <div className="space-y-1.5">
        <LeadFormYesNo label="Vai financiar" hint="A simulação entra na proposta" value={formData.procura_financiamento}
          disabled={isSubmitting} onChange={(value) => updateField('procura_financiamento', value)} />
        <LeadFormYesNo label="Tem recurso próprio" hint="Dinheiro ou FGTS para a entrada" value={formData.is_own_resource}
          disabled={isSubmitting} onChange={(value) => updateField('is_own_resource', value)} />
        <LeadFormYesNo label="Trabalha" hint="Ajuda na aprovação do crédito" value={formData.trabalha}
          disabled={isSubmitting} onChange={(value) => updateField('trabalha', value)} />
      </div>
    </div>
  );
}
