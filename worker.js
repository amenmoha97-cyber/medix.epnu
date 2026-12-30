export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/health") {
      if (request.method !== "GET") return new Response(null, { status: 405 });
      try {
        await env.DB.prepare("SELECT 1").first();
        return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
      } catch {
        return Response.json({ ok: false }, { status: 503 });
      }
    }
    if (url.pathname.startsWith("/api/")) return new Response("Not found", { status: 404 });
    return env.ASSETS.fetch(request);
  }
};
