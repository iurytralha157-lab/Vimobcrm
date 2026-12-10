type PixelWindow = Window & {
  fbq?: (...args: unknown[]) => void;
  gtag?: (...args: unknown[]) => void;
  dataLayer?: unknown[];
};

/**
 * Tells the ad pixels of the public site about a conversion: a sent contact form ("lead")
 * or an opened WhatsApp form ("contact"). The pixels only exist after PublicTrackingScripts
 * installed them (verified custom domain and accepted cookies), so this is a no-op otherwise.
 */
export function trackPublicConversion(kind: "lead" | "contact") {
  if (typeof window === "undefined") return;
  const pixels = window as PixelWindow;
  try {
    pixels.fbq?.("track", kind === "lead" ? "Lead" : "Contact");
    const event = kind === "lead" ? "generate_lead" : "contact";
    if (pixels.gtag) pixels.gtag("event", event);
    else pixels.dataLayer?.push({ event });
  } catch {
    // Ad blockers swap these functions for stubs that may throw; a lost event must not break the form.
  }
}
