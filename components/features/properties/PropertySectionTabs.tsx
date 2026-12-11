"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import {
  Building2,
  ChevronDown,
  Map as MapIcon,
  MapPinned,
  Search,
  Settings2,
  UserRound,
  Warehouse,
  type LucideIcon,
} from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { FILTER_UI } from "@/config/filter-ui";
import { cn } from "@/lib/utils";
import { FEATURES } from "@/config/constants";
import { useUserPermissions } from "@/hooks/use-user-permissions";

export type PropertySection =
  | "search"
  | "map"
  | "all"
  | "ready"
  | "developments"
  | "rentals"
  | "third_party"
  | "condominiums"
  | "locations"
  | "owners"
  | "settings";

type PropertySectionItem = {
  value: PropertySection;
  label: string;
  href: string;
  icon: LucideIcon;
  manageOnly?: boolean;
  permission?: "settings_organization";
};

const PROPERTY_SECTIONS: PropertySectionItem[] = [
  {
    value: "all",
    label: "Todos os imóveis",
    href: "/properties",
    icon: Building2,
  },
  {
    value: "search",
    label: "Buscar para um cliente",
    href: "/properties/search",
    icon: Search,
  },
  {
    value: "map",
    label: "Mapa",
    href: "/properties/map",
    icon: MapIcon,
  },
  {
    value: "condominiums",
    label: "Condomínios",
    href: "/properties/condominiums",
    icon: Warehouse,
    manageOnly: true,
  },
  {
    value: "locations",
    label: "Localidades",
    href: "/properties/locations",
    icon: MapPinned,
    manageOnly: true,
  },
  {
    value: "owners",
    label: "Proprietários",
    href: "/properties/owners",
    icon: UserRound,
    manageOnly: true,
  },
  {
    value: "settings",
    label: "Configurações",
    href: "/properties/settings",
    icon: Settings2,
    permission: "settings_organization",
  },
];

type PropertySectionTabsProps = {
  activeSection: PropertySection;
  /** Main action of the page, at the right end of the bar (e.g. "Cadastrar imóvel"). */
  action?: ReactNode;
  /** Search and filters of the page. With them the bar is the page's single toolbar and the title is left out. */
  children?: ReactNode;
};

/**
 * Sections reached without the "Gerenciar" menu. "all" is the "Imóveis" title itself;
 * "search" (buscar para um cliente) is off the bar for now and keeps only its route.
 */
const PRIMARY_SECTIONS: PropertySection[] = ["all", "search"];

/**
 * Top bar of every property screen: the page's search and filters (or, without them, a link back to the list),
 * the catalog screens under "Gerenciar" and the page's main action.
 */
export function PropertySectionTabs({
  activeSection,
  action,
  children,
}: PropertySectionTabsProps) {
  const { hasPermission } = useUserPermissions();
  const selectedSection = PROPERTY_SECTIONS.some((section) => section.value === activeSection)
    ? activeSection
    : "all";
  const canManageProperties = hasPermission("property_manage");
  const canConfigureProperties = hasPermission("settings_organization");
  const canViewProperties =
    canManageProperties || hasPermission("property_view");
  const visibleSections = PROPERTY_SECTIONS.filter(
    (section) =>
      section.value === "map" && !FEATURES.ENABLE_PROPERTY_MAP
        ? false
        : section.permission
        ? canConfigureProperties
        : section.manageOnly
          ? canManageProperties
          : canViewProperties,
  );
  const manageSections = visibleSections.filter((section) => !PRIMARY_SECTIONS.includes(section.value));
  const activeManageSection = manageSections.find((section) => section.value === selectedSection);

  return (
    <div className="app-toolbar flex min-w-0 flex-wrap items-center gap-2 p-2">
      {children ?? (
        <Link
          href="/properties"
          aria-label="Imóveis: ver todos"
          aria-current={selectedSection === "all" ? "page" : undefined}
          className="flex min-w-0 items-center gap-2"
        >
          <span className="grid h-[26px] w-[26px] shrink-0 place-items-center rounded-[6px] bg-primary/50 text-white">
            <Building2 className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
          </span>
          <span className="text-[14px] font-normal text-[var(--app-text-primary)]">Imóveis</span>
        </Link>
      )}

      <div className="ml-auto flex min-w-0 items-center gap-2">
        {manageSections.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className={cn(
                  FILTER_UI.trigger,
                  "inline-flex shrink-0 items-center !text-[11px]",
                  activeManageSection && "bg-primary/50 !text-white hover:bg-primary hover:!text-white",
                )}
              >
                {activeManageSection ? activeManageSection.label : "Gerenciar"}
                <ChevronDown className="opacity-60" aria-hidden="true" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              sideOffset={6}
              className="w-48 rounded-[8px] border-0 bg-[var(--app-surface-solid)] p-1.5 text-[12px] font-light text-[var(--app-text-primary)] shadow-none"
            >
              {manageSections.map((section) => {
                const Icon = section.icon;
                return (
                  <DropdownMenuItem key={section.value} asChild className="h-8 gap-2 rounded-[6px] px-2.5 text-[12px] font-light text-[var(--app-text-secondary)] focus:bg-[var(--app-surface-hover)] focus:text-[var(--app-text-primary)]">
                    <Link href={section.href} aria-current={section.value === selectedSection ? "page" : undefined}>
                      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      {section.label}
                    </Link>
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        {action}
      </div>
    </div>
  );
}
