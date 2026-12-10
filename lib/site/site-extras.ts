/**
 * Extra settings of the public site, kept by the API as one document per account
 * (`private.site_extras`): contact form, WhatsApp button, home sections, extra
 * social networks and the office map. The defaults repeat what the site did
 * before these settings existed, and are what an account without a saved
 * document gets.
 */

export type SiteFieldMode = "off" | "opt" | "req";
export type SiteLeadFormFieldKey = "email" | "best_time" | "interest" | "message";

export type SiteLeadFormQuestion = {
  id: string;
  label: string;
  type: "text" | "options";
  options: string[];
  required: boolean;
};

export type SiteExtras = {
  lead_form: {
    fields: Record<SiteLeadFormFieldKey, SiteFieldMode>;
    questions: SiteLeadFormQuestion[];
    success_message: string;
  };
  whatsapp_button: { enabled: boolean; ask_first: boolean; message: string };
  home_sections: Array<{ id: SiteHomeSectionId; on: boolean }>;
  social: Partial<Record<SiteExtraSocialKey, string>>;
  show_map: boolean;
};

export const SITE_HOME_SECTION_IDS = ["destaque", "novos", "categorias", "aluguel", "ajuda", "sobre", "bairros"] as const;
export type SiteHomeSectionId = (typeof SITE_HOME_SECTION_IDS)[number];

export const SITE_EXTRA_SOCIAL = [
  { key: "tiktok", name: "TikTok", placeholder: "tiktok.com/@suaimobiliaria" },
  { key: "x", name: "X (Twitter)", placeholder: "x.com/suaimobiliaria" },
  { key: "threads", name: "Threads", placeholder: "threads.net/@suaimobiliaria" },
  { key: "pinterest", name: "Pinterest", placeholder: "pinterest.com/suaimobiliaria" },
  { key: "telegram", name: "Telegram", placeholder: "t.me/suaimobiliaria" },
] as const;
export type SiteExtraSocialKey = (typeof SITE_EXTRA_SOCIAL)[number]["key"];

export const SITE_INTEREST_OPTIONS = ["Comprar", "Alugar", "Anunciar meu imóvel"] as const;
export const SITE_BEST_TIME_OPTIONS = ["Manhã", "Tarde", "Noite"] as const;
export const SITE_FORM_SUCCESS_DEFAULT = "Interesse enviado. Em breve entraremos em contato.";
export const SITE_WHATSAPP_MESSAGE_DEFAULT = "Olá, vim pelo site e gostaria de mais informações.";
export const SITE_LEAD_FORM_MAX_QUESTIONS = 12;

const FIELD_DEFAULTS: Record<SiteLeadFormFieldKey, SiteFieldMode> = { email: "opt", best_time: "opt", interest: "off", message: "req" };

export function defaultSiteExtras(): SiteExtras {
  return {
    lead_form: { fields: { ...FIELD_DEFAULTS }, questions: [], success_message: "" },
    whatsapp_button: { enabled: true, ask_first: true, message: "" },
    home_sections: SITE_HOME_SECTION_IDS.map((id) => ({ id, on: true })),
    social: {},
    show_map: true,
  };
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}
function text(value: unknown) {
  return typeof value === "string" ? value : "";
}

/** Reads whatever the API returned into a complete document; anything unknown falls back to the default. */
export function readSiteExtras(value: unknown): SiteExtras {
  const extras = defaultSiteExtras();
  const source = record(value);

  const form = record(source.lead_form);
  const fields = record(form.fields);
  for (const key of Object.keys(FIELD_DEFAULTS) as SiteLeadFormFieldKey[]) {
    const mode = fields[key];
    if (mode === "off" || mode === "opt" || mode === "req") extras.lead_form.fields[key] = mode;
  }
  if (Array.isArray(form.questions)) {
    extras.lead_form.questions = form.questions.flatMap((entry) => {
      const question = record(entry);
      const id = text(question.id).trim();
      const label = text(question.label).trim();
      if (!id || !label) return [];
      const options = Array.isArray(question.options) ? question.options.map((option) => text(option).trim()).filter(Boolean) : [];
      const type = question.type === "options" && options.length >= 2 ? "options" : "text";
      return [{ id, label, type, options: type === "options" ? options : [], required: question.required === true } as const];
    }).slice(0, SITE_LEAD_FORM_MAX_QUESTIONS);
  }
  extras.lead_form.success_message = text(form.success_message);

  const whatsapp = record(source.whatsapp_button);
  if (typeof whatsapp.enabled === "boolean") extras.whatsapp_button.enabled = whatsapp.enabled;
  if (typeof whatsapp.ask_first === "boolean") extras.whatsapp_button.ask_first = whatsapp.ask_first;
  extras.whatsapp_button.message = text(whatsapp.message);

  if (Array.isArray(source.home_sections)) {
    const seen = new Set<string>();
    const sections: SiteExtras["home_sections"] = [];
    for (const entry of source.home_sections) {
      const id = text(record(entry).id) as SiteHomeSectionId;
      if (!SITE_HOME_SECTION_IDS.includes(id) || seen.has(id)) continue;
      seen.add(id);
      sections.push({ id, on: record(entry).on !== false });
    }
    for (const id of SITE_HOME_SECTION_IDS) if (!seen.has(id)) sections.push({ id, on: true });
    extras.home_sections = sections;
  }

  const social = record(source.social);
  for (const { key } of SITE_EXTRA_SOCIAL) {
    const link = text(social[key]).trim();
    if (link) extras.social[key] = link;
  }
  if (typeof source.show_map === "boolean") extras.show_map = source.show_map;
  return extras;
}

export type SiteLeadFormAnswers = { interest: string; answers: Record<string, string> };

/**
 * The lead API stores one message per contact. Until the answers get their own
 * place in the lead, the interest and the custom answers travel inside that
 * message, one per line, after what the visitor wrote.
 */
export function buildSiteLeadMessage(form: SiteExtras["lead_form"], message: string, extra: SiteLeadFormAnswers) {
  const lines: string[] = [];
  if (form.fields.interest !== "off" && extra.interest.trim()) lines.push(`Interesse: ${extra.interest.trim()}`);
  for (const question of form.questions) {
    const answer = (extra.answers[question.id] || "").trim();
    if (answer) lines.push(`${question.label}: ${answer}`);
  }
  const written = form.fields.message === "off" ? "" : message.trim();
  const body = [written, lines.join("\n")].filter(Boolean).join("\n\n");
  return (body || "Contato pelo site").slice(0, 1000);
}

/** First problem that stops the form from being sent, or null. */
export function findSiteLeadFormError(form: SiteExtras["lead_form"], values: { email: string; bestTime: string; message: string } & SiteLeadFormAnswers) {
  if (form.fields.email === "req" && !values.email.trim()) return "Informe seu e-mail";
  if (form.fields.best_time === "req" && !values.bestTime.trim()) return "Informe o melhor horário para contato";
  if (form.fields.interest === "req" && !values.interest.trim()) return "Escolha o seu interesse";
  if (form.fields.message === "req" && values.message.trim().length < 2) return "Informe uma mensagem";
  for (const question of form.questions) {
    if (question.required && !(values.answers[question.id] || "").trim()) return `Responda: ${question.label}`;
  }
  return null;
}

/** Trims texts and drops empty options, as the API will store them. */
export function cleanSiteExtras(extras: SiteExtras): SiteExtras {
  return {
    ...extras,
    lead_form: {
      ...extras.lead_form,
      success_message: extras.lead_form.success_message.trim(),
      questions: extras.lead_form.questions.map((question) => ({
        ...question,
        label: question.label.trim(),
        options: question.type === "options" ? Array.from(new Set(question.options.map((option) => option.trim()).filter(Boolean))) : [],
      })),
    },
    whatsapp_button: { ...extras.whatsapp_button, message: extras.whatsapp_button.message.trim() },
    social: Object.fromEntries(Object.entries(extras.social).map(([key, link]) => [key, (link || "").trim()]).filter(([, link]) => link)),
  };
}

/** What stops the editor from saving, in the user's words, or null. Expects cleanSiteExtras output. */
export function findSiteExtrasError(extras: SiteExtras) {
  for (const [index, question] of extras.lead_form.questions.entries()) {
    if (!question.label) return `Escreva o texto da pergunta ${index + 1} ou remova a pergunta.`;
    if (question.type === "options" && question.options.length < 2) return `A pergunta “${question.label}” precisa de pelo menos 2 opções.`;
  }
  return null;
}

/** What the public site receives: the settings plus the ready WhatsApp link of the account. */
export type PublicSiteExtras = SiteExtras & { whatsapp_href: string | null };
