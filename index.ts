import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return new Response(JSON.stringify({ error: "Method not allowed" }), { status: 405, headers: { ...cors, "Content-Type": "application/json" } });
  try {
    const { suggestionId } = await req.json();
    if (typeof suggestionId !== "string" || !/^[0-9a-f-]{36}$/i.test(suggestionId)) throw new Error("Invalid suggestion id");
    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: post, error: readError } = await supabase.from("anime_forum_posts").select("id,title,body,author,created_at,email_sent_at").eq("id", suggestionId).single();
    if (readError || !post) throw new Error("Suggestion not found");
    if (post.email_sent_at) return new Response(JSON.stringify({ emailSent: true, alreadySent: true }), { headers: { ...cors, "Content-Type": "application/json" } });
    const apiKey = Deno.env.get("RESEND_API_KEY");
    const to = Deno.env.get("SUGGESTION_TO_EMAIL") || "segarr1511@gmail.com";
    const from = Deno.env.get("SUGGESTION_FROM_EMAIL");
    if (!apiKey || !from) throw new Error("Email provider secrets are not configured");
    const safe = (value: string) => value.replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));
    const response = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" }, body: JSON.stringify({ from, to: [to], subject: `Anime Finder suggestion: ${post.title}`, html: `<h2>${safe(post.title)}</h2><p><strong>From:</strong> ${safe(post.author || "Guest")}</p><p><strong>Submitted:</strong> ${safe(post.created_at)}</p><hr><p style="white-space:pre-wrap">${safe(post.body)}</p>` }) });
    if (!response.ok) throw new Error(`Email provider returned ${response.status}`);
    const { error: updateError } = await supabase.from("anime_forum_posts").update({ email_sent_at: new Date().toISOString() }).eq("id", suggestionId);
    if (updateError) throw updateError;
    return new Response(JSON.stringify({ emailSent: true }), { headers: { ...cors, "Content-Type": "application/json" } });
  } catch (error) {
    console.error(error);
    return new Response(JSON.stringify({ emailSent: false, error: "Could not deliver suggestion email" }), { status: 400, headers: { ...cors, "Content-Type": "application/json" } });
  }
});
