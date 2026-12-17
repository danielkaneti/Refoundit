import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { sessionKey, useSession } from './api/auth';
import { UNAUTHORIZED_EVENT } from './api/client';
import AdminShell from './components/AdminShell';
import DocsView from './components/DocsView';
import LoginForm from './components/LoginForm';
import NewDocView from './components/NewDocView';
import TemplateEditor from './components/TemplateEditor';
import TemplatesView from './components/TemplatesView';
import SettingsView from './components/SettingsView';
import BundleBuilder from './components/bundle/BundleBuilder';
import TaxCalculatorView from './components/tax/TaxCalculatorView';
import { Muted } from './components/styles';
import { isCrmPath, navigate as crmNavigate } from './crm/router';

// The CRM is the only URL-routed area (/admin/crm/*); it loads on demand.
const CrmView = lazy(() => import('./crm'));
const initialView = () => (isCrmPath() ? { name: 'crm' } : { name: 'docs' });

/**
 * Single-user admin portal at /admin.
 * view: 'docs' | 'newDoc' | 'bundle' | 'templates' | 'editTemplate' | 'settings' | 'taxCalculator' | 'crm'
 */
export default function AdminApp() {
  const queryClient = useQueryClient();
  const session = useSession();
  const [view, setView] = useState(initialView);

  useEffect(() => {
    document.title = 'פורטל ניהול | REFOUNDIT';
    const handleUnauthorized = () => queryClient.invalidateQueries({ queryKey: sessionKey });
    window.addEventListener(UNAUTHORIZED_EVENT, handleUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, handleUnauthorized);
  }, [queryClient]);

  // Browser back / forward between /admin and /admin/crm/*.
  useEffect(() => {
    const syncWithUrl = () =>
      setView((current) => {
        if (isCrmPath()) return current.name === 'crm' ? current : { name: 'crm' };
        return current.name === 'crm' ? { name: 'docs' } : current;
      });
    window.addEventListener('popstate', syncWithUrl);
    return () => window.removeEventListener('popstate', syncWithUrl);
  }, []);

  const showDocs = useCallback(() => setView({ name: 'docs' }), []);
  const showNewDoc = useCallback(() => setView({ name: 'newDoc' }), []);
  const showTemplates = useCallback(() => setView({ name: 'templates' }), []);
  const editTemplate = useCallback((templateId) => setView({ name: 'editTemplate', templateId }), []);
  const handleTabChange = useCallback((tab) => {
    if (tab === 'crm') {
      crmNavigate('/');
    } else if (isCrmPath()) {
      window.history.pushState({}, '', '/admin');
    }
    setView({ name: tab });
  }, []);

  // From a CRM customer / case: open the existing signing screen pre-linked to them.
  const newSigningDocFor = useCallback((customer, caseItem) => {
    window.history.pushState({}, '', '/admin');
    setView({ name: 'newDoc', customer, caseItem });
  }, []);

  if (session.isLoading) return <Muted role="status">טוען…</Muted>;
  if (!session.data?.authenticated) return <LoginForm />;

  const activeTab =
    view.name === 'editTemplate' ? 'templates' : view.name === 'newDoc' ? 'docs' : view.name;

  return (
    <AdminShell activeTab={activeTab} onTabChange={handleTabChange}>
      {view.name === 'docs' && <DocsView onNew={showNewDoc} />}
      {view.name === 'newDoc' && (
        <NewDocView onDone={showDocs} crmCustomer={view.customer} crmCase={view.caseItem} />
      )}
      {view.name === 'templates' && <TemplatesView onEdit={editTemplate} />}
      {view.name === 'editTemplate' && <TemplateEditor templateId={view.templateId} onBack={showTemplates} />}
      {view.name === 'settings' && <SettingsView />}
      {view.name === 'bundle' && <BundleBuilder />}
      {view.name === 'taxCalculator' && <TaxCalculatorView />}
      {view.name === 'crm' && (
        <Suspense fallback={<Muted role="status">טוען…</Muted>}>
          <CrmView onNewSigningDoc={newSigningDocFor} />
        </Suspense>
      )}
    </AdminShell>
  );
}
