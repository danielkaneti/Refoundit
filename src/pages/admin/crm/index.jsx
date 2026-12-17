// "ניהול עסק" — the CRM, rendered inside the existing AdminShell (same header, login, theme).
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import styled, { css } from 'styled-components';
import { crmApi } from './api';
import { navigate, paths, useCrmRoute } from './router';
import { ErrorText, FeedbackProvider, Loading, Muted, SearchInput } from './ui';

const Dashboard = lazy(() => import('./views/Dashboard'));
const Customers = lazy(() => import('./views/Customers'));
const CustomerProfile = lazy(() => import('./views/CustomerProfile'));
const Cases = lazy(() => import('./views/Cases'));
const CaseDetail = lazy(() => import('./views/CaseDetail'));
const Leads = lazy(() => import('./views/Leads').then((m) => ({ default: m.Leads })));
const LeadDetail = lazy(() => import('./views/Leads').then((m) => ({ default: m.LeadDetail })));
const Tasks = lazy(() => import('./views/Modules').then((m) => ({ default: m.Tasks })));
const Documents = lazy(() => import('./views/Modules').then((m) => ({ default: m.Documents })));
const Payments = lazy(() => import('./views/Modules').then((m) => ({ default: m.Payments })));
const Reports = lazy(() => import('./views/Reports'));
const Settings = lazy(() => import('./views/Settings'));

const SECTIONS = [
  { id: 'dashboard', label: 'לוח בקרה', to: paths.dashboard() },
  { id: 'customers', label: 'לקוחות', to: paths.customers() },
  { id: 'leads', label: 'לידים', to: paths.leads() },
  { id: 'cases', label: 'תיקים', to: paths.cases() },
  { id: 'tasks', label: 'משימות', to: paths.tasks() },
  { id: 'documents', label: 'מסמכים', to: paths.documents() },
  { id: 'payments', label: 'תשלומים', to: paths.payments() },
  { id: 'reports', label: 'דוחות', to: paths.reports() },
  { id: 'settings', label: 'הגדרות', to: paths.settings() },
];

const Bar = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 24px;
  padding-bottom: 12px;
  border-bottom: 1px solid ${({ theme }) => theme.colors.gray200};
`;

const SubNav = styled.nav`
  display: flex;
  gap: 4px;
  overflow-x: auto;
  max-width: 100%;
  scrollbar-width: thin;
`;

const SubTab = styled.a`
  white-space: nowrap;
  padding: 8px 14px;
  border-radius: ${({ theme }) => theme.radii.sm};
  font-size: 15px;
  font-weight: 600;
  color: ${({ theme }) => theme.colors.gray500};

  &:hover {
    color: ${({ theme }) => theme.colors.navy};
    background: ${({ theme }) => theme.colors.gray100};
  }

  ${({ $active, theme }) =>
    $active &&
    css`
      color: ${theme.colors.navy};
      background: rgba(0, 180, 160, 0.12);
    `}
`;

const SearchWrap = styled.div`
  position: relative;

  ul {
    position: absolute;
    inset-inline-end: 0;
    top: calc(100% + 4px);
    width: 320px;
    z-index: 20;
    list-style: none;
    background: ${({ theme }) => theme.colors.white};
    border-radius: ${({ theme }) => theme.radii.md};
    box-shadow: ${({ theme }) => theme.shadows.lg};
    padding: 6px;
  }

  button {
    width: 100%;
    text-align: right;
    background: none;
    border: none;
    padding: 8px 10px;
    border-radius: ${({ theme }) => theme.radii.sm};
    cursor: pointer;
    font-family: inherit;
    font-size: 14px;

    &:hover,
    &:focus-visible {
      background: ${({ theme }) => theme.colors.gray100};
    }
  }
`;

function QuickSearch() {
  const [q, setQ] = useState('');
  const [results, setResults] = useState(null);
  const wrapRef = useRef(null);

  useEffect(() => {
    if (q.trim().length < 2) {
      setResults(null);
      return undefined;
    }
    const timer = setTimeout(() => crmApi.get('search', { q }).then(setResults).catch(() => setResults(null)), 250);
    return () => clearTimeout(timer);
  }, [q]);

  useEffect(() => {
    const close = (e) => !wrapRef.current?.contains(e.target) && setResults(null);
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, []);

  const go = (to) => {
    setQ('');
    setResults(null);
    navigate(to);
  };
  const items = results ? [...results.customers.map((c) => ({ ...c, kind: 'customer' })), ...results.leads.map((l) => ({ ...l, kind: 'lead' }))] : [];

  return (
    <SearchWrap ref={wrapRef}>
      <SearchInput
        type="search"
        aria-label="חיפוש מהיר של לקוח או ליד"
        placeholder="חיפוש מהיר: שם / טלפון"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && setResults(null)}
      />
      {results && (
        <ul>
          {items.length === 0 && <li><Muted style={{ padding: 8 }}>לא נמצאו תוצאות</Muted></li>}
          {items.map((item) => (
            <li key={`${item.kind}-${item.id}`}>
              <button type="button" onClick={() => go(item.kind === 'customer' ? paths.customer(item.id) : paths.lead(item.id))}>
                {item.full_name}
                <Muted as="span" style={{ fontSize: 12 }}> · {item.kind === 'customer' ? 'לקוח' : 'ליד'}{item.phone ? ` · ${item.phone}` : ''}</Muted>
              </button>
            </li>
          ))}
        </ul>
      )}
    </SearchWrap>
  );
}

function CrmRoutes({ onNewSigningDoc }) {
  const { section, id } = useCrmRoute();
  switch (section) {
    case 'dashboard':
      return <Dashboard />;
    case 'customers':
      return id ? <CustomerProfile key={id} id={id} onNewSigningDoc={onNewSigningDoc} /> : <Customers />;
    case 'leads':
      return id ? <LeadDetail key={id} id={id} /> : <Leads />;
    case 'cases':
      return id ? <CaseDetail key={id} id={id} onNewSigningDoc={onNewSigningDoc} /> : <Cases />;
    case 'tasks':
      return <Tasks />;
    case 'documents':
      return <Documents />;
    case 'payments':
      return <Payments />;
    case 'reports':
      return <Reports />;
    case 'settings':
      return <Settings />;
    default:
      return <ErrorText role="alert">הדף לא נמצא</ErrorText>;
  }
}

/**
 * @param {{ onNewSigningDoc?: (customer, caseItem?) => void }} props
 *   opens the existing "new signing document" screen pre-linked to a customer
 */
export default function CrmView({ onNewSigningDoc }) {
  const { section } = useCrmRoute();

  useEffect(() => {
    document.title = 'ניהול עסק | REFOUNDIT';
    return () => {
      document.title = 'פורטל ניהול | REFOUNDIT';
    };
  }, []);

  return (
    <FeedbackProvider>
      <Bar>
        <SubNav aria-label="ניווט ניהול עסק">
          {SECTIONS.map((s) => (
            <SubTab
              key={s.id}
              href={`/admin/crm${s.to === '/' ? '' : s.to}`}
              $active={section === s.id}
              aria-current={section === s.id ? 'page' : undefined}
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey) return;
                e.preventDefault();
                navigate(s.to);
              }}
            >
              {s.label}
            </SubTab>
          ))}
        </SubNav>
        <QuickSearch />
      </Bar>
      <Suspense fallback={<Loading />}>
        <CrmRoutes onNewSigningDoc={onNewSigningDoc} />
      </Suspense>
    </FeedbackProvider>
  );
}
