const DEFAULT_PUBLIC_API_URL = "http://localhost:8081";

/** Base URL of the Vimob API that external systems call (webhooks and the public API). */
export function publicApiBaseURL() {
  return (process.env.NEXT_PUBLIC_VIMOB_API_URL || DEFAULT_PUBLIC_API_URL).replace(/\/+$/, "");
}
