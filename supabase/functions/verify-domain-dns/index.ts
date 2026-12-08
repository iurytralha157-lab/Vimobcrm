// Retired legacy Edge endpoint. The authenticated Go route owns domain verification.
const retiredHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

Deno.serve((request) => {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: retiredHeaders });
  }

  return Response.json({
    code: "site_domain_verification_endpoint_retired",
    replacement: "/v1/site/domain/verify",
  }, { status: 410, headers: retiredHeaders });
});
