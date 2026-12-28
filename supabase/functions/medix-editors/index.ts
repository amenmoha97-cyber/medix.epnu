import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-supabase-api-version",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return reply(405, { error: "Use POST." });

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const bearer = request.headers.get("Authorization") || "";
  const token = bearer.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!url || !anonKey || !serviceKey) return reply(500, { error: "Editor service is not configured." });
  if (!token) return reply(401, { error: "Sign in as the site owner first." });

  const caller = createClient(url, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await caller.auth.getUser(token);
  if (authError || !authData.user) return reply(401, { error: "The current session is invalid." });
  const { data: isOwner, error: ownerError } = await caller.rpc("nova_is_super_admin");
  if (ownerError || isOwner !== true) return reply(403, { error: "Only the site owner can manage editors." });

  const service = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    const body = await request.json();
    const action = String(body.action || "");
    const allBlocks = ["B2", "B3", "B4", "B5"];
    const allCategories = ["Lectures","Prelabs","Book","Records","Summary","Prelab Summary","Mind Maps","Lecture Records","Prelab Records","From Doctor","Past Exams","Question Bank"];
    const allPermissions = ["create","edit","replace","publish","reorder","delete"];
    const validateSelection = (value: unknown, allowed: string[], label: string): string[] => {
      if (!Array.isArray(value) || value.some(item => typeof item !== "string" || !allowed.includes(item))) {
        throw new Error("Invalid " + label + " selection.");
      }
      return [...new Set(value)];
    };
    const { data: subjectRows, error: subjectError } = await service
      .from("nova_content_files").select("subject_name").not("subject_name", "is", null);
    if (subjectError) throw subjectError;
    const availableSubjects = [...new Set((subjectRows || [])
      .map((row) => String(row.subject_name || "").trim())
      .filter(Boolean))].sort((a, b) => a.localeCompare(b));
    const validateSubjects = (value: unknown): string[] => {
      if (!Array.isArray(value)) throw new Error("Choose at least one permitted subject.");
      const selected = [...new Set(value.map((item) => String(item).trim()).filter(Boolean))];
      if (selected.some((item) => !availableSubjects.includes(item))) {
        throw new Error("One or more selected subjects are not in the available subject list.");
      }
      return selected;
    };

    if (action === "list") {
      const { data, error } = await service.from("medix_editors").select("user_id,display_name,assigned_blocks,assigned_subjects,assigned_categories,editor_permissions,is_active,created_at,updated_at").order("created_at", { ascending: false });
      if (error) throw error;
      const editors = await Promise.all((data || []).map(async (editor) => {
        const { data: authUser } = await service.auth.admin.getUserById(editor.user_id);
        return { ...editor, assigned_blocks: editor.assigned_blocks || [], assigned_subjects: editor.assigned_subjects || [], email: authUser.user?.email || "" };
      }));
      return reply(200, { editors, subjects: availableSubjects, blocks: allBlocks, categories: allCategories, permissions: allPermissions });
    }

    if (action === "create") {
      const name = String(body.name || "").trim().slice(0, 100);
      const email = String(body.email || "").trim().toLowerCase();
      const assignedSubjects = validateSubjects(body.assigned_subjects);
      const assignedBlocks = validateSelection(body.assigned_blocks ?? allBlocks, allBlocks, "block");
      const assignedCategories = validateSelection(body.assigned_categories ?? allCategories, allCategories, "category");
      const editorPermissions = validateSelection(body.editor_permissions ?? allPermissions, allPermissions, "permission");
      if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return reply(400, { error: "Enter the editor name and a valid email." });
      }
      const password = `${crypto.randomUUID()}aA7!`;
      const { data: created, error: createError } = await service.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { full_name: name, medix_role: "editor" },
      });
      if (createError || !created.user) throw createError || new Error("Could not create the login account.");
      const { error: profileError } = await service.from("medix_editors").insert({
        user_id: created.user.id,
        display_name: name,
        assigned_blocks: assignedBlocks,
        assigned_subjects: assignedSubjects,
        assigned_categories: assignedCategories,
        editor_permissions: editorPermissions,
        is_active: true,
        created_by: authData.user.id,
      });
      if (profileError) {
        await service.auth.admin.deleteUser(created.user.id);
        throw profileError;
      }
      return reply(200, { editor: { user_id: created.user.id, display_name: name, email, assigned_blocks: assignedBlocks, assigned_subjects: assignedSubjects, assigned_categories: assignedCategories, editor_permissions: editorPermissions, is_active: true }, initial_password: password });
    }

    const userId = String(body.user_id || "");
    if (!/^[0-9a-f-]{36}$/i.test(userId)) return reply(400, { error: "A valid editor account is required." });
    const { data: existing, error: lookupError } = await service.from("medix_editors").select("user_id,assigned_blocks,assigned_categories,editor_permissions").eq("user_id", userId).maybeSingle();
    if (lookupError) throw lookupError;
    if (!existing) return reply(404, { error: "Editor account not found." });

    if (action === "update") {
      const name = String(body.name || "").trim().slice(0, 100);
      const assignedSubjects = validateSubjects(body.assigned_subjects);
      const assignedBlocks = validateSelection(body.assigned_blocks ?? existing.assigned_blocks, allBlocks, "block");
      const assignedCategories = validateSelection(body.assigned_categories ?? existing.assigned_categories, allCategories, "category");
      const editorPermissions = validateSelection(body.editor_permissions ?? existing.editor_permissions, allPermissions, "permission");
      if (name.length < 2) {
        return reply(400, { error: "Enter the editor name." });
      }
      const { error } = await service.from("medix_editors").update({ display_name: name, assigned_blocks: assignedBlocks, assigned_subjects: assignedSubjects, assigned_categories: assignedCategories, editor_permissions: editorPermissions, updated_at: new Date().toISOString() }).eq("user_id", userId);
      if (error) throw error;
      const { error: metadataError } = await service.auth.admin.updateUserById(userId, { user_metadata: { full_name: name, medix_role: "editor" } });
      if (metadataError) throw metadataError;
      return reply(200, { ok: true });
    }

    if (action === "set_active") {
      const { error } = await service.from("medix_editors").update({ is_active: body.is_active === true, updated_at: new Date().toISOString() }).eq("user_id", userId);
      if (error) throw error;
      return reply(200, { ok: true });
    }

    if (action === "delete") {
      const { error } = await service.auth.admin.deleteUser(userId);
      if (error) throw error;
      return reply(200, { ok: true });
    }

    return reply(400, { error: "Unknown editor action." });
  } catch (error) {
    console.error("medix-editors:", error);
    return reply(400, { error: error instanceof Error ? error.message : "Editor management failed." });
  }
});
