import { useState } from 'react';
import { HiOutlineMail, HiOutlinePencil, HiOutlinePlus, HiOutlineTrash } from 'react-icons/hi';
import { CUSTOMER_STATUSES, CUSTOMER_TYPES, LEAD_SOURCES } from '@shared/crm/constants.js';
import { formatDate, formatILS } from '@shared/crm/format.js';
import { crmApi, useCrm, useCrmMutation } from '../api';
import { CaseStatusBadge, caseTitle, CommunicationList, ReceiptBadge, Timeline } from '../components/common';
import { CaseDialog, CustomerDialog, TaskDialog } from '../components/forms';
import { AddDocumentDialog, DocumentTable, PaymentList, ReceiptActions, TaskTable, withReceipts } from '../components/lists';
import { LogCommunicationDialog, MessageDialog } from '../components/messaging';
import { navigate, paths } from '../router';
import {
  Button,
  Card,
  CrmLink,
  DataTable,
  ErrorText,
  Grid,
  IconButton,
  KeyValues,
  Loading,
  Muted,
  Notes,
  PageHeader,
  Panel,
  Row,
  StatusBadge,
  Tabs,
  useAction,
  useFeedback,
} from '../ui';

const SIGN_STATUS = { pending: ['warning', 'ממתין לחתימה'], signed: ['success', 'נחתם'] };

export default function CustomerProfile({ id, onNewSigningDoc }) {
  const profile = useCrm(`customers/${id}`);
  const signingDocs = useCrm(`customers/${id}/signing-docs`, null, { retry: false });
  const [tab, setTab] = useState('overview');
  const [dialog, setDialog] = useState(null);
  const { confirm } = useFeedback();
  const run = useAction();
  const remove = useCrmMutation(() => crmApi.del(`customers/${id}`));

  if (profile.isLoading) return <Loading />;
  if (profile.error) return <ErrorText role="alert">{profile.error.message}</ErrorText>;
  const { customer, cases, tasks, documents, payments, receipts, communications, timeline } = profile.data;
  const openTasks = tasks.filter((t) => !['completed', 'cancelled'].includes(t.status));
  const openCases = cases.filter((c) => !c.is_closed);
  const outstanding = payments.reduce((s, p) => s + (p.status === 'cancelled' ? 0 : p.remaining), 0);
  const close = () => setDialog(null);
  const target = { customer_id: customer.id };

  const handleDelete = async () => {
    const ok = await confirm({
      title: 'מחיקת לקוח',
      message: `למחוק לצמיתות את ${customer.full_name}, כולל תיקים, משימות, מסמכים וקבצים?\nלקוח עם רשומות תשלום לא ניתן למחיקה (אפשר להעביר לארכיון).`,
      confirmLabel: 'מחיקה לצמיתות',
      danger: true,
    });
    if (!ok) return;
    await run(() => remove.mutateAsync(), 'הלקוח נמחק');
    navigate(paths.customers());
  };

  const tabs = [
    { id: 'overview', label: 'סקירה' },
    { id: 'cases', label: 'תיקים', count: cases.length },
    { id: 'tasks', label: 'משימות', count: openTasks.length },
    { id: 'documents', label: 'מסמכים', count: documents.length },
    { id: 'payments', label: 'תשלומים וקבלות', count: payments.length },
    { id: 'communications', label: 'תקשורת', count: communications.length },
    { id: 'signing', label: 'מסמכים לחתימה', count: signingDocs.data?.length },
    { id: 'timeline', label: 'ציר זמן' },
  ];

  return (
    <>
      <Muted style={{ marginBottom: 8 }}>
        <CrmLink to={paths.customers()}>לקוחות</CrmLink> / {customer.full_name}
      </Muted>
      <PageHeader
        title={customer.full_name}
        subtitle={`${CUSTOMER_TYPES[customer.customer_type]} · לקוח מ-${formatDate(customer.created_at)}`}
        actions={
          <>
            <Button size="sm" variant="whatsapp" onClick={() => setDialog('whatsapp')}>וואטסאפ</Button>
            <Button size="sm" variant="outline" onClick={() => setDialog('email')}>
              מייל <HiOutlineMail aria-hidden="true" />
            </Button>
            <Button size="sm" onClick={() => setDialog('case')}>
              תיק חדש <HiOutlinePlus aria-hidden="true" />
            </Button>
          </>
        }
      />
      <Tabs tabs={tabs} value={tab} onChange={setTab} label="אזורי פרופיל הלקוח" />

      {tab === 'overview' && (
        <Grid>
          <Panel
            title="פרטים כלליים"
            actions={
              <>
                <IconButton type="button" onClick={() => setDialog('edit')} aria-label="עריכת פרטי הלקוח">
                  <HiOutlinePencil aria-hidden="true" /> עריכה
                </IconButton>
                <IconButton type="button" $danger onClick={handleDelete} aria-label="מחיקת הלקוח">
                  <HiOutlineTrash aria-hidden="true" />
                </IconButton>
              </>
            }
          >
            <KeyValues>
              <dt>טלפון</dt>
              <dd dir="ltr" style={{ textAlign: 'right' }}>{customer.phone || '—'}</dd>
              <dt>מייל</dt>
              <dd dir="ltr" style={{ textAlign: 'right' }}>{customer.email || '—'}</dd>
              <dt>ת.ז. (4 אחרונות)</dt>
              <dd dir="ltr" style={{ textAlign: 'right' }}>{customer.id_last4 ? `•••••${customer.id_last4}` : '—'}</dd>
              <dt>כתובת</dt>
              <dd>{customer.address || '—'}</dd>
              <dt>מקור הגעה</dt>
              <dd>{LEAD_SOURCES[customer.source]}</dd>
              <dt>סטטוס</dt>
              <dd>
                <StatusBadge tone={customer.status === 'active' ? 'success' : 'neutral'}>{CUSTOMER_STATUSES[customer.status]}</StatusBadge>
              </dd>
              <dt>תגיות</dt>
              <dd>{customer.tags.length ? customer.tags.join(', ') : '—'}</dd>
              {customer.lead_id && (
                <>
                  <dt>הגיע כליד</dt>
                  <dd><CrmLink to={paths.lead(customer.lead_id)}>להיסטוריית הליד</CrmLink></dd>
                </>
              )}
            </KeyValues>
            <div>
              <Muted>הערות פנימיות</Muted>
              <Notes>{customer.notes || '—'}</Notes>
            </div>
          </Panel>
          <Panel title="תמונת מצב">
            <KeyValues>
              <dt>תיקים פתוחים</dt>
              <dd>{openCases.length}</dd>
              <dt>משימות פתוחות</dt>
              <dd>{openTasks.length}</dd>
              <dt>מסמכים חסרים</dt>
              <dd>{documents.filter((d) => d.required && ['requested', 'missing', 'rejected', 'expired'].includes(d.status)).length}</dd>
              <dt>יתרה לתשלום</dt>
              <dd>{formatILS(outstanding)}</dd>
            </KeyValues>
            <Row>
              <Button size="sm" variant="outline" onClick={() => setDialog('task')}>משימה חדשה</Button>
              <Button size="sm" variant="outline" onClick={() => setDialog('log')}>תיעוד שיחה</Button>
              {onNewSigningDoc && (
                <Button size="sm" variant="outline" onClick={() => onNewSigningDoc(customer)}>מסמך לחתימה</Button>
              )}
            </Row>
            <Muted>פעילות אחרונה</Muted>
            <Timeline events={timeline.slice(0, 5)} />
          </Panel>
        </Grid>
      )}

      {tab === 'cases' && (
        <Panel title="תיקים" actions={<Button size="sm" onClick={() => setDialog('case')}>תיק חדש</Button>}>
          <DataTable
            rows={cases}
            empty="אין תיקים ללקוח זה"
            columns={[
              { key: 'case', label: 'תיק', render: (c) => <CrmLink to={paths.case(c.id)}>{caseTitle(c)}</CrmLink> },
              { key: 'status', label: 'סטטוס', render: (c) => <CaseStatusBadge item={c} /> },
              { key: 'target', label: 'יעד', render: (c) => formatDate(c.target_date) },
              { key: 'created', label: 'נפתח', render: (c) => formatDate(c.created_at) },
            ]}
          />
        </Panel>
      )}

      {tab === 'tasks' && (
        <Panel title="משימות" actions={<Button size="sm" onClick={() => setDialog('task')}>משימה חדשה</Button>}>
          <TaskTable tasks={tasks} />
        </Panel>
      )}

      {tab === 'documents' && (
        <Panel title="מסמכים" actions={<Button size="sm" onClick={() => setDialog('document')}>מסמך חדש</Button>}>
          <DocumentTable documents={documents.map((d) => ({ ...d, customer_name: customer.full_name }))} showOwner />
        </Panel>
      )}

      {tab === 'payments' && (
        <>
          <Panel title="דרישות תשלום ותשלומים">
            <PaymentList payments={withReceipts(payments, receipts)} customer={customer} cases={openCases} />
          </Panel>
          <div style={{ height: 20 }} />
          <Panel title="קבלות" count={receipts.length}>
            <DataTable
              rows={receipts}
              empty="אין קבלות"
              columns={[
                { key: 'num', label: 'קבלה', render: (r) => <ReceiptBadge receipt={r} /> },
                { key: 'amount', label: 'סכום', render: (r) => formatILS(r.amount_agorot) },
                { key: 'date', label: 'תאריך תשלום', render: (r) => formatDate(r.paid_date) },
                { key: 'err', label: 'שגיאה', render: (r) => r.last_error || r.email_error || '—' },
                { key: 'act', label: '', render: (r) => (
                  <ReceiptActions receiptId={r.id} status={r.status} outcomeUnknown={Boolean(r.outcome_unknown)} emailStatus={r.email_status} />
                ) },
              ]}
            />
          </Panel>
        </>
      )}

      {tab === 'communications' && (
        <Panel
          title="תקשורת"
          actions={
            <>
              <Button size="sm" variant="whatsapp" onClick={() => setDialog('whatsapp')}>וואטסאפ</Button>
              <Button size="sm" variant="outline" onClick={() => setDialog('email')}>מייל</Button>
              <Button size="sm" variant="outline" onClick={() => setDialog('log')}>תיעוד שיחה</Button>
            </>
          }
        >
          <CommunicationList items={communications} />
          {communications.some((m) => m.channel === 'email' && m.status === 'failed') && <RetryFailedEmails items={communications} />}
        </Panel>
      )}

      {tab === 'signing' && (
        <Panel
          title="מסמכים לחתימה"
          actions={onNewSigningDoc && <Button size="sm" onClick={() => onNewSigningDoc(customer)}>מסמך חדש לחתימה</Button>}
        >
          {signingDocs.error && <ErrorText role="alert">{signingDocs.error.message}</ErrorText>}
          <DataTable
            rows={signingDocs.data ?? []}
            rowKey={(d) => d.token}
            empty="לא נשלחו ללקוח מסמכים לחתימה מתוך ה-CRM. מסמכים ישנים מופיעים בלשונית 'מסמכים'."
            columns={[
              { key: 'name', label: 'מסמך', render: (d) => d.templateName },
              { key: 'status', label: 'סטטוס', render: (d) => {
                const [tone, label] = SIGN_STATUS[d.status] ?? ['neutral', d.status];
                const expired = d.status === 'pending' && Date.now() > Date.parse(d.expiresAt);
                return <StatusBadge tone={expired ? 'neutral' : tone}>{expired ? 'פג תוקף' : label}</StatusBadge>;
              } },
              { key: 'created', label: 'נוצר', render: (d) => formatDate(d.createdAt) },
              { key: 'signed', label: 'נחתם', render: (d) => (d.signedAt ? formatDate(d.signedAt) : '—') },
            ]}
          />
        </Panel>
      )}

      {tab === 'timeline' && (
        <Card>
          <Timeline events={timeline} />
        </Card>
      )}

      {dialog === 'edit' && <CustomerDialog open customer={customer} onClose={close} />}
      {dialog === 'case' && <CaseDialog open customer={customer} onClose={close} />}
      {dialog === 'task' && <TaskDialog open defaults={{ customer }} onClose={close} />}
      {dialog === 'document' && <AddDocumentDialog open customerId={customer.id} onClose={close} />}
      {dialog === 'whatsapp' && <MessageDialog open channel="whatsapp" target={target} onClose={close} />}
      {dialog === 'email' && <MessageDialog open channel="email" target={target} onClose={close} />}
      {dialog === 'log' && <LogCommunicationDialog open target={target} onClose={close} />}
    </>
  );
}

function RetryFailedEmails({ items }) {
  const run = useAction();
  const retry = useCrmMutation((id) => crmApi.post(`communications/${id}/retry`));
  return (
    <Row style={{ marginTop: 12 }}>
      {items
        .filter((m) => m.channel === 'email' && m.status === 'failed')
        .map((m) => (
          <IconButton key={m.id} type="button" onClick={() => run(() => retry.mutateAsync(m.id), 'נשלח ניסיון חוזר')}>
            ניסיון חוזר: {m.subject}
          </IconButton>
        ))}
    </Row>
  );
}
