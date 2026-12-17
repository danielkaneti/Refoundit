// ============================================================
// Signed-document notification via Resend (https://resend.com).
//   RESEND_API_KEY — secret
//   MAIL_FROM      — var, on a domain verified in Resend
//   NOTIFY_EMAIL   — var, where signed PDFs are delivered
// ============================================================
import { bytesToBase64 } from './crypto.js';

const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

const safeFilename = (value) => value.replace(/[\\/:*?"<>|]+/g, '').trim() || 'document';

export function signedFilename(meta) {
  return `${safeFilename(`${meta.templateName} - ${meta.clientName}`)}.pdf`;
}

export async function sendSignedPdfEmail(env, meta, pdfBytes) {
  const missing = ['RESEND_API_KEY', 'MAIL_FROM', 'NOTIFY_EMAIL'].filter((name) => !env[name]);
  if (missing.length) throw new Error(`חסרה הגדרה בשרת: ${missing.join(', ')}`);

  const signedAt = new Date(meta.signedAt).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem' });
  const html = `
    <div dir="rtl" style="font-family:Arial,sans-serif;font-size:15px;color:#0A1628">
      <h2 style="margin:0 0 12px">מסמך נחתם ✔</h2>
      <p><strong>לקוח:</strong> ${escapeHtml(meta.clientName)}</p>
      <p><strong>מסמך:</strong> ${escapeHtml(meta.templateName)}</p>
      <p><strong>נחתם בתאריך:</strong> ${escapeHtml(signedAt)}</p>
      <p>המסמך החתום מצורף כקובץ PDF.</p>
    </div>`;

  await sendEmail(env, {
    to: env.NOTIFY_EMAIL,
    subject: `מסמך נחתם: ${meta.clientName} – ${meta.templateName}`,
    html,
    attachments: [{ filename: signedFilename(meta), content: bytesToBase64(pdfBytes) }],
  });
}

export const isEmailConfigured = (env) => Boolean(env.RESEND_API_KEY && env.MAIL_FROM);

/**
 * Generic send through Resend. Throws on failure; the message is Resend's own
 * explanation (no email content). Returns Resend's message id.
 */
export async function sendEmail(env, { to, subject, html, text, attachments, replyTo }) {
  const missing = ['RESEND_API_KEY', 'MAIL_FROM'].filter((name) => !env[name]);
  if (missing.length) throw new Error(`חסרה הגדרה בשרת: ${missing.join(', ')}`);

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: env.MAIL_FROM,
      to: [to],
      subject,
      html,
      ...(text && { text }),
      ...(replyTo && { reply_to: replyTo }),
      ...(attachments && { attachments }),
    }),
  });

  if (!response.ok) throw new Error(`Resend ${response.status}: ${await resendErrorMessage(response)}`);
  try {
    return (await response.json()).id ?? null;
  } catch {
    return null;
  }
}

/** Plain-text customer message → RTL HTML email (escaped, line breaks kept). */
export function textToRtlHtml(text) {
  const body = escapeHtml(text).replace(/\r?\n/g, '<br>');
  return `<div dir="rtl" style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6;color:#0A1628;text-align:right">${body}</div>`;
}

/** Resend's own explanation (e.g. "domain is not verified") — contains no document data. */
async function resendErrorMessage(response) {
  try {
    const body = await response.json();
    return String(body.message || body.name || 'unknown error').slice(0, 300);
  } catch {
    return 'unknown error';
  }
}
