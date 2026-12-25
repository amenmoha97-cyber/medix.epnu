import { createClient } from "npm:@supabase/supabase-js@2";

const url = Deno.env.get("SUPABASE_URL")!;
const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const folder = Deno.env.get("GOOGLE_DRIVE_FOLDER_ID")!;
const secret = Deno.env.get("DOWNLOAD_SIGNING_SECRET") || "";
const account = JSON.parse(Deno.env.get("GOOGLE_SERVICE_ACCOUNT_JSON") || "{}");
const admin = createClient(url, service, { auth: { persistSession: false } });
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, range, x-supabase-api-version, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
  "Access-Control-Allow-Methods": "GET, HEAD, POST, OPTIONS",
  "Access-Control-Expose-Headers": "Accept-Ranges, Content-Range, Content-Length",
};
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), {
  status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const bytes = (s: string) => new TextEncoder().encode(s);
function b64(data: Uint8Array) {
  let s = "";
  for (const b of data) s += String.fromCharCode(b);
  return btoa(s).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
function unb64(s: string) {
  s = s.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(s + "=".repeat((4 - s.length % 4) % 4)), c => c.charCodeAt(0));
}
async function ticketKey() {
  if (secret.length < 32) throw new Error("Missing signing secret");
  return await crypto.subtle.importKey("raw", bytes(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}
async function sign(payload: object) {
  const body = b64(bytes(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign("HMAC", await ticketKey(), bytes(body));
  return body + "." + b64(new Uint8Array(sig));
}
async function verify(token: string) {
  const [body, sig, extra] = token.split(".");
  if (!body || !sig || extra || !(await crypto.subtle.verify("HMAC", await ticketKey(), unb64(sig), bytes(body)))) throw new Error("Invalid ticket");
  const value = JSON.parse(new TextDecoder().decode(unb64(body)));
  if (!Number.isFinite(value.exp) || value.exp < Date.now() / 1000) throw new Error("Expired ticket");
  return value;
}
let cached = { token: "", until: 0 };
async function googleToken() {
  if (cached.token && cached.until > Date.now() + 60000) return cached.token;
  if (!account.client_email || !account.private_key) throw new Error("Drive service account missing");
  const pem = String(account.private_key).replace(/\\n/g, "\n").replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, "");
  const key = await crypto.subtle.importKey("pkcs8", unb64(pem), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const now = Math.floor(Date.now() / 1000);
  const payload = b64(bytes(JSON.stringify({ alg: "RS256", typ: "JWT" }))) + "." +
    b64(bytes(JSON.stringify({ iss: account.client_email, scope: "https://www.googleapis.com/auth/drive.readonly",
      aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 })));
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, bytes(payload));
  const result = await fetch("https://oauth2.googleapis.com/token", { method: "POST",
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: payload + "." + b64(new Uint8Array(sig)) }) });
  const data = await result.json();
  if (!result.ok || !data.access_token) throw new Error("Drive authorization failed");
  cached = { token: data.access_token, until: Date.now() + Number(data.expires_in || 3600) * 1000 };
  return cached.token;
}
async function available(rowId: string) {
  const { data: row, error } = await admin.from("nova_content_files")
    .select("id,title,academic_year,academic_term,block_code,category,storage_path,is_visible,publish_at").eq("id", rowId).eq("is_visible", true).maybeSingle();
  if (error || !row || (row.publish_at && new Date(row.publish_at).getTime() > Date.now()) || !["Records", "Lecture Records", "Prelab Records"].includes(row.category) || !/^gdrive:[A-Za-z0-9_-]{10,200}$/.test(row.storage_path || "")) throw new Error("Recording unavailable");
  const { data: block, error: blockError } = await admin.from("nova_content_blocks")
    .select("is_visible,is_locked").eq("academic_year", row.academic_year)
    .eq("academic_term", row.academic_term).eq("block_code", row.block_code).maybeSingle();
  if (blockError || !block?.is_visible || block.is_locked) throw new Error("Block unavailable");
  return row;
}
async function fileInfo(id: string, token: string) {
  if (!folder) throw new Error("Drive folder missing");
  const result = await fetch("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(id) +
    "?fields=id,name,mimeType,size,parents,trashed&supportsAllDrives=true", { headers: { Authorization: "Bearer " + token } });
  const info = await result.json();
  if (!result.ok || info.trashed || !info.parents?.includes(folder) || !/^audio\//i.test(info.mimeType || "")) throw new Error("Audio unavailable in configured folder");
  return info;
}
Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    if (req.method === "POST") {
      const bearer = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
      if (!bearer) return json({ error: "Login required" }, 401);
      const client = createClient(url, anon, { global: { headers: { Authorization: "Bearer " + bearer } }, auth: { persistSession: false } });
      const { data: user, error: authError } = await client.auth.getUser(bearer);
      const { data: access, error: accessError } = await client.rpc("nova_my_access");
      if (authError || !user.user || accessError || access?.status !== "approved") return json({ error: "Access denied" }, 403);
      const body = await req.json();
      let row;
      if (typeof body.fileId === "string") {
        const {data: permitted, error} = await client.from("nova_content_files").select("id")
          .eq("id",body.fileId).maybeSingle();
        if (error || !permitted) return json({error:"Recording unavailable"},403);
        row = await available(permitted.id);
      }
      else if (typeof body.driveId === "string" && /^[A-Za-z0-9_-]{10,200}$/.test(body.driveId)) {
        const year=Number(body.academic_year), term=Number(body.academic_term);
        if (![1,2,3,4,5].includes(year) || ![1,2].includes(term)) return json({error:"Academic scope required"},400);
        const { data: matches, error } = await client.from("nova_content_files").select("id")
          .eq("academic_year",year).eq("academic_term",term)
          .eq("storage_path", "gdrive:" + body.driveId).eq("is_visible", true).limit(100);
        if (error) throw error;
        for (const match of matches || []) {
          try { row = await available(match.id); break; } catch { /* Try another visible block. */ }
        }
      }
      if (!row) return json({ error: "Recording unavailable" }, 403);
      await fileInfo(row.storage_path.slice(7), await googleToken());
      const token = await sign({ rowId: row.id, path: row.storage_path, exp: Math.floor(Date.now() / 1000) + 3600 });
      return json({ url: url + "/functions/v1/medix-drive-stream?token=" + encodeURIComponent(token) });
    }
    if (req.method !== "GET" && req.method !== "HEAD") return json({ error: "Method not allowed" }, 405);
    const ticket = await verify(new URL(req.url).searchParams.get("token") || "");
    const row = await available(ticket.rowId);
    if (row.storage_path !== ticket.path) throw new Error("Recording changed");
    const token = await googleToken();
    const id = row.storage_path.slice(7);
    const info = await fileInfo(id, token);
    const headers: Record<string, string> = { Authorization: "Bearer " + token };
    const range = req.headers.get("Range");
    if (range) {
      if (!/^bytes=\d*-\d*$/.test(range)) return json({ error: "Invalid range" }, 416);
      headers.Range = range;
    }
    const upstream = await fetch("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(id) + "?alt=media&supportsAllDrives=true", { headers });
    const output = new Headers({ ...cors, "Content-Type": info.mimeType, "Accept-Ranges": "bytes", "Cache-Control": "private, no-store" });
    if (new URL(req.url).searchParams.get("download") === "1") {
      const name = String(info.name || row.title || "recording").replace(/[\r\n]/g, "");
      output.set("Content-Disposition", "attachment; filename*=UTF-8''" + encodeURIComponent(name));
    }
    for (const name of ["Content-Length", "Content-Range"]) {
      const value = upstream.headers.get(name);
      if (value) output.set(name, value);
    }
    if (upstream.status === 416) return new Response(null, { status: 416, headers: output });
    if (!upstream.ok) throw new Error("Drive stream failed");
    if (req.method === "HEAD") { await upstream.body?.cancel(); return new Response(null, { status: upstream.status, headers: output }); }
    return new Response(upstream.body, { status: upstream.status, headers: output });
  } catch (error) {
    console.error("MEDIX Drive stream:", error instanceof Error ? error.message : "failed");
    return json({ error: "Recording unavailable" }, 403);
  }
});
