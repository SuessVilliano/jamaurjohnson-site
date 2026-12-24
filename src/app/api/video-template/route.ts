import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { Resend } from "resend";
import { z } from "zod";
import { sendLeadEmail } from "@/lib/lead-email";
import { pushLeadToGhl } from "@/lib/ghl";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DOWNLOAD_PATH = "/downloads/music-video-template.pdf";
const DOWNLOAD_URL = `https://jamaurjohnson.com${DOWNLOAD_PATH}`;
const FROM = process.env.RESEND_FROM ?? "JAMAUR Site <onboarding@resend.dev>";

const Schema = z.object({
  name: z.string().min(1).max(120),
  email: z.string().email().max(200),
  pageUrl: z.string().max(500).optional(),
});

/**
 * Email the template to the lead (the branded PDF attached, plus the
 * download link). Best-effort: the on-page download is the guaranteed
 * delivery path, so a mail hiccup must never fail the signup.
 */
async function sendTemplateToLead(name: string, email: string) {
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    console.warn("[video-template] RESEND_API_KEY missing — skipping delivery email");
    return { delivered: false as const };
  }

  let attachments: { filename: string; content: Buffer }[] | undefined;
  try {
    const file = await readFile(
      path.join(process.cwd(), "public", "downloads", "music-video-template.pdf"),
    );
    attachments = [{ filename: "META-SV-Music-Video-Template.pdf", content: file }];
  } catch (err) {
    console.error("[video-template] template file read failed, sending link only", err);
  }

  const text = [
    "Here's the Music Video Template — the full system I use to build videos",
    "like Manual Mode with Muse Video 2.",
    "",
    "It's attached to this email as a PDF. You can also grab it here:",
    DOWNLOAD_URL,
    "",
    "Start with the Character-Lock Worksheet (Section 4). Fill it in, paste the",
    "Master Prompt into a fresh Muse chat, and attach your reference photos",
    "and your finished song.",
    "",
    "Storyboard before you spend a single generation. That's the rule that",
    "saves your credits — and your video.",
    "",
    "New to Muse? Join at muse.ai/join and redeem code 15UB1Q within 48",
    "hours — we both get 1 billion tokens. Enter it in Settings right after",
    "you join; the window is only open for those first 48 hours.",
    "",
    "And you don't have to build alone. Connect with me on the Muse",
    "Network — I'm META SV. If I'm available, I can help you get your",
    "first video built. No pitch. Just an open door.",
    "",
    "— Jamaur",
    "META SV · TIME BACK",
  ].join("\n");

  const resend = new Resend(key);
  const { error } = await resend.emails.send({
    from: FROM,
    to: email,
    replyTo: "suessvilliano@gmail.com",
    subject: "Your Music Video Template — META SV",
    text,
    attachments,
  });

  if (error) {
    console.error("[video-template] delivery email failed", error);
    return { delivered: false as const };
  }
  return { delivered: true as const };
}

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = Schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: "Validation failed", issues: parsed.error.issues },
      { status: 400 },
    );
  }

  const { name, email, pageUrl } = parsed.data;
  const userAgent = req.headers.get("user-agent") ?? undefined;

  // Notify Jamaur, sync the lead into GoHighLevel, and deliver the template
  // to the lead — in parallel. None of them may block the others.
  const [notify, ghl, delivery] = await Promise.all([
    sendLeadEmail({
      source: "video-template",
      name,
      email,
      message: "Requested the free Music Video Template from /video-template.",
      pageUrl,
      userAgent,
    }),
    pushLeadToGhl({
      source: "video-template",
      email,
      name,
      message: "Free Music Video Template download from /video-template.",
    }),
    sendTemplateToLead(name, email),
  ]);

  if (!notify.ok) console.error("[video-template] lead notify failed", notify.error);
  if (!ghl.ok && !ghl.skipped) console.error("[video-template] GHL sync failed:", ghl.error);

  // The visitor always succeeds (questionnaire pattern) — the on-page
  // download delivers the template even if an email path is down.
  return NextResponse.json({
    ok: true,
    downloadUrl: DOWNLOAD_PATH,
    emailed: delivery.delivered,
  });
}
