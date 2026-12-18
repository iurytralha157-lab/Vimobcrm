"use client";

import { useState } from "react";
import { CalendarClock } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SearchableFilterSelect } from "@/components/shared/SearchableFilterSelect";
import { FILTER_UI } from "@/config/filter-ui";
import {
  CUSTOM_DATE_PRESETS,
  CUSTOM_DATE_PRESET_LABELS,
  type CustomDateFilterValue,
  type CustomDatePreset,
} from "@/lib/filters/custom-date-filter";
import { cn } from "@/lib/utils";

export type CustomDateField = { key: string; label: string };

interface CustomDateFieldFilterProps {
  fields: readonly CustomDateField[];
  value: CustomDateFilterValue | null;
  onChange: (value: CustomDateFilterValue | null) => void;
  layerScope: string;
  selectContentClassName: string;
  onInternalInteraction: () => void;
}

/**
 * "Campos personalizados" block of the filter panel: pick one date field of
 * the account (Data Adesão, Data Última Alteração de Situação...) and a period.
 * Renders nothing for accounts without date fields.
 */
export function CustomDateFieldFilter({
  fields,
  value,
  onChange,
  layerScope,
  selectContentClassName,
  onInternalInteraction,
}: CustomDateFieldFilterProps) {
  const [draftField, setDraftField] = useState<string | null>(null);
  if (fields.length === 0 && !value) return null;

  const field = value?.field ?? draftField;
  const preset = value?.preset ?? null;
  const fieldOptions = fields.map((item) => ({ value: item.key, label: item.label }));
  if (value && !fields.some((item) => item.key === value.field)) {
    fieldOptions.push({ value: value.field, label: "Campo indisponível" });
  }

  const handleFieldChange = (nextField: string | null) => {
    setDraftField(nextField);
    if (!nextField) {
      onChange(null);
      return;
    }
    if (value) onChange({ ...value, field: nextField });
  };

  const handlePresetChange = (nextPreset: string) => {
    if (!field) return;
    if (nextPreset === "all") {
      onChange(null);
      setDraftField(field);
      return;
    }
    const typedPreset = nextPreset as CustomDatePreset;
    onChange({
      field,
      preset: typedPreset,
      from: typedPreset === "custom" ? value?.from ?? null : null,
      to: typedPreset === "custom" ? value?.to ?? null : null,
    });
  };

  const handleDayChange = (key: "from" | "to", day: string) => {
    if (!value) return;
    onChange({ ...value, preset: "custom", [key]: day || null });
  };

  const reversed = Boolean(value?.preset === "custom" && value.from && value.to && value.from > value.to);

  return (
    <div className="space-y-2 border-t border-[var(--app-border)] pt-2">
      <div className="mb-1 flex items-center gap-1.5 px-1">
        <CalendarClock className="h-3 w-3 text-primary" aria-hidden="true" />
        <span className="text-[10px] font-light text-[var(--app-text-tertiary)]">Campos personalizados</span>
      </div>

      <div className="space-y-2">
        <div onPointerDownCapture={onInternalInteraction}>
          <SearchableFilterSelect
            value={field}
            onChange={handleFieldChange}
            options={fieldOptions}
            allLabel="Escolha um campo de data"
            ariaLabel="Campo de data para filtrar"
            layerScope={layerScope}
            emptyLabel="Nenhum campo de data"
          />
        </div>

        <Select value={preset ?? "all"} onOpenChange={onInternalInteraction} onValueChange={handlePresetChange} disabled={!field}>
          <SelectTrigger
            aria-label="Período do campo de data"
            data-filter-active={Boolean(preset)}
            onPointerDown={onInternalInteraction}
            className={cn(
              FILTER_UI.control,
              "justify-start gap-1.5 [&>span]:min-w-0 [&>span]:flex-1 [&>span]:text-left",
              preset && "text-primary",
            )}
          >
            <SelectValue placeholder="Período" />
          </SelectTrigger>
          <SelectContent data-filter-layer={layerScope} className={selectContentClassName}>
            <SelectItem value="all">Qualquer data</SelectItem>
            {CUSTOM_DATE_PRESETS.map((item) => (
              <SelectItem key={item} value={item}>{CUSTOM_DATE_PRESET_LABELS[item]}</SelectItem>
            ))}
          </SelectContent>
        </Select>

        {value?.preset === "custom" && (
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="px-1 text-[10px] font-light text-[var(--app-text-tertiary)]">De</span>
              <Input
                type="date"
                value={value.from ?? ""}
                max={value.to ?? undefined}
                onChange={(event) => handleDayChange("from", event.target.value)}
                aria-label="Data inicial do campo"
                className={FILTER_UI.control}
              />
            </label>
            <label className="space-y-1">
              <span className="px-1 text-[10px] font-light text-[var(--app-text-tertiary)]">Até</span>
              <Input
                type="date"
                value={value.to ?? ""}
                min={value.from ?? undefined}
                onChange={(event) => handleDayChange("to", event.target.value)}
                aria-label="Data final do campo"
                className={FILTER_UI.control}
              />
            </label>
          </div>
        )}
        {reversed && (
          <p role="alert" className="px-1 text-[11px] text-destructive">A data inicial deve ser antes da final.</p>
        )}
      </div>
    </div>
  );
}
