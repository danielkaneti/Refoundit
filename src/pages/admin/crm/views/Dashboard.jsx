import { useState } from 'react';
import { formatDate, formatDateTime, formatILS, todayKey } from '@shared/crm/format.js';
import { crmApi, useCrm, useCrmConfig, useCrmMutation } from '../api';
import { CaseStatusBadge, caseTitle, LeadStatusBadge, Timeline } from '../components/common';
import { ReceiptActions, TaskTable } from '../components/lists';
import { ConfirmPaymentDialog } from '../components/forms';
import { navigate, paths } from '../router';
import {
  Banner,
  Button,
  CrmLink,
  DataTable,
  DateInput,
  Empty,
  ErrorText,
  FieldLabel,
  Grid,
  IconButton,
  Loading,
  Muted,
  PageHeader,
  Panel,
  Row,
  SmallSelect,
  Stat,
  StatGrid,
  StatusBadge,
  Toolbar,
  useAction,
} from '../ui';

const daysSince = (iso) => Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 86_400_000));

export default function Dashboard() {
  const config = useCrmConfig();
  const [filters, setFilters] = useState({ from: `${todayKey().slice(0, 8)}01`, to: todayKey(), case_type_id: '', status: '' });
  const dashboard = useCrm('dashboard', filters);
  const run = useAction();
  const readAll = useCrmMutation(() => crmApi.post('notifications/read-all'));
  const followUp = useCrmMutation((c) =>
    crmApi.post('tasks', { title: 'מעקב: מסמכים חסרים מהלקוח', customer_id: c.customer_id, case_id: c.id, due_date: todayKey(), priority: 'high' })
  );
  const [confirming, setConfirming] = useState(null);
  const set = (key) => (e) => setFilters((f) => ({ ...f, [key]: e.target.value }));
  const d = dashboard.data;

  return (
    <>
      <PageHeader title="לוח בקרה" subtitle="מה דורש טיפול היום" />
      <Toolbar as="form" aria-label="סינון לוח הבקרה" onSubmit={(e) => e.preventDefault()}>
        <div>
          <FieldLabel htmlFor="dash-from">הכנסות מתאריך</FieldLabel>
          <DateInput id="dash-from" value={filters.from} onChange={set('from')} />
        </div>
        <div>
          <FieldLabel htmlFor="dash-to">עד</FieldLabel>
          <DateInput id="dash-to" value={filters.to} onChange={set('to')} />
        </div>
        <div>
          <FieldLabel htmlFor="dash-type">סוג תיק</FieldLabel>
          <SmallSelect id="dash-type" value={filters.case_type_id} onChange={set('case_type_id')}>
            <option value="">הכל</option>
            {config.data?.caseTypes.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </SmallSelect>
        </div>
        <div>
          <FieldLabel htmlFor="dash-status">סטטוס תיק</FieldLabel>
          <SmallSelect id="dash-status" value={filters.status} onChange={set('status')}>
            <option value="">הכל</option>
            {config.data?.statuses.filter((s) => !s.is_closed).map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </SmallSelect>
        </div>
      </Toolbar>

      {dashboard.isLoading && <Loading />}
      {dashboard.error && <ErrorText role="alert">{dashboard.error.message}</ErrorText>}
      {d && (
        <>
          {config.data?.receiptProvider?.isMock && (
            <Banner>ספק הקבלות במצב הדגמה: הקבלות שמופקות אינן רשמיות. לחיבור Finbot ראו הגדרות ← חיבורים.</Banner>
          )}

          <StatGrid>
            <Stat label="משימות באיחור" value={d.tasks.overdue.length} tone={d.tasks.overdue.length ? 'danger' : undefined} onClick={() => navigate(paths.tasks())} />
            <Stat label="משימות להיום" value={d.tasks.today.length} tone={d.tasks.today.length ? 'warning' : undefined} onClick={() => navigate(paths.tasks())} />
            <Stat label="תיקים פתוחים" value={d.cases.open} tone="info" onClick={() => navigate(paths.cases())} />
            <Stat label="ממתינים למסמכים מהלקוח" value={d.cases.waitingDocs.length} tone={d.cases.waitingDocs.length ? 'warning' : undefined} />
            <Stat label="מסמכים לבדיקה" value={d.docsToReview} tone={d.docsToReview ? 'info' : undefined} onClick={() => navigate(paths.documents())} />
            <Stat label="יתרות פתוחות לגבייה" value={formatILS(d.payments.outstandingTotal)} tone={d.payments.outstandingTotal ? 'warning' : undefined} onClick={() => navigate(paths.payments())} />
            <Stat label="תשלומים ללא קבלה" value={d.payments.receiptsPending.length} tone={d.payments.receiptsPending.length ? 'danger' : undefined} />
            <Stat label="הכנסה צפויה בתקופה" value={formatILS(d.payments.expected.total)} hint={`${d.payments.expected.count} דרישות תשלום`} />
            <Stat label="התקבל בפועל בתקופה" value={formatILS(d.payments.received.total)} tone="success" hint={`${d.payments.received.count} תשלומים שאושרו`} />
          </StatGrid>

          {d.notifications.length > 0 && (
            <Panel title="התראות" count={d.notifications.length} tone="warning"
              actions={<IconButton type="button" onClick={() => run(() => readAll.mutateAsync())}>סימון הכל כנקרא</IconButton>}>
              <ul style={{ listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 6 }}>
                {d.notifications.map((n) => (
                  <li key={n.id}>
                    {n.entity_type === 'case' && n.entity_id ? <CrmLink to={paths.case(n.entity_id)}>{n.message}</CrmLink> : n.message}
                    <Muted as="span" style={{ fontSize: 12 }}> · {formatDateTime(n.created_at)}</Muted>
                  </li>
                ))}
              </ul>
            </Panel>
          )}

          <Grid $cols={1} style={{ marginTop: 20 }}>
            <Panel title="משימות באיחור ולהיום" count={d.tasks.overdue.length + d.tasks.today.length} tone="danger"
              actions={<Button size="sm" variant="ghost" onClick={() => navigate(paths.tasks())}>לכל המשימות</Button>}>
              <TaskTable tasks={[...d.tasks.overdue, ...d.tasks.today]} empty="אין משימות באיחור או להיום 🎉" />
            </Panel>
          </Grid>

          <Grid>
            <Panel title="ממתינים למסמכים מהלקוח" count={d.cases.waitingDocs.length} tone="warning">
              <DataTable
                rows={d.cases.waitingDocs}
                empty="אין תיקים שממתינים למסמכים"
                columns={[
                  { key: 'customer', label: 'לקוח', render: (c) => <CrmLink to={paths.case(c.id)}>{c.customer_name}</CrmLink> },
                  { key: 'case', label: 'תיק', render: caseTitle },
                  { key: 'missing', label: 'חסרים', render: (c) => <StatusBadge tone="warning">{c.missing_docs}</StatusBadge> },
                  { key: 'days', label: 'ממתין', render: (c) => {
                    const days = daysSince(c.status_changed_at);
                    return <StatusBadge tone={days >= 7 ? 'danger' : 'neutral'}>{days} ימים</StatusBadge>;
                  } },
                  { key: 'act', label: '', render: (c) => (
                    <IconButton type="button" onClick={() => run(() => followUp.mutateAsync(c), 'נוצרה משימת מעקב להיום')}>משימת מעקב</IconButton>
                  ) },
                ]}
              />
            </Panel>

            <Panel title="ממתינים לבדיקה מקצועית" count={d.cases.toReview.length}>
              <DataTable
                rows={d.cases.toReview}
                empty="אין תיקים שממתינים לבדיקה"
                columns={[
                  { key: 'customer', label: 'לקוח', render: (c) => <CrmLink to={paths.case(c.id)}>{c.customer_name}</CrmLink> },
                  { key: 'case', label: 'תיק', render: caseTitle },
                  { key: 'status', label: 'סטטוס', render: (c) => <CaseStatusBadge item={c} /> },
                  { key: 'since', label: 'מאז', render: (c) => formatDate(c.status_changed_at) },
                ]}
              />
            </Panel>

            <Panel title="תשלומים שהתקבלו וטרם הופקה קבלה" count={d.payments.receiptsPending.length} tone="danger">
              <DataTable
                rows={d.payments.receiptsPending}
                empty="לכל התשלומים הופקה קבלה"
                columns={[
                  { key: 'customer', label: 'לקוח', render: (r) => <CrmLink to={paths.customer(r.customer_id)}>{r.customer_name}</CrmLink> },
                  { key: 'amount', label: 'סכום', render: (r) => formatILS(r.amount_agorot) },
                  { key: 'date', label: 'התקבל', render: (r) => formatDate(r.paid_date) },
                  { key: 'error', label: 'מצב', render: (r) => (
                    <div>
                      <StatusBadge tone={r.status === 'failed' ? 'danger' : 'warning'}>{r.status === 'failed' ? 'נכשלה' : 'ממתינה'}</StatusBadge>
                      {r.last_error && <Muted style={{ fontSize: 12 }}>{r.last_error}</Muted>}
                    </div>
                  ) },
                  { key: 'act', label: '', render: (r) => <ReceiptActions receiptId={r.id} status={r.status} outcomeUnknown={Boolean(r.outcome_unknown)} /> },
                ]}
              />
            </Panel>

            <Panel title="יתרות פתוחות לגבייה" count={d.payments.outstanding.length}>
              <DataTable
                rows={d.payments.outstanding.slice(0, 12)}
                empty="אין יתרות פתוחות"
                columns={[
                  { key: 'customer', label: 'לקוח', render: (p) => <CrmLink to={paths.customer(p.customer_id)}>{p.customer_name}</CrmLink> },
                  { key: 'desc', label: 'עבור', render: (p) => p.description },
                  { key: 'remaining', label: 'יתרה', render: (p) => <strong>{formatILS(p.remaining)}</strong> },
                  { key: 'since', label: 'מאז', render: (p) => formatDate(p.request_date) },
                  { key: 'act', label: '', render: (p) => <IconButton type="button" onClick={() => setConfirming(p)}>התקבל תשלום</IconButton> },
                ]}
              />
            </Panel>

            <Panel title={`תיקים ללא פעילות ${d.staleDays} ימים`} count={d.cases.stale.length} tone="warning">
              <DataTable
                rows={d.cases.stale}
                empty="כל התיקים הפתוחים פעילים"
                columns={[
                  { key: 'customer', label: 'לקוח', render: (c) => <CrmLink to={paths.case(c.id)}>{c.customer_name}</CrmLink> },
                  { key: 'case', label: 'תיק', render: caseTitle },
                  { key: 'status', label: 'סטטוס', render: (c) => <CaseStatusBadge item={c} /> },
                  { key: 'last', label: 'פעילות אחרונה', render: (c) => formatDate(c.last_activity_at) },
                ]}
              />
            </Panel>

            <Panel title="מועדי יעד קרובים (14 יום)" count={d.deadlines.length}>
              <DataTable
                rows={d.deadlines}
                empty="אין מועדי יעד קרובים"
                columns={[
                  { key: 'customer', label: 'לקוח', render: (c) => <CrmLink to={paths.case(c.id)}>{c.customer_name}</CrmLink> },
                  { key: 'case', label: 'תיק', render: caseTitle },
                  { key: 'date', label: 'יעד', render: (c) => (
                    <StatusBadge tone={c.target_date < d.today ? 'danger' : 'warning'}>{formatDate(c.target_date)}</StatusBadge>
                  ) },
                ]}
              />
            </Panel>

            <Panel title="לידים למעקב" count={d.leadFollowUps.length}>
              <DataTable
                rows={d.leadFollowUps}
                empty="אין לידים שמחכים למעקב"
                columns={[
                  { key: 'name', label: 'שם', render: (l) => <CrmLink to={paths.lead(l.id)}>{l.full_name}</CrmLink> },
                  { key: 'status', label: 'סטטוס', render: (l) => <LeadStatusBadge status={l.status} /> },
                  { key: 'date', label: 'מעקב', render: (l) => (
                    <StatusBadge tone={l.next_follow_up < d.today ? 'danger' : 'warning'}>{formatDate(l.next_follow_up)}</StatusBadge>
                  ) },
                ]}
              />
            </Panel>

            <Panel title="משימות בשבוע הקרוב" count={d.tasks.upcoming.length}>
              {d.tasks.upcoming.length ? (
                <ul style={{ listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {d.tasks.upcoming.map((t) => (
                    <li key={t.id}>
                      <Row style={{ gap: 8 }}>
                        <StatusBadge tone="neutral">{formatDate(t.due_date)}</StatusBadge>
                        {t.title}
                        {t.customer_name && <CrmLink to={paths.customer(t.customer_id)}>{t.customer_name}</CrmLink>}
                      </Row>
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty>אין משימות בשבוע הקרוב</Empty>
              )}
            </Panel>
          </Grid>

          <Panel title="פעילות אחרונה">
            <Timeline events={d.recent} showOwner />
          </Panel>
        </>
      )}
      <ConfirmPaymentDialog open={Boolean(confirming)} request={confirming} onClose={() => setConfirming(null)} />
    </>
  );
}
