import { parseRule } from '../../../shared/crm/automation.js';
import { caseStatusSpec, caseTypeSpec, messageTemplateSpec, requirementSpec, validate } from '../../../shared/crm/validate.js';
import { isEmailConfigured } from '../../email.js';
import { json } from '../../http.js';
import { HttpError, likePattern, mustGet, nowIso, parseJson, uuid } from '../db.js';
import { audit } from '../events.js';
import { providerInfo } from '../receipts/providers.js';

const invalid = (errors) => new HttpError(Object.values(errors)[0], 400, { fields: errors });
const serializeRule = (r) => ({ ...r, active: Boolean(r.active), conditions: parseJson(r.conditions, []), actions: parseJson(r.actions, []) });

export function register(r) {
  /** Everything the CRM UI needs for dropdowns and labels, in one call. */
  r.get('config', async ({ db, env }) => {
    const [caseTypes, statuses, requirements, templates] = await Promise.all([
      db.all('SELECT * FROM case_types ORDER BY sort_order, name'),
      db.all('SELECT * FROM case_statuses ORDER BY sort_order'),
      db.all('SELECT * FROM document_requirements ORDER BY sort_order, created_at'),
      db.all('SELECT * FROM message_templates ORDER BY channel, category, name'),
    ]);
    return {
      caseTypes: caseTypes.map((t) => ({ ...t, requirements: requirements.filter((q) => q.case_type_id === t.id) })),
      statuses,
      templates,
      receiptProvider: providerInfo(env),
      emailConfigured: isEmailConfigured(env),
    };
  });

  // ----- case types -----
  r.post('case-types', async (ctx) => {
    const { value, errors } = validate(caseTypeSpec, await ctx.body());
    if (errors) throw invalid(errors);
    if (await ctx.db.first('SELECT 1 AS x FROM case_types WHERE key = ?', value.key)) throw new HttpError('מזהה סוג התיק כבר קיים', 409);
    const id = uuid();
    await ctx.db.run(
      'INSERT INTO case_types (id, key, name, description, active, sort_order, created_at) VALUES (?, ?, ?, ?, ?, 100, ?)',
      id, value.key, value.name, value.description, value.active === false ? 0 : 1, nowIso()
    );
    await audit(ctx, 'settings.case_type.create', 'case_type', id);
    return json(await mustGet(ctx.db, 'case_types', id), 201);
  });

  r.patch('case-types/:id', async (ctx) => {
    const type = await mustGet(ctx.db, 'case_types', ctx.params.id, 'סוג התיק');
    const { value, errors } = validate(
      { name: caseTypeSpec.name, description: caseTypeSpec.description, active: caseTypeSpec.active },
      await ctx.body(), { partial: true }
    );
    if (errors) throw invalid(errors);
    const next = { ...type, ...value, active: 'active' in value ? (value.active ? 1 : 0) : type.active };
    await ctx.db.run('UPDATE case_types SET name = ?, description = ?, active = ? WHERE id = ?', next.name, next.description, next.active, type.id);
    await audit(ctx, 'settings.case_type.update', 'case_type', type.id);
    return mustGet(ctx.db, 'case_types', type.id);
  });

  // ----- document checklist -----
  r.post('requirements', async (ctx) => {
    const { value, errors } = validate(requirementSpec, await ctx.body());
    if (errors) throw invalid(errors);
    await mustGet(ctx.db, 'case_types', value.case_type_id, 'סוג התיק');
    const id = uuid();
    await ctx.db.run(
      'INSERT INTO document_requirements (id, case_type_id, name, category, required, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      id, value.case_type_id, value.name, value.category, value.required ? 1 : 0, value.sort_order ?? 100, nowIso()
    );
    return json(await mustGet(ctx.db, 'document_requirements', id), 201);
  });

  r.patch('requirements/:id', async (ctx) => {
    const req = await mustGet(ctx.db, 'document_requirements', ctx.params.id, 'המסמך');
    const { value, errors } = validate(
      { name: requirementSpec.name, category: requirementSpec.category, required: requirementSpec.required, sort_order: requirementSpec.sort_order },
      await ctx.body(), { partial: true }
    );
    if (errors) throw invalid(errors);
    const next = { ...req, ...value, required: 'required' in value ? (value.required ? 1 : 0) : req.required };
    await ctx.db.run('UPDATE document_requirements SET name = ?, category = ?, required = ?, sort_order = ? WHERE id = ?',
      next.name, next.category, next.required, next.sort_order ?? req.sort_order, req.id);
    return mustGet(ctx.db, 'document_requirements', req.id);
  });

  // Removing a checklist item affects future cases only; existing case documents stay.
  r.delete('requirements/:id', async (ctx) => {
    await mustGet(ctx.db, 'document_requirements', ctx.params.id, 'המסמך');
    await ctx.db.run('DELETE FROM document_requirements WHERE id = ?', ctx.params.id);
    return { ok: true };
  });

  // ----- case statuses (configurable labels / order; keys are stable) -----
  r.post('statuses', async (ctx) => {
    const { value, errors } = validate(caseStatusSpec, await ctx.body());
    if (errors) throw invalid(errors);
    if (await ctx.db.first('SELECT 1 AS x FROM case_statuses WHERE key = ?', value.key)) throw new HttpError('מזהה הסטטוס כבר קיים', 409);
    await ctx.db.run(
      'INSERT INTO case_statuses (key, label, tone, is_closed, active, sort_order) VALUES (?, ?, ?, ?, 1, ?)',
      value.key, value.label, value.tone, value.is_closed ? 1 : 0, value.sort_order ?? 500
    );
    await audit(ctx, 'settings.status.create', 'case_status', value.key);
    return json(await ctx.db.first('SELECT * FROM case_statuses WHERE key = ?', value.key), 201);
  });

  r.patch('statuses/:key', async (ctx) => {
    const status = await ctx.db.first('SELECT * FROM case_statuses WHERE key = ?', ctx.params.key);
    if (!status) throw new HttpError('הסטטוס לא נמצא', 404);
    const { value, errors } = validate(
      { label: caseStatusSpec.label, tone: caseStatusSpec.tone, is_closed: caseStatusSpec.is_closed, active: caseStatusSpec.active, sort_order: caseStatusSpec.sort_order },
      await ctx.body(), { partial: true }
    );
    if (errors) throw invalid(errors);
    const next = {
      ...status, ...value,
      is_closed: 'is_closed' in value ? (value.is_closed ? 1 : 0) : status.is_closed,
      active: 'active' in value ? (value.active ? 1 : 0) : status.active,
    };
    if (!next.active && status.key === 'new') throw new HttpError('לא ניתן להשבית את סטטוס ברירת המחדל "חדש"');
    await ctx.db.run('UPDATE case_statuses SET label = ?, tone = ?, is_closed = ?, active = ?, sort_order = ? WHERE key = ?',
      next.label, next.tone, next.is_closed, next.active, next.sort_order, status.key);
    await audit(ctx, 'settings.status.update', 'case_status', status.key);
    return ctx.db.first('SELECT * FROM case_statuses WHERE key = ?', status.key);
  });

  // ----- message templates -----
  r.post('templates', async (ctx) => {
    const { value, errors } = validate(messageTemplateSpec, await ctx.body());
    if (errors) throw invalid(errors);
    if (value.channel === 'email' && !value.subject) throw new HttpError('לתבנית מייל נדרש נושא');
    const id = uuid();
    const now = nowIso();
    await ctx.db.run(
      `INSERT INTO message_templates (id, channel, category, name, subject, body, active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, value.channel, value.category, value.name, value.subject, value.body, value.active === false ? 0 : 1, now, now
    );
    return json(await mustGet(ctx.db, 'message_templates', id), 201);
  });

  r.patch('templates/:id', async (ctx) => {
    const tpl = await mustGet(ctx.db, 'message_templates', ctx.params.id, 'התבנית');
    const { value, errors } = validate(messageTemplateSpec, await ctx.body(), { partial: true });
    if (errors) throw invalid(errors);
    const next = { ...tpl, ...value, active: 'active' in value ? (value.active ? 1 : 0) : tpl.active };
    if (next.channel === 'email' && !next.subject) throw new HttpError('לתבנית מייל נדרש נושא');
    await ctx.db.run(
      'UPDATE message_templates SET channel = ?, category = ?, name = ?, subject = ?, body = ?, active = ?, updated_at = ? WHERE id = ?',
      next.channel, next.category, next.name, next.subject, next.body, next.active, nowIso(), tpl.id
    );
    return mustGet(ctx.db, 'message_templates', tpl.id);
  });

  r.delete('templates/:id', async (ctx) => {
    await mustGet(ctx.db, 'message_templates', ctx.params.id, 'התבנית');
    await ctx.db.run('DELETE FROM message_templates WHERE id = ?', ctx.params.id);
    return { ok: true };
  });

  // ----- automation rules -----
  r.get('automation-rules', async ({ db }) =>
    (await db.all('SELECT * FROM automation_rules ORDER BY sort_order, created_at')).map(serializeRule));

  r.post('automation-rules', async (ctx) => {
    const { value, error } = parseRule(await ctx.body());
    if (error) throw new HttpError(error);
    const id = uuid();
    const now = nowIso();
    await ctx.db.run(
      `INSERT INTO automation_rules (id, name, trigger, conditions, actions, active, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, value.name, value.trigger, JSON.stringify(value.conditions), JSON.stringify(value.actions),
      value.active ? 1 : 0, value.sort_order, now, now
    );
    await audit(ctx, 'settings.rule.create', 'automation_rule', id);
    return json(serializeRule(await mustGet(ctx.db, 'automation_rules', id)), 201);
  });

  r.put('automation-rules/:id', async (ctx) => {
    const rule = await mustGet(ctx.db, 'automation_rules', ctx.params.id, 'הכלל');
    const { value, error } = parseRule(await ctx.body());
    if (error) throw new HttpError(error);
    await ctx.db.run(
      `UPDATE automation_rules SET name = ?, trigger = ?, conditions = ?, actions = ?, active = ?, sort_order = ?, updated_at = ? WHERE id = ?`,
      value.name, value.trigger, JSON.stringify(value.conditions), JSON.stringify(value.actions),
      value.active ? 1 : 0, value.sort_order, nowIso(), rule.id
    );
    await audit(ctx, 'settings.rule.update', 'automation_rule', rule.id);
    return serializeRule(await mustGet(ctx.db, 'automation_rules', rule.id));
  });

  r.delete('automation-rules/:id', async (ctx) => {
    await mustGet(ctx.db, 'automation_rules', ctx.params.id, 'הכלל');
    await ctx.db.run('DELETE FROM automation_rules WHERE id = ?', ctx.params.id);
    await audit(ctx, 'settings.rule.delete', 'automation_rule', ctx.params.id);
    return { ok: true };
  });

  // ----- logs -----
  r.get('logs/automation', ({ db }) =>
    db.all(
      `SELECT e.*, r.name AS rule_name FROM automation_executions e LEFT JOIN automation_rules r ON r.id = e.rule_id
       ORDER BY e.created_at DESC LIMIT 200`
    ));
  r.get('logs/integrations', ({ db }) => db.all('SELECT * FROM integration_log ORDER BY created_at DESC LIMIT 200'));
  r.get('logs/audit', ({ db }) => db.all('SELECT * FROM audit_log ORDER BY created_at DESC LIMIT 300'));

  // ----- notifications -----
  r.get('notifications', ({ db }) =>
    db.all('SELECT * FROM notifications WHERE read_at IS NULL ORDER BY created_at DESC LIMIT 50'));
  r.post('notifications/:id/read', async ({ db, params }) => {
    await db.run('UPDATE notifications SET read_at = ? WHERE id = ?', nowIso(), params.id);
    return { ok: true };
  });
  r.post('notifications/read-all', async ({ db }) => {
    await db.run('UPDATE notifications SET read_at = ? WHERE read_at IS NULL', nowIso());
    return { ok: true };
  });

  // ----- quick search (customers, leads) -----
  r.get('search', async ({ db, query }) => {
    const q = (query.get('q') ?? '').trim();
    if (q.length < 2) return { customers: [], leads: [] };
    const digits = q.replace(/\D/g, '').replace(/^0/, '');
    const pattern = likePattern(q);
    const phonePattern = digits.length >= 3 ? likePattern(digits) : '__no_match__';
    const [customers, leads] = await Promise.all([
      db.all(
        `SELECT id, full_name, phone, id_last4 FROM customers
         WHERE full_name LIKE ? ESCAPE '\\' OR email LIKE ? ESCAPE '\\' OR phone_norm LIKE ? ESCAPE '\\' OR id_last4 = ?
         ORDER BY updated_at DESC LIMIT 8`,
        pattern, pattern, phonePattern, q
      ),
      db.all(
        `SELECT id, full_name, phone, status FROM leads
         WHERE converted_customer_id IS NULL AND (full_name LIKE ? ESCAPE '\\' OR phone LIKE ? ESCAPE '\\')
         ORDER BY updated_at DESC LIMIT 5`,
        pattern, likePattern(q)
      ),
    ]);
    return { customers, leads };
  });
}
