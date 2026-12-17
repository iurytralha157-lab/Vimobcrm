import { authorizePrivateWorkerRequest } from "../_shared/private-worker-auth.ts";

const jsonHeaders = { "Content-Type": "application/json" };

/**
 * Retired legacy function (fase 1 da retirada das Edge Functions).
 *
 * The SLA check belongs to the Go API: `POST /v1/internal/operations/sla-check`
 * with `X-Vimob-Operations-Token`. The production inventory of 20/11/2026 found
 * no scheduler and no calls to this function. Keeping an authenticated
 * tombstone prevents a forgotten invocation from running a second SLA loop
 * next to the API.
 */
Deno.serve((req) => {
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...jsonHeaders, Allow: "POST" },
    });
  }

  if (!authorizePrivateWorkerRequest(req)) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: jsonHeaders,
    });
  }

  return new Response(
    JSON.stringify({
      error: "Function retired",
      code: "sla_checker_retired",
      replacement: "/v1/internal/operations/sla-check",
    }),
    { status: 410, headers: jsonHeaders },
  );
});
