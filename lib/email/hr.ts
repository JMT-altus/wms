import "server-only";
import { Resend } from "resend";

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** A plain HR email. The body is text: it is escaped, never sent as markup. */
export async function sendHrEmail(args: { to: string; subject: string; text: string }): Promise<{ ok: true } | { ok: false; error: string }> {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM_EMAIL;
  if (!key || !from) return { ok: false, error: "Email is not set up (RESEND_API_KEY and RESEND_FROM_EMAIL)." };
  const { error } = await new Resend(key).emails.send({
    from,
    to: args.to,
    subject: args.subject.slice(0, 200),
    text: args.text,
    html: `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.6;white-space:pre-wrap">${escape(args.text)}</div>`,
  });
  return error ? { ok: false, error: error.message } : { ok: true };
}
