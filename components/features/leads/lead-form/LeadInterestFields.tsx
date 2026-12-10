import { Building2, Plus, Trash2 } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PropertyPickerDialog, type PropertyPickerProperty } from '@/components/features/properties/PropertyPickerDialog';
import { formatCurrencyInput, type UpdateLeadFormField } from '@/components/features/leads/lead-form/lead-form-data';

type LeadInterestFieldsProps = {
  interestValue: string;
  updateField: UpdateLeadFormField;
  isSubmitting: boolean;
  hasPropertiesModule: boolean;
  canViewProperties: boolean;
  propertiesLoading: boolean;
  selectedInterestProperties: PropertyPickerProperty[];
  properties: PropertyPickerProperty[];
  onSelectProperty: (property: PropertyPickerProperty) => void;
  onRemoveProperty: (property: PropertyPickerProperty) => void;
};

export function LeadInterestFields({
  interestValue,
  updateField,
  isSubmitting,
  hasPropertiesModule,
  canViewProperties,
  propertiesLoading,
  selectedInterestProperties,
  properties,
  onSelectProperty,
  onRemoveProperty,
}: LeadInterestFieldsProps) {
  return (
    <div className="space-y-2.5">

      {hasPropertiesModule && <div className="space-y-2">
        <Label>Imóveis de interesse</Label>
        {selectedInterestProperties.map((property, index) => (
          <div key={property.id} className="flex items-center gap-2.5 rounded-[6px] bg-[var(--app-surface-solid)] px-3 py-2">
            <Building2 strokeWidth={1.5} className="h-4 w-4 shrink-0 text-primary" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-normal text-[var(--app-text-primary)]">{[property.code, property.title].filter(Boolean).join(' - ')}</p>
              <p className="truncate text-xs text-[var(--app-text-tertiary)]">{[property.bairro, property.cidade].filter(Boolean).join(' · ')}{index === 0 ? ' · Principal' : ''}</p>
            </div>
            <button
              type="button"
              aria-label={`Remover ${property.title || property.code || 'imóvel'}`}
              onClick={() => onRemoveProperty(property)}
              className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[var(--app-text-tertiary)] hover:bg-destructive/10 hover:text-destructive"
            >
              <Trash2 strokeWidth={1.5} className="h-4 w-4" />
            </button>
          </div>
        ))}
        <PropertyPickerDialog
          properties={properties.map((p) => ({
            id: p.id, code: p.code, title: p.title, bairro: p.bairro, cidade: p.cidade,
            preco: p.preco, imagem_principal: p.imagem_principal, tipo_de_imovel: p.tipo_de_imovel,
            tipo_de_negocio: p.tipo_de_negocio, commission_percentage: p.commission_percentage, status: p.status,
          }))}
          selectedPropertyId={null}
          disabled={isSubmitting || !canViewProperties}
          isLoading={propertiesLoading}
          onSelect={onSelectProperty}
          trigger={(
            <button type="button" disabled={isSubmitting || !canViewProperties} className="flex h-[34px] w-full items-center justify-center gap-2 rounded-[6px] bg-[var(--app-surface-solid)] px-3 text-xs font-light text-[var(--app-text-secondary)] hover:text-[var(--app-text-primary)] disabled:cursor-not-allowed disabled:opacity-50">
              <Plus strokeWidth={1.5} className="h-3.5 w-3.5" />{selectedInterestProperties.length > 0 ? 'Adicionar outro imóvel' : 'Adicionar imóvel'}
            </button>
          )}
        />
        {!canViewProperties && <p className="text-xs text-[var(--app-text-tertiary)]">Seu perfil não possui acesso aos imóveis.</p>}
      </div>}
      <div className="space-y-1.5">
        <Label>Valor de interesse</Label>
        <Input value={interestValue} onChange={(e) => updateField('valor_interesse', formatCurrencyInput(e.target.value))} placeholder="R$ 0,00" inputMode="decimal" />
      </div>

    </div>
  );
}
