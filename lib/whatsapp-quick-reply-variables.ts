/**
 * Fields a saved message can carry ("Olá {{primeiro_nome}}"). They are filled with the
 * data of the lead of the open conversation when the message is inserted in the text box,
 * so what the user sees before sending is already the final text.
 */
export type QuickReplyVariableGroup = "Lead" | "Atendimento" | "Dados do cadastro";

export type QuickReplyVariable = {
  /** Name written between the braces, e.g. "primeiro_nome". */
  token: string;
  /** Other names that fill the same field (the automations write {{lead.name}}). */
  aliases?: readonly string[];
  label: string;
  group: QuickReplyVariableGroup;
  /** Value for the current lead; null or empty when the lead has no such data. */
  value: string | null;
};

export type QuickReplyVariableInput = {
  leadName?: string | null;
  leadPhone?: string | null;
  leadEmail?: string | null;
  /** Only accounts with the property module offer this field. */
  showProperty: boolean;
  propertyName?: string | null;
  userName?: string | null;
  organizationName?: string | null;
  /** Custom lead fields of the account (plate, model...), with the value of this lead. */
  customFields?: ReadonlyArray<{ key: string; label: string; value?: string | null }>;
};

const TOKEN_PATTERN = /\{\{\s*([\p{L}\p{N}_.]+)\s*\}\}/gu;
const clean = (value: string | null | undefined) => (typeof value === "string" && value.trim() ? value.trim() : null);

export const quickReplyTokenText = (token: string) => `{{${token}}}`;

export function hasQuickReplyVariables(content: string) {
  TOKEN_PATTERN.lastIndex = 0;
  return TOKEN_PATTERN.test(content);
}

export function buildQuickReplyVariables(input: QuickReplyVariableInput): QuickReplyVariable[] {
  const name = clean(input.leadName);
  const variables: QuickReplyVariable[] = [
    { token: "primeiro_nome", aliases: ["lead.first_name"], label: "Primeiro nome do lead", group: "Lead", value: name ? name.split(/\s+/)[0] : null },
    { token: "nome", aliases: ["lead.name"], label: "Nome completo do lead", group: "Lead", value: name },
    { token: "telefone", aliases: ["lead.phone"], label: "Telefone do lead", group: "Lead", value: clean(input.leadPhone) },
    { token: "email", aliases: ["lead.email"], label: "E-mail do lead", group: "Lead", value: clean(input.leadEmail) },
  ];
  if (input.showProperty) {
    variables.push({ token: "imovel", aliases: ["lead.property"], label: "Imóvel de interesse", group: "Lead", value: clean(input.propertyName) });
  }
  variables.push(
    { token: "meu_nome", aliases: ["user.name"], label: "Seu nome", group: "Atendimento", value: clean(input.userName) },
    { token: "empresa", aliases: ["organization.name"], label: "Nome da empresa", group: "Atendimento", value: clean(input.organizationName) },
  );
  const taken = new Set(variables.flatMap((variable) => [variable.token, ...(variable.aliases ?? [])]));
  for (const field of input.customFields ?? []) {
    // A custom field never replaces a standard one with the same name.
    if (!field.key || taken.has(field.key)) continue;
    taken.add(field.key);
    variables.push({ token: field.key, label: field.label || field.key, group: "Dados do cadastro", value: clean(field.value) });
  }
  return variables;
}

/**
 * Fills the fields the lead has. A field without data, or one this account does not
 * have, stays written in the text so the user notices and completes it before sending.
 */
export function resolveQuickReplyContent(content: string, variables: readonly QuickReplyVariable[]) {
  if (variables.length === 0) return { text: content, missing: [] as string[] };
  const byName = new Map<string, QuickReplyVariable>();
  for (const variable of variables) {
    for (const name of [variable.token, ...(variable.aliases ?? [])]) byName.set(name.toLowerCase(), variable);
  }
  const missing: string[] = [];
  const text = content.replace(TOKEN_PATTERN, (written: string, name: string) => {
    const variable = byName.get(name.toLowerCase());
    if (!variable) return written;
    if (variable.value) return variable.value;
    if (!missing.includes(variable.label)) missing.push(variable.label);
    return written;
  });
  return { text, missing };
}
