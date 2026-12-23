import { NextResponse, type NextRequest } from "next/server";

const marker = "__Host-constat-www";
const cookie = "; Path=/; Max-Age=5; Secure; HttpOnly; SameSite=Lax";

// A browser with the former www -> apex 308 can replay it without contacting
// Cloudflare. On a rapid return, refresh just that URL before navigating again.
// Keep the request path, query and fragment out of the HTML and the cookie.
const retry = `<!doctype html><meta charset="utf-8"><title>ConStat</title>
<p>Opening ConStat… <a href="https://www.constat.in/">Continue</a></p>
<script>
const target = new URL(location.href);
target.host = "www.constat.in";
target.protocol = "https:";
document.querySelector("a").href = target.href;
fetch(target, { cache: "reload", mode: "no-cors", credentials: "omit" })
  .then(() => location.replace(target)).catch(() => {});
</script>`;

export async function canonicalRedirect(request: NextRequest) {
  if (request.headers.get("host") !== "constat.in") return null;
  const { pathname, search } = new URL(request.url);
  const destination = "https://www.constat.in" + pathname + search;
  const headers = new Headers({ "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" });
  // Never replay POSTs, API requests or single-use Auth callbacks.
  if (request.method === "GET" && request.headers.get("accept")?.includes("text/html") &&
      !pathname.startsWith("/api/") && !pathname.startsWith("/auth/")) {
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(pathname));
    const key = Array.from(new Uint8Array(hash, 0, 8), x => x.toString(16).padStart(2, "0")).join("");
    const state = request.cookies.get(marker)?.value;
    if (state === key || state === "retry-" + key) {
      headers.set("Content-Type", "text/html; charset=utf-8");
      headers.set("Set-Cookie", marker + "=retry-" + key + cookie);
      const html = state === key ? retry :
        '<!doctype html><title>ConStat</title><p>Reload this page after a few seconds or open <a href="https://www.constat.in/">ConStat</a> in a private window.</p>';
      return new NextResponse(html, { headers });
    }
    headers.set("Set-Cookie", marker + "=" + key + cookie);
  }
  return NextResponse.redirect(destination, { status: 307, headers });
}
