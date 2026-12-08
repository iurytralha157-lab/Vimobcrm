/** Shared geometry and controls for the CRM creation/editing dialogs. */
export const FORM_WIZARD_DIALOG_CLASS_NAME =
  "flex h-[min(88dvh,920px)] max-h-[calc(100dvh-24px)] w-[calc(100vw-24px)] max-w-[1440px] flex-col gap-0 overflow-hidden rounded-[8px] border-0 bg-[var(--app-surface-solid)] p-0 shadow-none sm:max-w-[1440px]";

export const FORM_WIZARD_PRIMARY_BUTTON_CLASS_NAME =
  "h-10 min-w-[140px] rounded-[6px] border-0 bg-primary/50 px-4 text-[12px] font-light text-primary-foreground shadow-none hover:bg-primary/70 disabled:opacity-40";

export const FORM_WIZARD_SECONDARY_BUTTON_CLASS_NAME =
  "h-10 min-w-[100px] rounded-[6px] border-0 bg-[var(--app-surface-soft)] px-4 text-[12px] font-light text-[var(--app-text-primary)] shadow-none hover:bg-[var(--app-surface-hover)] disabled:opacity-40";

export const FORM_WIZARD_GRID_CLASS_NAME =
  "md:grid-cols-[minmax(0,1fr)_260px] lg:grid-cols-[176px_minmax(0,1fr)_300px]";

/** Desktop modal and full-screen mobile geometry for the team and distribution queue editors. */
export const EDITOR_WORKSPACE_DIALOG_CLASS_NAME =
  "flex h-[100dvh] max-h-[100dvh] w-screen max-w-none flex-col gap-0 overflow-hidden rounded-none border-0 bg-[var(--app-surface-solid)] p-0 shadow-none sm:max-w-none sm:rounded-none lg:h-[80dvh] lg:max-h-[80dvh] lg:w-[90dvw] [&>button.absolute]:right-4 [&>button.absolute]:top-4 [&>button.absolute]:grid [&>button.absolute]:h-9 [&>button.absolute]:w-9 [&>button.absolute]:place-items-center lg:[&>button.absolute]:right-6 lg:[&>button.absolute]:top-5";
