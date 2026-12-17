// Pure part of the automation engine: rule validation and condition matching.
// Execution (DB writes, idempotency) lives in server/crm/automation.js.
import {
  AUTOMATION_ACTIONS,
  AUTOMATION_CONDITION_FIELDS,
  AUTOMATION_CONDITION_OPS,
  AUTOMATION_TRIGGERS,
  TASK_PRIORITIES,
} from './constants.js';
import { cleanText } from './validate.js';

const MAX_ACTIONS = 10;
const MAX_CONDITIONS = 10;

/** Does one event payload satisfy every condition of a rule? */
export function matchesConditions(conditions, payload) {
  return (conditions ?? []).every(({ field, op, value }) => {
    const actual = payload?.[field];
    const actualText = actual === undefined || actual === null ? '' : String(actual);
    if (op === 'eq') return actualText === String(value);
    if (op === 'neq') return actualText !== String(value);
    if (op === 'in') {
      return String(value)
        .split(',')
        .map((v) => v.trim())
        .includes(actualText);
    }
    return false;
  });
}

/** Active rules for this trigger whose conditions match, in sort order. */
export function selectRules(rules, trigger, payload) {
  return rules
    .filter((rule) => rule.active && rule.trigger === trigger && matchesConditions(rule.conditions, payload))
    .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
}

function parseAction(raw) {
  if (!raw || !Object.hasOwn(AUTOMATION_ACTIONS, raw.type)) return null;
  switch (raw.type) {
    case 'create_task': {
      const title = cleanText(raw.title, 200);
      const due = Number(raw.due_in_days ?? 0);
      if (!title || !Number.isInteger(due) || due < 0 || due > 365) return null;
      const priority = Object.hasOwn(TASK_PRIORITIES, raw.priority) ? raw.priority : 'normal';
      return { type: 'create_task', title, description: cleanText(raw.description, 1000), due_in_days: due, priority };
    }
    case 'set_case_status': {
      const status = cleanText(raw.status, 40);
      return status ? { type: 'set_case_status', status } : null;
    }
    case 'notify': {
      const message = cleanText(raw.message, 300);
      return message ? { type: 'notify', message } : null;
    }
    case 'issue_receipt':
      return { type: 'issue_receipt' };
    default:
      return null;
  }
}

/**
 * Validates a rule coming from the settings UI.
 * @returns {{ value?: object, error?: string }}
 */
export function parseRule(input) {
  const name = cleanText(input?.name, 120);
  if (!name) return { error: 'יש להזין שם לכלל' };
  if (!Object.hasOwn(AUTOMATION_TRIGGERS, input?.trigger)) return { error: 'טריגר לא תקין' };

  const rawConditions = Array.isArray(input.conditions) ? input.conditions : [];
  if (rawConditions.length > MAX_CONDITIONS) return { error: 'יותר מדי תנאים' };
  const conditions = [];
  for (const c of rawConditions) {
    if (!Object.hasOwn(AUTOMATION_CONDITION_FIELDS, c?.field) || !Object.hasOwn(AUTOMATION_CONDITION_OPS, c?.op)) {
      return { error: 'תנאי לא תקין' };
    }
    conditions.push({ field: c.field, op: c.op, value: cleanText(c.value, 200) });
  }

  const rawActions = Array.isArray(input.actions) ? input.actions : [];
  if (!rawActions.length) return { error: 'יש להוסיף לפחות פעולה אחת' };
  if (rawActions.length > MAX_ACTIONS) return { error: 'יותר מדי פעולות' };
  const actions = rawActions.map(parseAction);
  if (actions.some((a) => !a)) return { error: 'אחת הפעולות אינה תקינה (למשל משימה בלי כותרת)' };
  if (actions.some((a) => a.type === 'issue_receipt') && input.trigger !== 'payment.confirmed') {
    return { error: 'הפקת קבלה אפשרית רק בטריגר "תשלום אושר"' };
  }
  if (actions.some((a) => a.type === 'set_case_status') && !String(input.trigger).startsWith('case.')) {
    // document.* events also carry a case — allowed
    if (!String(input.trigger).startsWith('document.')) return { error: 'עדכון סטטוס תיק אפשרי רק באירועי תיק/מסמך' };
  }

  return {
    value: {
      name,
      trigger: input.trigger,
      conditions,
      actions,
      active: input.active !== false,
      sort_order: Number.isInteger(input.sort_order) ? input.sort_order : 0,
    },
  };
}
