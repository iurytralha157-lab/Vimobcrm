"use client";

import { useState } from "react";
import { Send } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";

import { trackEvent } from "@/hooks/useTracking";
import { hasPublicCookieConsent } from "@/lib/site/public-consent";
import { trackPublicConversion } from "@/lib/site/public-conversions";
import {
  SITE_FORM_SUCCESS_DEFAULT,
  SITE_INTEREST_OPTIONS,
  buildSiteLeadMessage,
  defaultSiteExtras,
  findSiteLeadFormError,
  type SiteExtras,
} from "@/lib/site/site-extras";
import { publicSiteContactSchema } from "@/lib/validation";
import { submitContactForm } from "@/hooks/use-public-site";
import { cn } from "@/lib/utils";
import {
  createPublicSubmissionId,
  getPublicSiteAttribution,
} from "@/lib/public-site-attribution";

type FormState = {
  name: string;
  email: string;
  phone: string;
  message: string;
  bestTime: string;
  interest: string;
  answers: Record<string, string>;
  privacyAccepted: boolean;
};

/** Account without saved settings: the form the site always had. */
const DEFAULT_LEAD_FORM = defaultSiteExtras().lead_form;

const buildInitialState = (defaultMessage = ""): FormState => ({
  name: "",
  email: "",
  phone: "",
  message: defaultMessage,
  bestTime: "",
  interest: "",
  answers: {},
  privacyAccepted: false,
});

export function PublicContactForm({
  className,
  defaultMessage,
  extras,
  organizationId,
  primaryColor,
  privacyHref,
  propertyCode,
  propertyId,
  onSuccess,
  siteTitle = "imobiliária",
}: Readonly<{
  className?: string;
  defaultMessage?: string;
  /** Fields, custom questions and the thank-you text chosen in Configurações › Site. */
  extras?: Pick<SiteExtras, "lead_form">;
  organizationId: string;
  primaryColor: string;
  privacyHref?: string;
  propertyCode?: string;
  propertyId?: string;
  onSuccess?: () => void;
  siteTitle?: string;
}>) {
  const [formData, setFormData] = useState(() =>
    buildInitialState(defaultMessage),
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submissionId, setSubmissionId] = useState(() =>
    createPublicSubmissionId(),
  );
  const [website, setWebsite] = useState("");
  const leadForm = extras?.lead_form ?? DEFAULT_LEAD_FORM;
  const fields = leadForm.fields;
  const fieldClass =
    "w-full rounded-[6px] border border-transparent px-3 text-[12px] font-light outline-none placeholder:text-current placeholder:opacity-55 focus:border-[var(--site-primary)] focus:ring-2 focus:ring-[color-mix(in_srgb,var(--site-primary)_18%,transparent)]";
  const fieldStyle = {
    backgroundColor:
      "color-mix(in srgb, var(--site-card-fg) 8%, var(--site-card))",
    color: "var(--site-card-fg)",
  };

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const problem = findSiteLeadFormError(leadForm, formData);
    if (problem) {
      toast.error(problem);
      return;
    }

    const attribution = hasPublicCookieConsent(organizationId) ? getPublicSiteAttribution(organizationId) : {};
    const payload = {
      organization_id: organizationId,
      name: formData.name,
      email: fields.email === "off" ? "" : formData.email,
      phone: formData.phone,
      // The interest and the custom answers go inside the message; see buildSiteLeadMessage.
      message: buildSiteLeadMessage(leadForm, formData.message, formData),
      best_time: fields.best_time === "off" ? "" : formData.bestTime,
      privacy_accepted: formData.privacyAccepted,
      privacy_url: privacyHref,
      property_id: propertyId,
      property_code: propertyCode,
      submission_id: submissionId,
      website,
      ...attribution,
    };

    const parsed = publicSiteContactSchema.safeParse(payload);
    if (!parsed.success) {
      toast.error(
        parsed.error.issues[0]?.message || "Revise os dados do formulário.",
      );
      return;
    }

    setIsSubmitting(true);
    try {
      void trackEvent({
        organizationId,
        eventType: "session_start",
        pagePath: window.location.pathname,
        pageTitle: document.title,
        propertyId,
      });
      const result = await submitContactForm(parsed.data);
      void result;
      trackPublicConversion("lead");
      toast.success(leadForm.success_message || SITE_FORM_SUCCESS_DEFAULT);
      setFormData(buildInitialState(defaultMessage));
      setSubmissionId(createPublicSubmissionId());
      onSuccess?.();
    } catch (error) {
      const message =
        error instanceof z.ZodError
          ? error.issues[0]?.message
          : "Não foi possível enviar agora. Tente novamente em instantes.";
      toast.error(message);
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className={cn("space-y-4", className)}
      aria-busy={isSubmitting}
    >
      <label
        className="absolute -left-[10000px] h-px w-px overflow-hidden"
        aria-hidden="true"
      >
        Website
        <input
          name="website"
          tabIndex={-1}
          autoComplete="off"
          value={website}
          onChange={(event) => setWebsite(event.target.value)}
        />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="sr-only">Nome</span>
          <input
            autoComplete="name"
            maxLength={120}
            name="name"
            required
            value={formData.name}
            onChange={(event) =>
              setFormData((current) => ({
                ...current,
                name: event.target.value,
              }))
            }
            className={`${fieldClass} h-11`}
            placeholder="Seu nome"
            style={fieldStyle}
          />
        </label>

        <label className="block">
          <span className="sr-only">Telefone</span>
          <input
            autoComplete="tel"
            inputMode="tel"
            maxLength={30}
            name="phone"
            required
            type="tel"
            value={formData.phone}
            onChange={(event) =>
              setFormData((current) => ({
                ...current,
                phone: event.target.value,
              }))
            }
            className={`${fieldClass} h-11`}
            placeholder="(00) 00000-0000"
            style={fieldStyle}
          />
        </label>
      </div>

      {fields.email !== "off" ? (
        <label className="block">
          <span className="sr-only">E-mail</span>
          <input
            autoComplete="email"
            maxLength={254}
            name="email"
            required={fields.email === "req"}
            type="email"
            value={formData.email}
            onChange={(event) =>
              setFormData((current) => ({
                ...current,
                email: event.target.value,
              }))
            }
            className={`${fieldClass} h-11`}
            placeholder="voce@email.com"
            style={fieldStyle}
          />
        </label>
      ) : null}

      {fields.best_time !== "off" ? (
        <label className="block">
          <span className="sr-only">Melhor horário para ligar</span>
          <select
            name="best_time"
            required={fields.best_time === "req"}
            value={formData.bestTime}
            onChange={(event) =>
              setFormData((current) => ({
                ...current,
                bestTime: event.target.value,
              }))
            }
            className={`${fieldClass} h-11 appearance-none`}
            style={fieldStyle}
          >
            <option value="">Selecione um horário</option>
            <option value="08h as 09h">08h às 09h</option>
            <option value="09h as 10h">09h às 10h</option>
            <option value="10h as 11h">10h às 11h</option>
            <option value="11h as 12h">11h às 12h</option>
            <option value="12h as 13h">12h às 13h</option>
            <option value="13h as 14h">13h às 14h</option>
            <option value="14h as 15h">14h às 15h</option>
            <option value="15h as 16h">15h às 16h</option>
            <option value="16h as 17h">16h às 17h</option>
            <option value="17h as 18h">17h às 18h</option>
          </select>
        </label>
      ) : null}

      {fields.interest !== "off" ? (
        <label className="block">
          <span className="sr-only">Interesse</span>
          <select
            name="interest"
            required={fields.interest === "req"}
            value={formData.interest}
            onChange={(event) =>
              setFormData((current) => ({
                ...current,
                interest: event.target.value,
              }))
            }
            className={`${fieldClass} h-11 appearance-none`}
            style={fieldStyle}
          >
            <option value="">Qual o seu interesse?</option>
            {SITE_INTEREST_OPTIONS.map((option) => <option key={option} value={option}>{option}</option>)}
          </select>
        </label>
      ) : null}

      {leadForm.questions.map((question) => (
        <label key={question.id} className="block">
          <span className="mb-1.5 block text-[12px] font-light opacity-80">
            {question.label}{question.required ? " *" : ""}
          </span>
          {question.type === "options" ? (
            <select
              name={`question_${question.id}`}
              required={question.required}
              value={formData.answers[question.id] || ""}
              onChange={(event) =>
                setFormData((current) => ({
                  ...current,
                  answers: { ...current.answers, [question.id]: event.target.value },
                }))
              }
              className={`${fieldClass} h-11 appearance-none`}
              style={fieldStyle}
            >
              <option value="">Selecione</option>
              {question.options.map((option) => <option key={option} value={option}>{option}</option>)}
            </select>
          ) : (
            <input
              maxLength={200}
              name={`question_${question.id}`}
              required={question.required}
              value={formData.answers[question.id] || ""}
              onChange={(event) =>
                setFormData((current) => ({
                  ...current,
                  answers: { ...current.answers, [question.id]: event.target.value },
                }))
              }
              className={`${fieldClass} h-11`}
              style={fieldStyle}
            />
          )}
        </label>
      ))}

      {fields.message !== "off" ? (
        <label className="block">
          <span className="sr-only">Mensagem</span>
          <textarea
            maxLength={1000}
            name="message"
            required={fields.message === "req"}
            minLength={fields.message === "req" ? 2 : undefined}
            value={formData.message}
            onChange={(event) =>
              setFormData((current) => ({
                ...current,
                message: event.target.value,
              }))
            }
            className={`${fieldClass} min-h-32 py-3`}
            placeholder="Conte o que você procura"
            style={fieldStyle}
          />
        </label>
      ) : null}

      <label className="flex items-start gap-3 text-[12px] font-light leading-5 opacity-80">
        <input
          required
          type="checkbox"
          name="privacy_accepted"
          checked={formData.privacyAccepted}
          onChange={(event) =>
            setFormData((current) => ({
              ...current,
              privacyAccepted: event.target.checked,
            }))
          }
          className="mt-1 h-4 w-4 rounded border-zinc-300 accent-[var(--site-primary)]"
        />
        <span>
          Li e concordo com a{" "}
          <a
            href={privacyHref || "/politica-de-privacidade"}
            className="font-normal underline underline-offset-4"
            style={{ color: primaryColor }}
            target="_blank"
            rel="noopener noreferrer"
          >
            Política de Privacidade
          </a>{" "}
          da {siteTitle}.
        </span>
      </label>

      <button
        type="submit"
        disabled={isSubmitting}
        className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-[6px] px-5 !text-[13px] !font-normal text-[var(--site-primary-fg)] outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-[var(--site-primary)] disabled:cursor-not-allowed disabled:opacity-70"
        style={{ backgroundColor: primaryColor }}
      >
        <Send className="h-4 w-4" />
        {isSubmitting ? "Enviando..." : "Solicitar atendimento"}
      </button>
    </form>
  );
}
