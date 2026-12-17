// Module pages: tasks, documents, payments & receipts.
import { useState } from 'react';
import { HiOutlinePlus } from 'react-icons/hi';
import { options, PAYMENT_METHODS } from '@shared/crm/constants.js';
import { formatDate, formatILS } from '@shared/crm/format.js';
import { useCrm, useCrmConfig } from '../api';
import { ReceiptBadge } from '../components/common';
import { ConfirmPaymentDialog, PaymentRequestDialog, TaskDialog } from '../components/forms';
import { DocumentTable, ReceiptActions, TaskTable } from '../components/lists';
import { paths } from '../router';
import {
  Banner,
  Button,
  Card,
  CrmLink,
  DataTable,
  IconButton,
  Muted,
  PageHeader,
  QueryState,
  SmallSelect,
  StatusBadge,
  Tabs,
  Toolbar,
} from '../ui';
import { PaymentStatusBadge } from '../components/common';

// ---------- tasks ----------
const TASK_VIEWS = [
  { id: 'open', label: 'המשימות שלי (פתוחות)' },
  { id: 'today', label: 'היום' },
  { id: 'overdue', label: 'באיחור' },
  { id: 'upcoming', label: 'בשבועיים הקרובים' },
  { id: 'done', label: 'הושלמו' },
  { id: 'all', label: 'הכל' },
];

export function Tasks() {
  const [view, setView] = useState('open');
  const [priority, setPriority] = useState('');
  const [creating, setCreating] = useState(false);
  const tasks = useCrm('tasks', { view, priority });
  return (
    <>
      <PageHeader
        title="משימות"
        actions={
          <Button size="sm" onClick={() => setCreating(true)}>
            משימה חדשה <HiOutlinePlus aria-hidden="true" />
          </Button>
        }
      />
      <Tabs tabs={TASK_VIEWS} value={view} onChange={setView} label="תצוגות משימות" />
      <Card>
        <Toolbar>
          <SmallSelect aria-label="עדיפות" value={priority} onChange={(e) => setPriority(e.target.value)}>
            <option value="">כל העדיפויות</option>
            {options.taskPriorities.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </SmallSelect>
          <Muted>משימות לפי לקוח או תיק מופיעות גם בפרופיל הלקוח ובדף התיק.</Muted>
        </Toolbar>
        <QueryState query={tasks}>{(rows) => <TaskTable tasks={rows} empty="אין משימות בתצוגה זו" />}</QueryState>
      </Card>
      {creating && <TaskDialog open onClose={() => setCreating(false)} />}
    </>
  );
}

// ---------- documents ----------
const DOC_VIEWS = [
  { id: 'to_review', label: 'ממתינים לבדיקה' },
  { id: 'outstanding', label: 'חסרים מהלקוח' },
  { id: 'all', label: 'הכל' },
];

export function Documents() {
  const [view, setView] = useState('to_review');
  const [category, setCategory] = useState('');
  const docs = useCrm('documents', {
    to_review: view === 'to_review' ? '1' : '',
    outstanding: view === 'outstanding' ? '1' : '',
    category,
  });
  return (
    <>
      <PageHeader title="מסמכים" subtitle="מסמכי לקוחות שהועלו, נדרשים או ממתינים לבדיקה. להוספת מסמך היכנסו לפרופיל הלקוח או לתיק." />
      <Tabs tabs={DOC_VIEWS} value={view} onChange={setView} label="תצוגות מסמכים" />
      <Card>
        <Toolbar>
          <SmallSelect aria-label="קטגוריה" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">כל הקטגוריות</option>
            {options.documentCategories.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </SmallSelect>
        </Toolbar>
        <QueryState query={docs}>{(rows) => <DocumentTable documents={rows} showOwner empty="אין מסמכים בתצוגה זו" />}</QueryState>
      </Card>
    </>
  );
}

// ---------- payments ----------
export function Payments() {
  const config = useCrmConfig();
  const [view, setView] = useState('outstanding');
  const [creating, setCreating] = useState(false);
  const [confirming, setConfirming] = useState(null);
  const requests = useCrm(view === 'receipts' ? null : 'payment-requests', { outstanding: view === 'outstanding' ? '1' : '' });
  const receipts = useCrm(view === 'receipts' ? 'receipts' : null);
  const provider = config.data?.receiptProvider;

  return (
    <>
      <PageHeader
        title="תשלומים וקבלות"
        subtitle="דרישת תשלום = סכום צפוי. תשלום נרשם כהתקבל רק לאחר אישור ידני."
        actions={
          <Button size="sm" onClick={() => setCreating(true)}>
            דרישת תשלום <HiOutlinePlus aria-hidden="true" />
          </Button>
        }
      />
      {provider?.isMock && (
        <Banner>
          ספק קבלות במצב הדגמה: מספרי קבלה מתחילים ב-MOCK ואינם קבלות רשמיות. יש להפיק קבלה רשמית ידנית עד לחיבור Finbot.
        </Banner>
      )}
      {provider && !provider.isMock && !provider.implemented && (
        <Banner $tone="danger">
          ספק הקבלות מוגדר כ-Finbot, אבל החיבור עדיין לא מומש בקוד, ולכן הפקת קבלות תיכשל ותסומן לניסיון חוזר. התשלומים עצמם נרשמים כרגיל.
        </Banner>
      )}
      <Tabs
        label="תצוגות תשלומים"
        value={view}
        onChange={setView}
        tabs={[{ id: 'outstanding', label: 'פתוחות לגבייה' }, { id: 'all', label: 'כל הדרישות' }, { id: 'receipts', label: 'קבלות' }]}
      />
      <Card>
        {view !== 'receipts' && (
          <QueryState query={requests}>
            {(rows) => (
              <DataTable
                rows={rows}
                caption="דרישות תשלום"
                empty="אין דרישות תשלום"
                columns={[
                  { key: 'customer', label: 'לקוח', render: (p) => <CrmLink to={paths.customer(p.customer_id)}>{p.customer_name}</CrmLink> },
                  { key: 'desc', label: 'עבור', render: (p) => (
                    <div>
                      {p.description}
                      {p.case_id && <Muted style={{ fontSize: 12 }}><CrmLink to={paths.case(p.case_id)}>{p.case_type_name} {p.case_tax_year ?? ''}</CrmLink></Muted>}
                    </div>
                  ) },
                  { key: 'date', label: 'תאריך', render: (p) => formatDate(p.request_date) },
                  { key: 'amount', label: 'צפוי', render: (p) => formatILS(p.amount_agorot) },
                  { key: 'paid', label: 'התקבל בפועל', render: (p) => formatILS(p.paid) },
                  { key: 'remaining', label: 'יתרה', render: (p) => <strong>{formatILS(p.remaining)}</strong> },
                  { key: 'status', label: 'סטטוס', render: (p) => <PaymentStatusBadge status={p.status} /> },
                  { key: 'act', label: '', render: (p) => (
                    p.remaining > 0 && p.status !== 'cancelled'
                      ? <IconButton type="button" onClick={() => setConfirming(p)}>התקבל תשלום</IconButton>
                      : null
                  ) },
                ]}
              />
            )}
          </QueryState>
        )}
        {view === 'receipts' && (
          <QueryState query={receipts}>
            {(rows) => (
              <DataTable
                rows={rows}
                caption="קבלות"
                empty="עדיין לא אושרו תשלומים"
                columns={[
                  { key: 'customer', label: 'לקוח', render: (r) => <CrmLink to={paths.customer(r.customer_id)}>{r.customer_name}</CrmLink> },
                  { key: 'desc', label: 'עבור', render: (r) => r.description },
                  { key: 'amount', label: 'סכום', render: (r) => formatILS(r.amount_agorot) },
                  { key: 'date', label: 'שולם', render: (r) => `${formatDate(r.paid_date)} · ${PAYMENT_METHODS[r.method]}` },
                  { key: 'receipt', label: 'קבלה', render: (r) => <ReceiptBadge receipt={r} /> },
                  { key: 'err', label: 'שגיאה', render: (r) => (r.last_error || r.email_error ? <Muted style={{ color: '#E74C3C', fontSize: 12 }}>{r.last_error || r.email_error}</Muted> : '—') },
                  { key: 'attempts', label: 'ניסיונות', render: (r) => (r.attempts ? <StatusBadge tone="neutral">{r.attempts}</StatusBadge> : '—') },
                  { key: 'act', label: '', render: (r) => (
                    <ReceiptActions receiptId={r.id} status={r.status} outcomeUnknown={Boolean(r.outcome_unknown)} emailStatus={r.email_status} />
                  ) },
                ]}
              />
            )}
          </QueryState>
        )}
      </Card>
      {creating && <PaymentRequestDialog open onClose={() => setCreating(false)} />}
      <ConfirmPaymentDialog open={Boolean(confirming)} request={confirming} onClose={() => setConfirming(null)} />
    </>
  );
}
