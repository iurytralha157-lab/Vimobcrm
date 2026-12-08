// Retired legacy Edge endpoint. The public Go route owns site domain resolution.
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
    code: "site_domain_resolution_endpoint_retired",
    replacement: "/v1/public/site/resolve",
  }, { status: 410, headers: retiredHeaders });
});
