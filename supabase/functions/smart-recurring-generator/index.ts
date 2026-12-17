import { authorizePrivateWorkerRequest } from "../_shared/private-worker-auth.ts";

const jsonHeaders = { "Content-Type": "application/json" };

/**
 * Retired legacy function (fase 1 da retirada das Edge Functions).
 *
 * This worker never generated entries: it always answered 503 because the
 * schema lacks an atomic recurrence key. Financial recurrence will be built
 * in the Go API. Keeping this authenticated tombstone means an old cron or
 * manual invocation gets a clear 410 and nothing touches financial data.
 */
Deno.serve((request) => {
  if (request.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...jsonHeaders, Allow: "POST" },
    });
  }

  if (!authorizePrivateWorkerRequest(request)) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: jsonHeaders,
    });
  }

  return new Response(
    JSON.stringify({
      error: "Function retired",
      code: "financial_recurring_generator_retired",
      replacement: "vimob-api",
    }),
    { status: 410, headers: jsonHeaders },
  );
});
