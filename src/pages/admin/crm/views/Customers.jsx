import { useDeferredValue, useState } from 'react';
import { HiOutlinePlus } from 'react-icons/hi';
import { CUSTOMER_STATUSES, CUSTOMER_TYPES, options } from '@shared/crm/constants.js';
import { formatDate } from '@shared/crm/format.js';
import { openCrmFile, useCrm } from '../api';
import { CustomerDialog } from '../components/forms';
import { paths } from '../router';
import { Button, Card, CrmLink, DataTable, PageHeader, QueryState, SearchInput, SmallSelect, StatusBadge, Toolbar, useFeedback } from '../ui';

export default function Customers() {
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('active');
  const [type, setType] = useState('');
  const [creating, setCreating] = useState(false);
  const { toast } = useFeedback();
  const deferredQ = useDeferredValue(q);
  const customers = useCrm('customers', { q: deferredQ, status, type });

  return (
    <>
      <PageHeader
        title="לקוחות"
        actions={
          <>
            <Button size="sm" variant="outline" onClick={() =>
              openCrmFile('reports/export', { dataset: 'customers', from: '2000-01-01' }, { download: true, fileName: 'customers.csv' })
                .catch((e) => toast(e.message, 'error'))}>
              ייצוא CSV
            </Button>
            <Button size="sm" onClick={() => setCreating(true)}>
              לקוח חדש
              <HiOutlinePlus aria-hidden="true" />
            </Button>
          </>
        }
      />
      <Card>
        <Toolbar>
          <SearchInput
            type="search"
            aria-label="חיפוש לקוחות"
            placeholder="חיפוש לפי שם, טלפון, מייל או 4 ספרות ת.ז."
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <SmallSelect aria-label="סינון לפי סטטוס" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">כל הסטטוסים</option>
            {options.customerStatuses.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </SmallSelect>
          <SmallSelect aria-label="סינון לפי סוג לקוח" value={type} onChange={(e) => setType(e.target.value)}>
            <option value="">כל הסוגים</option>
            {options.customerTypes.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </SmallSelect>
        </Toolbar>
        <QueryState query={customers}>
          {(rows) => (
            <DataTable
              rows={rows}
              caption="רשימת לקוחות"
              empty={q ? 'לא נמצאו לקוחות מתאימים' : 'עדיין אין לקוחות. אפשר להוסיף לקוח או להמיר ליד.'}
              columns={[
                { key: 'name', label: 'שם', render: (c) => <CrmLink to={paths.customer(c.id)}>{c.full_name}</CrmLink> },
                { key: 'phone', label: 'טלפון', render: (c) => <span dir="ltr">{c.phone || '—'}</span> },
                { key: 'type', label: 'סוג', render: (c) => CUSTOMER_TYPES[c.customer_type] },
                { key: 'cases', label: 'תיקים פתוחים', render: (c) => (c.open_cases ? <StatusBadge tone="info">{c.open_cases}</StatusBadge> : '—') },
                { key: 'tasks', label: 'משימות פתוחות', render: (c) => c.open_tasks || '—' },
                { key: 'tags', label: 'תגיות', render: (c) => (c.tags?.length ? c.tags.join(', ') : '—') },
                { key: 'status', label: 'סטטוס', render: (c) => <StatusBadge tone={c.status === 'active' ? 'success' : 'neutral'}>{CUSTOMER_STATUSES[c.status]}</StatusBadge> },
                { key: 'created', label: 'נוצר', render: (c) => formatDate(c.created_at) },
              ]}
            />
          )}
        </QueryState>
      </Card>
      {creating && <CustomerDialog open onClose={() => setCreating(false)} />}
    </>
  );
}
