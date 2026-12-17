import { useState } from 'react';
import { HiOutlinePencil } from 'react-icons/hi';
import { formatDate } from '@shared/crm/format.js';
import { crmApi, useCrm, useCrmConfig, useCrmMutation } from '../api';
import { CaseStatusBadge, caseTitle, CommunicationList, Timeline } from '../components/common';
import { TaskDialog } from '../components/forms';
import { AddDocumentDialog, DocumentTable, PaymentList, TaskTable, withReceipts } from '../components/lists';
import { LogCommunicationDialog, MessageDialog } from '../components/messaging';
import { paths } from '../router';
import {
  Button,
  CrmLink,
  Dialog,
  EntityForm,
  ErrorText,
  FieldLabel,
  Grid,
  IconButton,
  KeyValues,
  Loading,
  Muted,
  Notes,
  PageHeader,
  Panel,
  Row,
  SmallSelect,
  StatusBadge,
  useAction,
  useFeedback,
} from '../ui';

export default function CaseDetail({ id, onNewSigningDoc }) {
  const detail = useCrm(`cases/${id}`);
  const config = useCrmConfig();
  const [dialog, setDialog] = useState(null);
  const run = useAction();
  const { toast } = useFeedback();
  const setStatus = useCrmMutation((status) => crmApi.post(`cases/${id}/status`, { status }));
  const update = useCrmMutation((body) => crmApi.patch(`cases/${id}`, body));

  if (detail.isLoading) return <Loading />;
  if (detail.error) return <ErrorText role="alert">{detail.error.message}</ErrorText>;
  const { case: item, customer, documents, tasks, payments, receipts, communications, timeline } = detail.data;
  const close = () => setDialog(null);
  const target = { customer_id: customer.id, case_id: item.id };
  const required = documents.filter((d) => d.required);
  const approved = required.filter((d) => d.status === 'approved').length;
  const missing = required.filter((d) => ['requested', 'missing', 'rejected', 'expired'].includes(d.status)).length;

  return (
    <>
      <Muted style={{ marginBottom: 8 }}>
        <CrmLink to={paths.customers()}>לקוחות</CrmLink> / <CrmLink to={paths.customer(customer.id)}>{customer.full_name}</CrmLink> / {caseTitle(item)}
      </Muted>
      <PageHeader
        title={`${caseTitle(item)}: ${customer.full_name}`}
        subtitle={`נפתח ב-${formatDate(item.created_at)}`}
        actions={
          <>
            <Button size="sm" variant="whatsapp" onClick={() => setDialog('whatsapp')}>
              {missing ? 'בקשת מסמכים בוואטסאפ' : 'וואטסאפ'}
            </Button>
            <Button size="sm" variant="outline" onClick={() => setDialog('email')}>מייל</Button>
            {onNewSigningDoc && (
              <Button size="sm" variant="outline" onClick={() => onNewSigningDoc(customer, item)}>מסמך לחתימה</Button>
            )}
          </>
        }
      />

      <Grid>
        <Panel
          title="פרטי התיק"
          actions={
            <IconButton type="button" onClick={() => setDialog('edit')} aria-label="עריכת פרטי התיק">
              <HiOutlinePencil aria-hidden="true" /> עריכה
            </IconButton>
          }
        >
          <div>
            <FieldLabel htmlFor="case-status">סטטוס</FieldLabel>
            <Row>
              <SmallSelect
                id="case-status"
                value={item.status}
                onChange={(e) => run(() => setStatus.mutateAsync(e.target.value), 'הסטטוס עודכן')}
                disabled={setStatus.isPending}
              >
                {config.data?.statuses
                  .filter((s) => s.active || s.key === item.status)
                  .map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
              </SmallSelect>
              <CaseStatusBadge item={item} />
            </Row>
          </div>
          <KeyValues>
            <dt>לקוח</dt>
            <dd><CrmLink to={paths.customer(customer.id)}>{customer.full_name}</CrmLink></dd>
            <dt>סוג</dt>
            <dd>{item.case_type_name}</dd>
            <dt>שנת מס</dt>
            <dd>{item.tax_year ?? '—'}</dd>
            <dt>תאריך יעד</dt>
            <dd>{formatDate(item.target_date)}</dd>
            <dt>מסמכי חובה</dt>
            <dd>
              <StatusBadge tone={missing ? 'warning' : approved === required.length && required.length ? 'success' : 'info'}>
                {approved}/{required.length} אושרו
              </StatusBadge>
            </dd>
          </KeyValues>
          <div>
            <Muted>הערות</Muted>
            <Notes>{item.notes || '—'}</Notes>
          </div>
        </Panel>

        <Panel title="משימות" count={tasks.filter((t) => !['completed', 'cancelled'].includes(t.status)).length}
          actions={<Button size="sm" variant="outline" onClick={() => setDialog('task')}>משימה חדשה</Button>}>
          <TaskTable tasks={tasks} showOwner={false} />
        </Panel>
      </Grid>

      <Panel title="מסמכים נדרשים" count={missing} tone="warning"
        actions={<Button size="sm" variant="outline" onClick={() => setDialog('document')}>מסמך נוסף</Button>}>
        <Muted>כשכל מסמכי החובה מאושרים, אוטומציית &quot;בדיקה מקצועית&quot; מעבירה את התיק לבדיקה ויוצרת משימה.</Muted>
        <DocumentTable documents={documents} empty="אין מסמכים בתיק" />
      </Panel>

      <div style={{ height: 20 }} />
      <Grid>
        <Panel title="תשלומים">
          <PaymentList payments={withReceipts(payments, receipts)} customer={customer} caseId={item.id} />
        </Panel>
        <Panel title="תקשורת" actions={<IconButton type="button" onClick={() => setDialog('log')}>תיעוד שיחה</IconButton>}>
          <CommunicationList items={communications} />
        </Panel>
      </Grid>

      <Panel title="היסטוריית התיק">
        <Timeline events={timeline} />
      </Panel>

      {dialog === 'edit' && (
        <Dialog open onClose={close} title="עריכת תיק" width={560}>
          <EntityForm
            fields={[
              { name: 'tax_year', label: 'שנת מס', type: 'number' },
              { name: 'target_date', label: 'תאריך יעד', type: 'date' },
              { name: 'notes', label: 'הערות', type: 'textarea' },
            ]}
            initial={{ tax_year: item.tax_year ?? '', target_date: item.target_date ?? '', notes: item.notes }}
            onCancel={close}
            onSubmit={async (values) => {
              await update.mutateAsync({ ...values, tax_year: values.tax_year === '' ? null : values.tax_year, target_date: values.target_date || null });
              toast('התיק עודכן');
              close();
            }}
          />
        </Dialog>
      )}
      {dialog === 'task' && <TaskDialog open defaults={{ customer, case_id: item.id }} onClose={close} />}
      {dialog === 'document' && <AddDocumentDialog open customerId={customer.id} caseId={item.id} onClose={close} />}
      {dialog === 'whatsapp' && (
        <MessageDialog open channel="whatsapp" target={target} defaultCategory={missing ? 'documents' : 'status'} onClose={close} />
      )}
      {dialog === 'email' && (
        <MessageDialog open channel="email" target={target} defaultCategory={missing ? 'documents' : 'status'} onClose={close} />
      )}
      {dialog === 'log' && <LogCommunicationDialog open target={target} onClose={close} />}
    </>
  );
}
