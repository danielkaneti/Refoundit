import { useState } from 'react';
import { HiOutlineDownload } from 'react-icons/hi';
import { formatILS, todayKey } from '@shared/crm/format.js';
import { openCrmFile, useCrm } from '../api';
import {
  Button,
  DataTable,
  DateInput,
  ErrorText,
  FieldLabel,
  Grid,
  Loading,
  Muted,
  PageHeader,
  Panel,
  Row,
  Stat,
  StatGrid,
  StatusBadge,
  Toolbar,
  useFeedback,
} from '../ui';

const EXPORTS = [
  { id: 'customers', label: 'לקוחות חדשים' },
  { id: 'leads', label: 'לידים' },
  { id: 'cases', label: 'תיקים' },
  { id: 'tasks', label: 'משימות' },
  { id: 'payment_requests', label: 'דרישות תשלום (צפוי)' },
  { id: 'transactions', label: 'תשלומים שהתקבלו + קבלות' },
];

const monthLabel = (ym) => `${ym.slice(5, 7)}/${ym.slice(0, 4)}`;
const pct = (n) => `${Math.round(n * 100)}%`;

export default function Reports() {
  const today = todayKey();
  const [range, setRange] = useState({ from: `${today.slice(0, 4)}-01-01`, to: today });
  const report = useCrm('reports', range);
  const { toast } = useFeedback();
  const r = report.data;

  const exportCsv = (dataset) =>
    openCrmFile('reports/export', { dataset, ...range }, { download: true, fileName: `refoundit-${dataset}-${range.from}_${range.to}.csv` })
      .then(() => toast('הקובץ ירד'))
      .catch((e) => toast(e.message, 'error'));

  return (
    <>
      <PageHeader title="דוחות" subtitle="הכנסה צפויה (דרישות תשלום) מוצגת בנפרד מכסף שהתקבל בפועל (תשלומים שאושרו)." />
      <Toolbar>
        <div>
          <FieldLabel htmlFor="rep-from">מתאריך</FieldLabel>
          <DateInput id="rep-from" value={range.from} onChange={(e) => setRange((x) => ({ ...x, from: e.target.value }))} />
        </div>
        <div>
          <FieldLabel htmlFor="rep-to">עד תאריך</FieldLabel>
          <DateInput id="rep-to" value={range.to} onChange={(e) => setRange((x) => ({ ...x, to: e.target.value }))} />
        </div>
      </Toolbar>

      {report.isLoading && <Loading />}
      {report.error && <ErrorText role="alert">{report.error.message}</ErrorText>}
      {r && (
        <>
          <StatGrid>
            <Stat label="סה״כ לקוחות" value={r.customers.total} />
            <Stat label="לקוחות חדשים בתקופה" value={r.customers.newInRange} tone="info" />
            <Stat label="לידים בתקופה" value={r.leads.total} />
            <Stat label="שיעור המרה" value={pct(r.leads.conversionRate)} tone="success" hint={`${r.leads.converted} הומרו`} />
            <Stat label="תיקים פתוחים" value={r.cases.open} tone="info" />
            <Stat label="תיקים שהושלמו בתקופה" value={r.cases.completedInRange} tone="success" />
            <Stat label="הכנסה צפויה בתקופה" value={formatILS(r.revenue.expected)} />
            <Stat label="התקבל בפועל בתקופה" value={formatILS(r.revenue.received)} tone="success" />
            <Stat label="יתרות פתוחות (כל הזמנים)" value={formatILS(r.revenue.outstanding)} tone="warning" hint={`${r.revenue.outstandingCount} דרישות`} />
            <Stat label="קבלות שהופקו" value={r.receipts.issued} hint={r.receipts.mock ? `${r.receipts.mock} מהן קבלות הדמה` : undefined} />
            <Stat label="תשלומים ללא קבלה" value={r.receipts.notIssued} tone={r.receipts.notIssued ? 'danger' : undefined} />
            <Stat label="משימות באיחור" value={r.tasks.overdue} tone={r.tasks.overdue ? 'danger' : undefined} />
          </StatGrid>

          <Grid>
            <Panel title="הכנסות לפי חודש">
              <DataTable
                rows={r.revenue.byMonth}
                rowKey={(m) => m.month}
                empty="אין נתוני הכנסות בתקופה"
                columns={[
                  { key: 'month', label: 'חודש', render: (m) => monthLabel(m.month) },
                  { key: 'expected', label: 'צפוי (דרישות)', render: (m) => formatILS(m.expected) },
                  { key: 'received', label: 'התקבל בפועל', render: (m) => <strong>{formatILS(m.received)}</strong> },
                ]}
              />
            </Panel>
            <Panel title="לידים לפי מקור">
              <DataTable
                rows={r.leads.bySource}
                rowKey={(l) => l.source}
                empty="אין לידים בתקופה"
                columns={[
                  { key: 'source', label: 'מקור', render: (l) => l.label },
                  { key: 'total', label: 'לידים', render: (l) => l.total },
                  { key: 'converted', label: 'הומרו', render: (l) => l.converted },
                  { key: 'rate', label: 'המרה', render: (l) => pct(l.total ? l.converted / l.total : 0) },
                ]}
              />
            </Panel>
            <Panel title="תיקים לפי סוג (נפתחו בתקופה)">
              <DataTable
                rows={r.cases.byType}
                rowKey={(c) => c.name}
                empty="לא נפתחו תיקים בתקופה"
                columns={[
                  { key: 'name', label: 'סוג', render: (c) => c.name },
                  { key: 'total', label: 'סה״כ', render: (c) => c.total },
                  { key: 'open', label: 'פתוחים', render: (c) => c.open },
                ]}
              />
            </Panel>
            <Panel title="תיקים לפי סטטוס (כרגע)">
              <DataTable
                rows={r.cases.byStatus}
                rowKey={(c) => c.label}
                empty="אין תיקים"
                columns={[
                  { key: 'label', label: 'סטטוס', render: (c) => <StatusBadge tone={c.tone}>{c.label}</StatusBadge> },
                  { key: 'count', label: 'תיקים', render: (c) => c.count },
                ]}
              />
            </Panel>
            <Panel title="עומס עבודה: משימות פתוחות לפי עדיפות">
              <DataTable
                rows={r.tasks.workload}
                rowKey={(w) => w.priority}
                empty="אין משימות פתוחות"
                columns={[
                  { key: 'p', label: 'עדיפות', render: (w) => w.label },
                  { key: 'open', label: 'פתוחות', render: (w) => w.open },
                  { key: 'overdue', label: 'באיחור', render: (w) => (w.overdue ? <StatusBadge tone="danger">{w.overdue}</StatusBadge> : 0) },
                ]}
              />
            </Panel>
            <Panel title="ייצוא CSV">
              <Muted>הקבצים כוללים מידע אישי של לקוחות. כל ייצוא נרשם ביומן הביקורת. שמרו אותם במקום מאובטח.</Muted>
              <Row>
                {EXPORTS.map((x) => (
                  <Button key={x.id} size="sm" variant="outline" onClick={() => exportCsv(x.id)}>
                    {x.label} <HiOutlineDownload aria-hidden="true" />
                  </Button>
                ))}
              </Row>
            </Panel>
          </Grid>
        </>
      )}
    </>
  );
}
