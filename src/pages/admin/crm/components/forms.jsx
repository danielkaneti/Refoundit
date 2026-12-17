// Create / edit dialogs. Client-side checks use the same specs as the server (shared/crm/validate.js).
import { useState } from 'react';
import { options, PAYMENT_METHODS } from '@shared/crm/constants.js';
import { agorotToShekelString, formatILS, todayKey } from '@shared/crm/format.js';
import {
  customerSpec,
  leadSpec,
  paymentConfirmSpec,
  paymentRequestSpec,
  taskSpec,
  validate,
} from '@shared/crm/validate.js';
import { crmApi, useCrmConfig, useCrmMutation } from '../api';
import { navigate, paths } from '../router';
import { Banner, Dialog, EntityForm, KeyValues, Muted, specValidator, useFeedback } from '../ui';
import { CustomerPicker } from './common';

const currentYear = Number(todayKey().slice(0, 4));
const taxYearOptions = Array.from({ length: 8 }, (_, i) => {
  const year = currentYear - i;
  return { value: String(year), label: String(year) };
});

// ---------- customer ----------
const customerFields = [
  { name: 'full_name', label: 'שם מלא', required: true },
  { name: 'phone', label: 'טלפון', type: 'tel' },
  { name: 'email', label: 'מייל', type: 'email' },
  {
    name: 'id_last4', label: '4 ספרות אחרונות של ת.ז.', maxLength: 4, dir: 'ltr',
    hint: 'מטעמי פרטיות נשמרות רק 4 הספרות האחרונות',
  },
  { name: 'customer_type', label: 'סוג לקוח', type: 'select', options: options.customerTypes },
  { name: 'source', label: 'מקור הגעה', type: 'select', options: options.leadSources },
  { name: 'status', label: 'סטטוס', type: 'select', options: options.customerStatuses },
  { name: 'tags', label: 'תגיות (מופרדות בפסיקים)' },
  { name: 'address', label: 'כתובת', full: true },
  { name: 'notes', label: 'הערות פנימיות', type: 'textarea' },
];

export function CustomerDialog({ open, onClose, customer }) {
  const { toast } = useFeedback();
  const save = useCrmMutation((values) =>
    customer ? crmApi.patch(`customers/${customer.id}`, values) : crmApi.post('customers', values)
  );
  const initial = customer
    ? { ...customer, tags: (customer.tags ?? []).join(', ') }
    : { customer_type: 'employee', source: 'other', status: 'active' };
  return (
    <Dialog open={open} onClose={onClose} title={customer ? 'עריכת לקוח' : 'לקוח חדש'} width={720}>
      <EntityForm
        key={customer?.id ?? 'new'}
        fields={customerFields}
        initial={initial}
        validateFn={specValidator(validate, customerSpec)}
        onCancel={onClose}
        onSubmit={async (values) => {
          const saved = await save.mutateAsync(values);
          toast(customer ? 'פרטי הלקוח נשמרו' : 'הלקוח נוצר');
          onClose();
          if (!customer) navigate(paths.customer(saved.id));
        }}
      />
    </Dialog>
  );
}

// ---------- lead ----------
const leadFields = [
  { name: 'full_name', label: 'שם', required: true },
  { name: 'phone', label: 'טלפון', type: 'tel' },
  { name: 'email', label: 'מייל', type: 'email' },
  { name: 'source', label: 'מקור', type: 'select', options: options.leadSources },
  { name: 'status', label: 'סטטוס', type: 'select', options: options.leadStatuses.filter((o) => o.value !== 'converted') },
  { name: 'next_follow_up', label: 'מעקב הבא', type: 'date' },
  { name: 'interest', label: 'במה מתעניין', full: true },
  { name: 'notes', label: 'הערות', type: 'textarea' },
];

export function LeadDialog({ open, onClose, lead }) {
  const { toast } = useFeedback();
  const save = useCrmMutation((values) => (lead ? crmApi.patch(`leads/${lead.id}`, values) : crmApi.post('leads', values)));
  return (
    <Dialog open={open} onClose={onClose} title={lead ? 'עריכת ליד' : 'ליד חדש'} width={680}>
      <EntityForm
        key={lead?.id ?? 'new'}
        fields={lead?.status === 'converted' ? leadFields.filter((f) => f.name !== 'status') : leadFields}
        initial={lead ?? { source: 'instagram', status: 'new' }}
        validateFn={specValidator(validate, leadSpec)}
        onCancel={onClose}
        onSubmit={async (values) => {
          const saved = await save.mutateAsync(values);
          toast(lead ? 'הליד נשמר' : 'הליד נוצר');
          onClose();
          if (!lead) navigate(paths.lead(saved.id));
        }}
      />
    </Dialog>
  );
}

// ---------- case ----------
export function CaseDialog({ open, onClose, customer: fixedCustomer }) {
  const { toast } = useFeedback();
  const config = useCrmConfig();
  const [customer, setCustomer] = useState(fixedCustomer ?? null);
  const [pickerError, setPickerError] = useState(null);
  const create = useCrmMutation((values) => crmApi.post('cases', values));
  const types = (config.data?.caseTypes ?? []).filter((t) => t.active);
  const fields = [
    { name: 'case_type_id', label: 'סוג תיק', type: 'select', required: true, options: types.map((t) => ({ value: t.id, label: t.name })) },
    { name: 'tax_year', label: 'שנת מס', type: 'select', placeholder: 'ללא', options: taxYearOptions },
    { name: 'target_date', label: 'תאריך יעד', type: 'date' },
    { name: 'notes', label: 'הערות', type: 'textarea' },
  ];
  return (
    <Dialog open={open} onClose={onClose} title="תיק חדש" width={640}>
      {!fixedCustomer && <CustomerPicker value={customer} onChange={setCustomer} error={pickerError} />}
      {fixedCustomer && <Muted>לקוח: <strong>{fixedCustomer.full_name}</strong></Muted>}
      {types.length === 0 && !config.isLoading && <Banner>אין סוגי תיקים פעילים. הוסיפו בהגדרות.</Banner>}
      {types.length > 0 && (
        <EntityForm
          key={types.length}
          fields={fields}
          initial={{ case_type_id: types[0]?.id, tax_year: String(currentYear - 1) }}
          onCancel={onClose}
          footerNote="רשימת המסמכים הנדרשים נוצרת אוטומטית לפי סוג התיק, ואוטומציות פעילות ייצרו משימות."
          submitLabel="פתיחת תיק"
          onSubmit={async (values) => {
            if (!customer) {
              setPickerError('יש לבחור לקוח');
              return;
            }
            const created = await create.mutateAsync({ ...values, customer_id: customer.id });
            toast('התיק נפתח');
            onClose();
            navigate(paths.case(created.id));
          }}
        />
      )}
    </Dialog>
  );
}

// ---------- task ----------
const taskFields = [
  { name: 'title', label: 'כותרת', required: true, full: true },
  { name: 'due_date', label: 'תאריך יעד', type: 'date' },
  { name: 'priority', label: 'עדיפות', type: 'select', options: options.taskPriorities },
  { name: 'status', label: 'סטטוס', type: 'select', options: options.taskStatuses },
  { name: 'description', label: 'תיאור', type: 'textarea' },
];

/** defaults: { customer, case_id, lead_id } — links for a new task. */
export function TaskDialog({ open, onClose, task, defaults = {} }) {
  const { toast } = useFeedback();
  const [customer, setCustomer] = useState(defaults.customer ?? null);
  const save = useCrmMutation((values) => (task ? crmApi.patch(`tasks/${task.id}`, values) : crmApi.post('tasks', values)));
  const linked = task || defaults.customer || defaults.case_id || defaults.lead_id;
  return (
    <Dialog open={open} onClose={onClose} title={task ? 'עריכת משימה' : 'משימה חדשה'} width={640}>
      {!linked && <CustomerPicker value={customer} onChange={setCustomer} required={false} label="לקוח (לא חובה)" />}
      <EntityForm
        key={task?.id ?? 'new'}
        fields={taskFields}
        initial={task ?? { priority: 'normal', status: 'open', due_date: todayKey() }}
        validateFn={(values) => validate(taskSpec, values).errors}
        onCancel={onClose}
        onSubmit={async (values) => {
          const links = task
            ? {}
            : {
                customer_id: defaults.customer?.id ?? customer?.id ?? null,
                case_id: defaults.case_id ?? null,
                lead_id: defaults.lead_id ?? null,
              };
          await save.mutateAsync({ ...values, ...links });
          toast(task ? 'המשימה עודכנה' : 'המשימה נוצרה');
          onClose();
        }}
      />
    </Dialog>
  );
}

// ---------- payment request ----------
export function PaymentRequestDialog({ open, onClose, customer: fixedCustomer, caseId, cases = [], request }) {
  const { toast } = useFeedback();
  const [customer, setCustomer] = useState(fixedCustomer ?? null);
  const [pickerError, setPickerError] = useState(null);
  const save = useCrmMutation((values) =>
    request ? crmApi.patch(`payment-requests/${request.id}`, values) : crmApi.post('payment-requests', values)
  );
  const fields = [
    { name: 'amount', label: 'סכום (₪)', type: 'money', required: true },
    { name: 'request_date', label: 'תאריך דרישה', type: 'date', required: true, hidden: () => Boolean(request) },
    { name: 'expected_method', label: 'אמצעי תשלום צפוי', type: 'select', options: options.paymentMethods },
    ...(cases.length && !request
      ? [{ name: 'case_id', label: 'תיק', type: 'select', placeholder: 'ללא שיוך לתיק', options: cases.map((c) => ({ value: c.id, label: `${c.case_type_name}${c.tax_year ? ` ${c.tax_year}` : ''}` })) }]
      : []),
    { name: 'description', label: 'תיאור', required: true, full: true, placeholder: 'למשל: שכר טרחה, החזר מס 2024' },
  ];
  return (
    <Dialog open={open} onClose={onClose} title={request ? 'עריכת דרישת תשלום' : 'דרישת תשלום חדשה'} width={640}>
      {!fixedCustomer && !request && <CustomerPicker value={customer} onChange={setCustomer} error={pickerError} />}
      <Banner>דרישת תשלום היא סכום צפוי בלבד. הכסף ייחשב כהתקבל רק אחרי אישור ידני של &quot;התקבל תשלום&quot;.</Banner>
      <EntityForm
        key={request?.id ?? 'new'}
        fields={fields}
        initial={
          request
            ? { amount: agorotToShekelString(request.amount_agorot), description: request.description, expected_method: request.expected_method }
            : { request_date: todayKey(), expected_method: 'bank_transfer', case_id: caseId ?? '' }
        }
        validateFn={(values) =>
          validate(request ? { amount: paymentRequestSpec.amount, description: paymentRequestSpec.description } : paymentRequestSpec, {
            ...values,
            customer_id: request?.customer_id ?? fixedCustomer?.id ?? customer?.id,
          }).errors
        }
        onCancel={onClose}
        onSubmit={async (values) => {
          if (!request && !fixedCustomer && !customer) {
            setPickerError('יש לבחור לקוח');
            return;
          }
          await save.mutateAsync(
            request
              ? { amount: values.amount, description: values.description, expected_method: values.expected_method }
              : { ...values, case_id: values.case_id || caseId || null, customer_id: fixedCustomer?.id ?? customer.id }
          );
          toast(request ? 'דרישת התשלום עודכנה' : 'דרישת התשלום נוצרה');
          onClose();
        }}
      />
    </Dialog>
  );
}

// ---------- confirm payment received ----------
/**
 * The owner checked the bank and confirms money arrived. Requires an explicit checkbox.
 * Receipt generation happens afterwards as a separate step (its failure doesn't undo this).
 */
export function ConfirmPaymentDialog({ open, onClose, request }) {
  const { toast } = useFeedback();
  const confirm = useCrmMutation((values) => crmApi.post(`payment-requests/${request.id}/confirm`, values));
  if (!request) return null;
  const remaining = request.remaining ?? Math.max(0, request.amount_agorot - (request.paid ?? 0));
  const fields = [
    { name: 'amount', label: 'סכום שהתקבל בפועל (₪)', type: 'money', required: true },
    { name: 'paid_date', label: 'תאריך התשלום בפועל', type: 'date', required: true },
    { name: 'method', label: 'אמצעי תשלום', type: 'select', required: true, options: options.paymentMethods },
    { name: 'bank_reference', label: 'אסמכתא בנקאית (לא חובה)', dir: 'ltr' },
    { name: 'note', label: 'הערה פנימית (לא חובה)', type: 'textarea' },
    {
      name: 'confirm', type: 'checkbox', full: true,
      label: 'בדקתי בחשבון הבנק / באפליקציה ואני מאשר/ת שהכסף התקבל בפועל',
    },
  ];
  return (
    <Dialog open={open} onClose={onClose} title="אישור קבלת תשלום" width={640}>
      <KeyValues style={{ marginBottom: 8 }}>
        <dt>לקוח</dt>
        <dd>{request.customer_name}</dd>
        <dt>עבור</dt>
        <dd>
          {request.description}
          {request.case_type_name && ` · ${request.case_type_name}${request.case_tax_year ? ` ${request.case_tax_year}` : ''}`}
        </dd>
        <dt>סכום הדרישה</dt>
        <dd>{formatILS(request.amount_agorot)}</dd>
        <dt>כבר התקבל</dt>
        <dd>{formatILS(request.paid ?? 0)}</dd>
        <dt>יתרה</dt>
        <dd>{formatILS(remaining)}</dd>
      </KeyValues>
      <EntityForm
        key={request.id}
        fields={fields}
        initial={{
          amount: agorotToShekelString(remaining),
          paid_date: todayKey(),
          method: Object.hasOwn(PAYMENT_METHODS, request.expected_method) ? request.expected_method : 'bank_transfer',
          confirm: false,
        }}
        submitLabel="אישור: התשלום התקבל"
        validateFn={(values) => {
          const { errors } = validate(paymentConfirmSpec, values);
          if (!values.confirm) return { ...errors, confirm: 'יש לסמן אישור' };
          return errors;
        }}
        onCancel={onClose}
        footerNote="אחרי האישור תופק קבלה אוטומטית (אם כלל האוטומציה פעיל). אם ההפקה תיכשל, התשלום יישאר רשום ואפשר יהיה לנסות שוב."
        onSubmit={async (values) => {
          const result = await confirm.mutateAsync({ ...values, confirm: values.confirm === true });
          const receipt = result.receipt;
          if (receipt?.status === 'issued') toast(`התשלום נרשם והופקה קבלה ${receipt.receipt_number}`);
          else if (receipt?.status === 'failed') toast(`התשלום נרשם, אבל הפקת הקבלה נכשלה: ${receipt.last_error}`, 'error');
          else toast('התשלום נרשם. הקבלה ממתינה להפקה');
          onClose();
        }}
      />
    </Dialog>
  );
}
