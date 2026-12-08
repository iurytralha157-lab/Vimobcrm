"use client";

import { useCallback, useState, useSyncExternalStore } from "react";
import Link from "next/link";

import {
  acceptPublicCookieConsent,
  getPublicCookieConsent,
  rejectPublicCookieConsent,
  subscribePublicCookieConsent,
} from "@/lib/site/public-consent";

type PublicCookieConsentProps = Readonly<{
  organizationId: string;
  primaryColor: string;
  privacyHref: string;
  siteTitle: string;
  variant?: "editorial";
}>;

export function PublicCookieConsent({ organizationId, primaryColor, privacyHref, siteTitle, variant }: PublicCookieConsentProps) {
  const getConsentSnapshot = useCallback(
    () => getPublicCookieConsent(organizationId),
    [organizationId],
  );
  const preference = useSyncExternalStore(
    subscribePublicCookieConsent,
    getConsentSnapshot,
    getServerConsentSnapshot,
  );
  const [open, setOpen] = useState(false);
  const acceptCookies = useCallback(() => {
    acceptPublicCookieConsent(organizationId);
    setOpen(false);
  }, [organizationId]);
  const rejectCookies = useCallback(() => {
    rejectPublicCookieConsent(organizationId);
    setOpen(false);
  }, [organizationId]);

  const visible = preference === null || open;
  const editorial = variant === "editorial";

  return (
    <>
      <div className={editorial ? "ed-cookie-settings" : "px-4 py-2 text-center text-[12px]"}>
        <button type="button" className="underline underline-offset-4" aria-expanded={visible} onClick={() => setOpen(true)}>
          Preferências de privacidade
        </button>
      </div>
      {visible && (
        <section
          aria-label={editorial ? "Cookies e privacidade" : undefined}
          className={editorial ? "ed-cookie-banner" : "fixed inset-x-3 bottom-3 z-[70] mx-auto max-w-xl rounded-[8px] border border-[color-mix(in_srgb,var(--site-card-fg)_10%,transparent)] bg-[var(--site-card)] p-4 text-[var(--site-card-fg)] sm:bottom-5"}
        >
          <div className={editorial ? "ed-cookie-content" : "flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"}>
            <div>
              {editorial && <h2>Cookies e privacidade</h2>}
              <p className={editorial ? undefined : "text-[12px] font-light leading-5 opacity-80"}>
                {editorial
                  ? "Cookies opcionais ajudam a medir a navegação. Consulte a "
                  : `Autorize ou recuse a medição de navegação opcional da ${siteTitle}. Leia a `}
                <Link
                  href={privacyHref}
                  className={editorial ? "ed-cookie-policy" : "rounded-[4px] font-normal underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-[var(--site-primary)]"}
                  style={editorial ? undefined : { color: primaryColor }}
                >
                  Política de Privacidade
                </Link>
                .
              </p>
            </div>
            <div className={editorial ? "ed-cookie-actions" : "flex shrink-0 flex-wrap gap-2"}>
              <button
                type="button"
                className={editorial ? undefined : "h-10 rounded-[6px] border px-3 text-[12px]"}
                onClick={rejectCookies}
              >
                {editorial ? "Só os essenciais" : "Recusar"}
              </button>
              <button
                type="button"
                className={editorial ? "ed-cookie-accept" : "h-10 shrink-0 rounded-[6px] px-5 text-[12px] font-light text-[var(--site-primary-fg)] outline-none transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-[var(--site-primary)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--site-card)]"}
                style={editorial ? undefined : { backgroundColor: primaryColor }}
                onClick={acceptCookies}
              >
                {editorial ? "Aceitar opcionais" : "Aceitar"}
              </button>
            </div>
          </div>
        </section>
      )}
    </>
  );
}

function getServerConsentSnapshot() {
  return null;
}
