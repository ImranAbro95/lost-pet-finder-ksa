// Cloudflare Pages Function (free plan): makes the link-preview tags on the home page use full addresses
// (https://your-site/og.png), which WhatsApp, X and Facebook need. Runs only for "/" and "/index.html" (see _routes.json).
// Cloudflare does not promise to add the _headers file to pages that pass through a Function, so the same security
// headers are added here as well. Keep them in step with _headers (QA checks this).
export const SECURITY_HEADERS = {
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(self), payment=(), usb=(), interest-cohort=()",
  "X-Frame-Options": "DENY",
  "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
  "X-Robots-Tag": "noindex, nofollow", // private testing: keep the site out of search engines (owner decision 2026-11-28)
  "Content-Security-Policy": "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' https://cdn.jsdelivr.net https://static.cloudflareinsights.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob: https://tile.openstreetmap.org https://*.supabase.co; connect-src 'self' data: https://*.supabase.co wss://*.supabase.co https://cdn.jsdelivr.net https://huggingface.co https://*.huggingface.co https://*.hf.co https://nominatim.openstreetmap.org https://cloudflareinsights.com; worker-src 'self' blob:; manifest-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
};

// v1.51 (B20261231165405): the site is deployed from the whole repository, so files that are only for the team (manual,
// compliance notes, database design, backup scripts, tests) would otherwise be downloadable. They answer 404 here.
// _routes.json sends exactly these paths to this function. Keep both lists in step (QA checks this).
export const PRIVATE_PATHS = /^\/(AGENTS\.md|README\.md|qa\.js|update-v[0-9.]+\.zip|compliance\/|supabase\/|scripts\/|tests\/)/i;

export async function onRequest({ request, next }) {
  if (PRIVATE_PATHS.test(decodeURIComponent(new URL(request.url).pathname))) {
    return new Response("Not found", { status: 404, headers: { ...SECURITY_HEADERS, "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
  }
  const res = await next();
  if (!(res.headers.get("content-type") || "").includes("text/html")) return res;
  const origin = new URL(request.url).origin;
  const out = new HTMLRewriter().on("meta[data-abs]", {
    element(el) { const v = el.getAttribute("content") || "/"; if (v.startsWith("/")) el.setAttribute("content", origin + v); el.removeAttribute("data-abs"); },
  }).transform(res);
  const withHeaders = new Response(out.body, out);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) if (!withHeaders.headers.has(k)) withHeaders.headers.set(k, v);
  return withHeaders;
}
