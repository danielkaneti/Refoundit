// Schema-based input validation shared by the CRM forms (client) and API (server).
// The server always re-validates; the client uses the same specs for instant feedback.
import {
  CUSTOMER_STATUSES,
  CUSTOMER_TYPES,
  DOCUMENT_CATEGORIES,
  DOCUMENT_STATUSES,
  LEAD_SOURCES,
  LEAD_STATUSES,
  MESSAGE_CATEGORIES,
  COMMUNICATION_CHANNELS,
  PAYMENT_METHODS,
  TASK_PRIORITIES,
  TASK_STATUSES,
} from './constants.js';
import { isValidDateKey, normalizePhone, parseShekels } from './format.js';

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const KEY_RE = /^[a-z][a-z0-9_]{1,40}$/;

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

export function cleanText(value, max, { multiline = false } = {}) {
  if (value === null || value === undefined) return '';
  let text = String(value).replace(CONTROL_CHARS, ' ');
  if (!multiline) text = text.replace(/[\r\n\t]+/g, ' ');
  return text.trim().slice(0, max);
}

// ---------- field types ----------
// Each returns { value } or { error }. `undefined` input = "not provided".

export const t = {
  text: (max, { required = false, multiline = false, label } = {}) => (raw) => {
    const value = cleanText(raw, max, { multiline });
    if (required && !value) return { error: `יש למלא ${label ?? 'שדה זה'}` };
    return { value };
  },
  enumOf: (labels, { required = true, fallback } = {}) => (raw) => {
    if ((raw === undefined || raw === '' || raw === null) && fallback !== undefined) return { value: fallback };
    if (!required && (raw === undefined || raw === '' || raw === null)) return { value: null };
    return Object.hasOwn(labels, raw) ? { value: raw } : { error: 'ערך לא תקין' };
  },
  date: ({ required = false } = {}) => (raw) => {
    if (raw === undefined || raw === null || raw === '') {
      return required ? { error: 'יש לבחור תאריך' } : { value: null };
    }
    return isValidDateKey(raw) ? { value: raw } : { error: 'תאריך לא תקין' };
  },
  email: ({ required = false } = {}) => (raw) => {
    const value = cleanText(raw, 160).toLowerCase();
    if (!value) return required ? { error: 'יש להזין מייל' } : { value: '' };
    return EMAIL_RE.test(value) ? { value } : { error: 'כתובת מייל לא תקינה' };
  },
  phone: ({ required = false } = {}) => (raw) => {
    const value = cleanText(raw, 30);
    if (!value) return required ? { error: 'יש להזין טלפון' } : { value: '' };
    return normalizePhone(value) ? { value } : { error: 'מספר טלפון לא תקין' };
  },
  idLast4: () => (raw) => {
    const value = cleanText(raw, 10);
    if (!value) return { value: '' };
    return /^\d{4}$/.test(value) ? { value } : { error: 'יש להזין 4 ספרות בלבד (לא את מספר הזהות המלא)' };
  },
  int: (min, max, { required = false } = {}) => (raw) => {
    if (raw === undefined || raw === null || raw === '') {
      return required ? { error: 'יש להזין מספר' } : { value: null };
    }
    const n = Number(raw);
    return Number.isInteger(n) && n >= min && n <= max ? { value: n } : { error: 'מספר לא תקין' };
  },
  money: () => (raw) => {
    const value = parseShekels(raw);
    return value ? { value } : { error: 'סכום לא תקין' };
  },
  uuid: ({ required = false } = {}) => (raw) => {
    if (raw === undefined || raw === null || raw === '') {
      return required ? { error: 'שדה חובה' } : { value: null };
    }
    return UUID_RE.test(raw) ? { value: raw } : { error: 'מזהה לא תקין' };
  },
  bool: () => (raw) => ({ value: raw === true || raw === 1 || raw === '1' || raw === 'true' }),
  key: () => (raw) => (KEY_RE.test(raw ?? '') ? { value: raw } : { error: 'מזהה באנגלית קטנה וקו תחתון בלבד' }),
  tags: () => (raw) => {
    const list = Array.isArray(raw) ? raw : String(raw ?? '').split(',');
    const value = [...new Set(list.map((tag) => cleanText(tag, 30)).filter(Boolean))].slice(0, 20);
    return { value };
  },
};

/**
 * @param {Record<string, (raw: unknown) => {value?: unknown, error?: string}>} spec
 * @param {object} input
 * @param {{ partial?: boolean }} options partial = PATCH: only validate provided keys
 * @returns {{ value: object, errors: Record<string,string>|null }}
 */
export function validate(spec, input, { partial = false } = {}) {
  const source = input && typeof input === 'object' ? input : {};
  const value = {};
  const errors = {};
  for (const [key, check] of Object.entries(spec)) {
    if (partial && !Object.hasOwn(source, key)) continue;
    const result = check(source[key]);
    if (result.error) errors[key] = result.error;
    else value[key] = result.value;
  }
  return { value, errors: Object.keys(errors).length ? errors : null };
}

// ---------- entity specs ----------

export const customerSpec = {
  full_name: t.text(120, { required: true, label: 'שם מלא' }),
  id_last4: t.idLast4(),
  phone: t.phone(),
  email: t.email(),
  address: t.text(200),
  customer_type: t.enumOf(CUSTOMER_TYPES, { fallback: 'employee' }),
  source: t.enumOf(LEAD_SOURCES, { fallback: 'other' }),
  status: t.enumOf(CUSTOMER_STATUSES, { fallback: 'active' }),
  tags: t.tags(),
  notes: t.text(5000, { multiline: true }),
};

export const leadSpec = {
  full_name: t.text(120, { required: true, label: 'שם' }),
  phone: t.phone(),
  email: t.email(),
  source: t.enumOf(LEAD_SOURCES, { fallback: 'other' }),
  status: t.enumOf(LEAD_STATUSES, { fallback: 'new' }),
  interest: t.text(200),
  notes: t.text(5000, { multiline: true }),
  next_follow_up: t.date(),
};

export const caseSpec = {
  customer_id: t.uuid({ required: true }),
  case_type_id: t.uuid({ required: true }),
  tax_year: t.int(2000, 2100),
  status: t.text(40),
  target_date: t.date(),
  notes: t.text(5000, { multiline: true }),
};

export const taskSpec = {
  title: t.text(200, { required: true, label: 'כותרת' }),
  description: t.text(5000, { multiline: true }),
  customer_id: t.uuid(),
  case_id: t.uuid(),
  lead_id: t.uuid(),
  due_date: t.date(),
  priority: t.enumOf(TASK_PRIORITIES, { fallback: 'normal' }),
  status: t.enumOf(TASK_STATUSES, { fallback: 'open' }),
};

export const documentSpec = {
  customer_id: t.uuid({ required: true }),
  case_id: t.uuid(),
  name: t.text(160, { required: true, label: 'שם המסמך' }),
  category: t.enumOf(DOCUMENT_CATEGORIES, { fallback: 'other' }),
  required: t.bool(),
};

export const documentReviewSpec = {
  status: t.enumOf(DOCUMENT_STATUSES),
  review_note: t.text(1000, { multiline: true }),
};

export const paymentRequestSpec = {
  customer_id: t.uuid({ required: true }),
  case_id: t.uuid(),
  amount: t.money(),
  description: t.text(300, { required: true, label: 'תיאור' }),
  request_date: t.date({ required: true }),
  expected_method: t.enumOf(PAYMENT_METHODS, { fallback: 'bank_transfer' }),
};

export const paymentConfirmSpec = {
  amount: t.money(),
  paid_date: t.date({ required: true }),
  method: t.enumOf(PAYMENT_METHODS),
  bank_reference: t.text(80),
  note: t.text(500, { multiline: true }),
};

export const communicationSpec = {
  customer_id: t.uuid(),
  lead_id: t.uuid(),
  case_id: t.uuid(),
  channel: t.enumOf(COMMUNICATION_CHANNELS),
  category: t.enumOf(MESSAGE_CATEGORIES, { fallback: 'general' }),
  template_id: t.uuid(),
  body: t.text(4000, { multiline: true }),
  note: t.text(1000, { multiline: true }),
  follow_up_days: t.int(1, 365),
};

export const emailSendSpec = {
  customer_id: t.uuid({ required: true }),
  case_id: t.uuid(),
  template_id: t.uuid(),
  category: t.enumOf(MESSAGE_CATEGORIES, { fallback: 'general' }),
  subject: t.text(200, { required: true, label: 'נושא' }),
  body: t.text(8000, { required: true, multiline: true, label: 'תוכן' }),
};

export const messageTemplateSpec = {
  channel: t.enumOf({ whatsapp: 1, email: 1 }),
  category: t.enumOf(MESSAGE_CATEGORIES, { fallback: 'general' }),
  name: t.text(80, { required: true, label: 'שם התבנית' }),
  subject: t.text(200),
  body: t.text(8000, { required: true, multiline: true, label: 'תוכן' }),
  active: t.bool(),
};

export const caseTypeSpec = {
  key: t.key(),
  name: t.text(80, { required: true, label: 'שם' }),
  description: t.text(300),
  active: t.bool(),
};

export const caseStatusSpec = {
  key: t.key(),
  label: t.text(40, { required: true, label: 'שם הסטטוס' }),
  tone: t.enumOf({ neutral: 1, info: 1, warning: 1, success: 1, danger: 1 }, { fallback: 'neutral' }),
  is_closed: t.bool(),
  active: t.bool(),
  sort_order: t.int(0, 1000),
};

export const requirementSpec = {
  case_type_id: t.uuid({ required: true }),
  name: t.text(160, { required: true, label: 'שם המסמך' }),
  category: t.enumOf(DOCUMENT_CATEGORIES, { fallback: 'other' }),
  required: t.bool(),
  sort_order: t.int(0, 1000),
};
