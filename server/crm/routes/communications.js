// Customer communication. WhatsApp is manual only: we build a wa.me link and the owner
// sends it from their own WhatsApp, then logs it here. No WhatsApp/Meta API is used.
import { COMMUNICATION_CHANNELS, MESSAGE_CATEGORIES } from '../../../shared/crm/constants.js';
import { addDays, formatILS, todayKey, whatsAppLink } from '../../../shared/crm/format.js';
import { summarizePayment } from '../../../shared/crm/payments.js';
import { bulletList, firstName, renderTemplate } from '../../../shared/crm/templates.js';
import { communicationSpec, emailSendSpec, validate } from '../../../shared/crm/validate.js';
import { sendEmail, textToRtlHtml } from '../../email.js';
import { json } from '../../http.js';
import { getJson, keys } from '../../storage.js';
import { missingDocuments } from '../cases.js';
import { HttpError, mustGet, nowIso, uuid } from '../db.js';
import { activityStmts, auditStmt, logIntegration } from '../events.js';

const invalid = (errors) => new HttpError(Object.values(errors)[0], 400, { fields: errors });

/** Values for {{placeholders}}, from the customer (or lead), case and payment request. */
export async function templateVars(ctx, { customer_id, lead_id, case_id, payment_request_id }) {
  const { db, env } = ctx;
  const vars = {};
  const person = customer_id
    ? await mustGet(db, 'customers', customer_id, 'הלקוח')
    : lead_id
      ? await mustGet(db, 'leads', lead_id, 'הליד')
      : null;
  if (person) Object.assign(vars, { customer_name: person.full_name, first_name: firstName(person.full_name) });

  if (case_id) {
    const item = await db.first(
      `SELECT k.tax_year, t.name AS case_type, s.label AS case_status FROM cases k
       JOIN case_types t ON t.id = k.case_type_id JOIN case_statuses s ON s.key = k.status WHERE k.id = ?`,
      case_id
    );
    if (item) {
      Object.assign(vars, { case_type: item.case_type, tax_year: item.tax_year ?? '', case_status: item.case_status });
      vars.missing_documents = bulletList(await missingDocuments(db, case_id));
    }
  }
  if (payment_request_id) {
    const request = await mustGet(db, 'payment_requests', payment_request_id, 'דרישת התשלום');
    const transactions = await db.all('SELECT amount_agorot FROM payment_transactions WHERE payment_request_id = ?', request.id);
    const summary = summarizePayment(request, transactions);
    Object.assign(vars, {
      amount: formatILS(summary.requested),
      remaining_amount: formatILS(summary.remaining),
      payment_description: request.description,
    });
  }
  const office = env.DOCS_BUCKET ? (await getJson(env.DOCS_BUCKET, keys.officeSettings))?.data : null;
  Object.assign(vars, { office_name: office?.officeName || 'REFOUNDIT', office_phone: office?.phone || '' });
  return { vars, person };
}

const COMM_SELECT = `
  SELECT m.*, cu.full_name AS customer_name, l.full_name AS lead_name
  FROM communications m LEFT JOIN customers cu ON cu.id = m.customer_id LEFT JOIN leads l ON l.id = m.lead_id`;

async function deliverEmail(ctx, comm) {
  const { db, env } = ctx;
  const started = Date.now();
  await db.run(`UPDATE communications SET status = 'sending', attempts = attempts + 1, updated_at = ? WHERE id = ?`, nowIso(), comm.id);
  try {
    const providerId = await sendEmail(env, { to: comm.to_address, subject: comm.subject, html: textToRtlHtml(comm.body), text: comm.body });
    await db.batch([
      db.stmt(`UPDATE communications SET status = 'sent', provider_id = ?, error = NULL, updated_at = ? WHERE id = ?`, providerId, nowIso(), comm.id),
      ...activityStmts(db, {
        customer_id: comm.customer_id, case_id: comm.case_id, entity_type: 'communication', entity_id: comm.id,
        type: 'email.sent', summary: `נשלח מייל: ${comm.subject}`,
      }),
    ]);
    await logIntegration(db, { provider: 'resend', operation: 'send_email', entity_id: comm.id, ok: true, started });
  } catch (err) {
    const message = String(err?.message ?? 'שליחה נכשלה').slice(0, 300);
    await db.batch([
      db.stmt(`UPDATE communications SET status = 'failed', error = ?, updated_at = ? WHERE id = ?`, message, nowIso(), comm.id),
      ...activityStmts(db, {
        customer_id: comm.customer_id, case_id: comm.case_id, entity_type: 'communication', entity_id: comm.id,
        type: 'email.failed', summary: `שליחת מייל נכשלה: ${comm.subject}`,
      }),
    ]);
    await logIntegration(db, { provider: 'resend', operation: 'send_email', entity_id: comm.id, ok: false, error: message, started });
  }
  return db.first(`${COMM_SELECT} WHERE m.id = ?`, comm.id);
}

export function register(r) {
  r.get('communications', ({ db, query }) => {
    const where = [];
    const params = [];
    for (const key of ['customer_id', 'lead_id', 'case_id', 'channel']) {
      const v = query.get(key);
      if (v) {
        where.push(`m.${key} = ?`);
        params.push(v);
      }
    }
    return db.all(`${COMM_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY m.created_at DESC LIMIT 300`, ...params);
  });

  /** Renders a template for a customer/lead/case → text (+ wa.me link). Nothing is sent. */
  r.post('messages/preview', async (ctx) => {
    const { db } = ctx;
    const body = await ctx.body();
    const { value, errors } = validate(
      {
        template_id: communicationSpec.template_id, customer_id: communicationSpec.customer_id,
        lead_id: communicationSpec.lead_id, case_id: communicationSpec.case_id,
        payment_request_id: communicationSpec.template_id, // same rule: optional UUID
      },
      body
    );
    if (errors) throw invalid(errors);
    if (!value.customer_id && !value.lead_id) throw new HttpError('יש לבחור לקוח או ליד');
    const template = value.template_id ? await mustGet(db, 'message_templates', value.template_id, 'התבנית') : null;
    const { vars, person } = await templateVars(ctx, value);
    const rendered = renderTemplate(template?.body ?? '', vars);
    const subject = renderTemplate(template?.subject ?? '', vars);
    return {
      text: rendered.text,
      subject: subject.text,
      missing: [...new Set([...rendered.missing, ...subject.missing])],
      category: template?.category ?? 'general',
      whatsapp_url: whatsAppLink(person?.phone ?? '', rendered.text),
      has_phone: Boolean(whatsAppLink(person?.phone ?? '')),
      email: person?.email ?? '',
    };
  });

  /**
   * Manually record a message the owner sent (WhatsApp / call / meeting / note).
   * Optional follow_up_days creates a follow-up task.
   */
  r.post('communications', async (ctx) => {
    const { db } = ctx;
    const { value, errors } = validate(communicationSpec, await ctx.body());
    if (errors) throw invalid(errors);
    if (value.channel === 'email') throw new HttpError('מיילים נשלחים דרך "שליחת מייל"');
    if (!value.customer_id && !value.lead_id) throw new HttpError('יש לבחור לקוח או ליד');
    if (value.customer_id) await mustGet(db, 'customers', value.customer_id, 'הלקוח');
    if (value.lead_id) await mustGet(db, 'leads', value.lead_id, 'הליד');
    if (value.case_id) await mustGet(db, 'cases', value.case_id, 'התיק');

    const id = uuid();
    const now = nowIso();
    const statements = [
      db.stmt(
        `INSERT INTO communications (id, customer_id, lead_id, case_id, channel, category, template_id, body, note, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'logged', ?, ?)`,
        id, value.customer_id, value.lead_id, value.case_id, value.channel, value.category, value.template_id,
        value.body, value.note, now, now
      ),
      ...activityStmts(db, {
        customer_id: value.customer_id, lead_id: value.lead_id, case_id: value.case_id, entity_type: 'communication', entity_id: id,
        type: `communication.${value.channel}`,
        summary: `${COMMUNICATION_CHANNELS[value.channel]}: ${MESSAGE_CATEGORIES[value.category]}${value.note ? `, ${value.note}` : ''}`,
      }),
    ];
    if (value.follow_up_days) {
      const taskId = uuid();
      statements.push(
        db.stmt(
          `INSERT INTO tasks (id, title, customer_id, case_id, lead_id, due_date, priority, status, source, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 'normal', 'open', 'manual', ?, ?)`,
          taskId, `מעקב: ${MESSAGE_CATEGORIES[value.category]} (${COMMUNICATION_CHANNELS[value.channel]})`,
          value.customer_id, value.case_id, value.lead_id, addDays(todayKey(), value.follow_up_days), now, now
        )
      );
    }
    if (value.lead_id && !value.customer_id) {
      statements.push(db.stmt(`UPDATE leads SET status = CASE WHEN status = 'new' THEN 'contacted' ELSE status END, updated_at = ? WHERE id = ?`, now, value.lead_id));
    }
    await db.batch(statements);
    return json(await db.first(`${COMM_SELECT} WHERE m.id = ?`, id), 201);
  });

  r.post('emails', async (ctx) => {
    const { db } = ctx;
    const { value, errors } = validate(emailSendSpec, await ctx.body());
    if (errors) throw invalid(errors);
    const customer = await mustGet(db, 'customers', value.customer_id, 'הלקוח');
    if (!customer.email) throw new HttpError('ללקוח אין כתובת מייל');
    if (value.case_id) await mustGet(db, 'cases', value.case_id, 'התיק');
    const id = uuid();
    const now = nowIso();
    await db.batch([
      db.stmt(
        `INSERT INTO communications (id, customer_id, case_id, channel, category, template_id, to_address, subject, body, status, created_at, updated_at)
         VALUES (?, ?, ?, 'email', ?, ?, ?, ?, ?, 'sending', ?, ?)`,
        id, customer.id, value.case_id, value.category, value.template_id, customer.email, value.subject, value.body, now, now
      ),
      auditStmt(ctx, 'email.send', 'communication', id),
    ]);
    return json(await deliverEmail(ctx, await mustGet(db, 'communications', id)), 201);
  });

  r.post('communications/:id/retry', async (ctx) => {
    const comm = await mustGet(ctx.db, 'communications', ctx.params.id, 'ההודעה');
    if (comm.channel !== 'email' || comm.status !== 'failed') throw new HttpError('אפשר לנסות שוב רק מייל שנכשל');
    return deliverEmail(ctx, comm);
  });

  r.delete('communications/:id', async (ctx) => {
    const comm = await mustGet(ctx.db, 'communications', ctx.params.id, 'ההודעה');
    if (comm.channel === 'email') throw new HttpError('לא ניתן למחוק תיעוד של מייל שנשלח');
    await ctx.db.run('DELETE FROM communications WHERE id = ?', comm.id);
    return { ok: true };
  });
}
