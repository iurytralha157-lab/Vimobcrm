// Retired legacy function (fase 1 da retirada das Edge Functions).
//
// Inbound Google Calendar sync was already disabled: this endpoint only
// answered INBOUND_SYNC_DISABLED and never read or wrote data. It now answers
// 410 without reading the environment, the database or the request body.
// Outbound sync (google-calendar-oauth / google-calendar-sync) is unaffected.
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

Deno.serve((request) => {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers });
  }
  return Response.json(
    { ok: false, code: "google_calendar_webhook_retired", inbound_sync: false },
    { status: 410, headers },
  );
});
