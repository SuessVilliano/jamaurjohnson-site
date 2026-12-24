import { NextResponse } from "next/server";
import { Resend } from "resend";
import { z } from "zod";
import { sendLeadEmail } from "@/lib/lead-email";
import { pushLeadToGhl } from "@/lib/ghl";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Source Code — early access. The film premieres publicly on January 15,
// 2027; the list watches it now at this hosted web encode (Vercel Blob —
// same store as /ai + /ev). The on-page reveal after signup is the
// guaranteed path; the email below is the best-effort copy they keep.
const WATCH_URL =
  "https://isdabfmmu8dk5dhw.public.blob.vercel-storage.com/landing/time-back/source-code-web-2026-12-23.mp4";
const FROM = process.env.RESEND_FROM ?? "JAMAUR Site <onboarding@resend.dev>";

const Schema = z.object({
  name: z.string().min(1).max(120),
  email: z.string().email().max(200),
  pageUrl: z.string().max(500).optional(),
});

/**
 * Email the early-access watch link to the lead. Best-effort: the on-page
 * reveal is the guaranteed delivery path, so a mail hiccup must never
 * fail the signup.
 */
async function sendAccessToLead(name: string, email: string) {
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    console.warn("[source-code-access] RESEND_API_KEY missing — skipping delivery email");
    return { delivered: false as const };
  }

  const text = [
    "You're on the list — so you don't wait for January 15.",
    "",
    "Watch SOURCE CODE now, before the premiere:",
    WATCH_URL,
    "",
    "Chapter 07 of TIME BACK. The chapter where he goes in, reads the code",
    "that was running him — and rewrites it. The public premiere lands",
    "January 15. You got it first because you asked.",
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
    subject: "Your early access — SOURCE CODE (before January 15)",
    text,
  });

  if (error) {
    console.error("[source-code-access] delivery email failed", error);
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

  // Notify Jamaur, sync the lead into GoHighLevel, and deliver the watch
  // link to the lead — in parallel. None of them may block the others.
  const [notify, ghl, delivery] = await Promise.all([
    sendLeadEmail({
      source: "source-code-access",
      name,
      email,
      message: "Joined the Source Code early-access list from /time-back.",
      pageUrl,
      userAgent,
    }),
    pushLeadToGhl({
      source: "source-code-access",
      email,
      name,
      message: "Source Code early access signup from /time-back.",
    }),
    sendAccessToLead(name, email),
  ]);

  if (!notify.ok) console.error("[source-code-access] lead notify failed", notify.error);
  if (!ghl.ok && !ghl.skipped) console.error("[source-code-access] GHL sync failed:", ghl.error);

  // The visitor always succeeds (questionnaire pattern) — the on-page
  // reveal delivers the watch link even if an email path is down.
  return NextResponse.json({
    ok: true,
    watchUrl: WATCH_URL,
    emailed: delivery.delivered,
  });
}
