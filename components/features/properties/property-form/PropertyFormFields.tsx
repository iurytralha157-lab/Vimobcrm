"use client";

import { useEffect, useState, type ComponentProps, type ReactNode } from "react";
import { ClipboardList, DollarSign, Globe, Home, Image as ImageIcon, Lock, MapPin, Percent, Settings2, User } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import {
  formatCurrencyEditable,
  parseCurrencyInput,
} from "./property-form-model";

export function CurrencyInput({
  value,
  onValueChange,
  className,
  disabled,
  ...inputProps
}: {
  value: string;
  onValueChange: (value: string) => void;
  className?: string;
  disabled?: boolean;
} & Omit<ComponentProps<typeof Input>, "value" | "onChange" | "onBlur" | "onFocus">) {
  const [isFocused, setIsFocused] = useState(false);
  const [draft, setDraft] = useState(() => formatCurrencyEditable(value));

  useEffect(() => {
    if (isFocused) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) setDraft(formatCurrencyEditable(value));
    });
    return () => {
      cancelled = true;
    };
  }, [isFocused, value]);

  return (
    <div className="relative">
      <span className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 text-sm text-muted-foreground">
        R$
      </span>
      <Input
        value={draft}
        onChange={(event) => {
          const nextDraft = event.target.value;
          setDraft(nextDraft);
          onValueChange(parseCurrencyInput(nextDraft));
        }}
        onFocus={(event) => {
          setDraft(formatCurrencyEditable(value));
          setIsFocused(true);
          event.currentTarget.select();
        }}
        onBlur={() => {
          const normalized = parseCurrencyInput(draft);
          onValueChange(normalized);
          setDraft(formatCurrencyEditable(normalized));
          setIsFocused(false);
        }}
        inputMode="decimal"
        placeholder="1,00"
        className={cn("pl-9", className)}
        disabled={disabled}
        {...inputProps}
      />
    </div>
  );
}

export function RequiredMark() {
  return <span className="ml-0.5 text-primary">*</span>;
}

export const togglePanelClass =
  "flex min-h-[42px] items-center justify-between gap-[10px] rounded-[6px] border-0 bg-white px-[11px] py-2 text-[var(--app-text-primary)] dark:bg-white/[.06]";

/** Small "Novo / Nova / Adicionar" action beside a label: brand orange at 50%, 11px, 20px tall. */
export const inlineAddButtonClass =
  "inline-flex h-5 shrink-0 items-center gap-[3px] rounded-[6px] border-0 bg-[rgba(255,69,41,.5)] px-[6px] !text-[11px] !font-light leading-none text-white shadow-none hover:bg-primary hover:!text-white [&_svg]:size-[10px]";

export const propertyFormTabTriggerClass =
  "mx-0 h-8 w-8 min-w-8 shrink-0 gap-0 rounded-[6px] p-0 text-[var(--app-text-secondary)] shadow-none";

const SECTION_ICONS = {
  owner: User,
  structure: Home,
  location: MapPin,
  details: Settings2,
  internal: ClipboardList,
  values: DollarSign,
  media: ImageIcon,
  publication: Globe,
  commissions: Percent,
  confidential: Lock,
} as const;

/** Section header of the page form: orange block, 13px title and 10px subtitle, as in Configurações › Site. */
export function PropertyFormSectionHead({ icon, title, sub }: {
  icon: keyof typeof SECTION_ICONS;
  title: ReactNode;
  sub?: ReactNode;
}) {
  const Icon = SECTION_ICONS[icon];
  return (
    <div className="flex items-center gap-[10px]">
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] bg-[rgba(255,69,41,.5)] text-white">
        <Icon size={15} strokeWidth={1.6} aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <h3 className="m-0 !text-[13px] !font-normal !leading-[normal]">{title}</h3>
        {sub ? <p className="m-0 !text-[10px] text-[#666] dark:text-[var(--app-text-secondary)]">{sub}</p> : null}
      </div>
    </div>
  );
}
