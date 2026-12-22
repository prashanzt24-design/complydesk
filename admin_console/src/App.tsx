import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { signOut } from "firebase/auth";
import { auth } from "./lib/firebase";
import { LookupsProvider } from "./lib/lookups";
import { SessionProvider, useSession } from "./lib/session";
import { Layout } from "./components/Layout";
import { Button, ErrorBox, Loading } from "./components/ui";
import { Login } from "./pages/Login";
import { SetPassword } from "./pages/SetPassword";
import { DashboardPage } from "./pages/Dashboard";
import { CompaniesPage, CompanyRoute } from "./pages/Companies";
import { UsersPage } from "./pages/Users";
import { ApprovalsPage, DefinitionDetailPage, DefinitionEditorPage, DefinitionsPage } from "./pages/Definitions";
import { ApplicabilityPage, RecommendationsPage, WorkflowPage } from "./pages/Operations";
import { ObligationsPage } from "./pages/Obligations";
import { LookupsPage, NotificationSettingsPage, SystemSettingsPage } from "./pages/Config";
import { ReferencesPage, TemplateEditorPage, TemplatesPage } from "./pages/Platform";
import { AuditPage, ImportExportPage } from "./pages/Records";
import { BillingPage, InvoicePage } from "./pages/Billing";
import { BusinessPage, BusinessSettingsPage, CustomerPage, CustomersPage, PaymentsPage } from "./pages/Business";
import { AboutPage, ContactPage, HomePage, PrivacyPage, RefundsPage, TermsPage } from "./pages/Public";
import { Onboarding, SignUpPage } from "./pages/SignUp";

function SuperOnly({ children }: { children: React.ReactNode }) {
  const { isSuperAdmin } = useSession();
  return isSuperAdmin ? <>{children}</> : <ErrorBox message="Only a Super Admin can open this page." />;
}

function Gate() {
  const { user, profile, loading, error, isSuperAdmin, companyId } = useSession();
  const { pathname } = useLocation();
  if (loading) return <Loading label="Signing in…" />;
  if (!user) return pathname === "/" ? <HomePage /> : <Login />;
  if (error) return <ErrorBox message={error} onRetry={() => window.location.reload()} />;
  // Signed up, but no organisation yet.
  if (!profile) return <Onboarding />;
  const adminSomewhere = Object.values(profile?.memberships ?? {}).some((m) => m.active !== false && m.roles?.includes("COMPANY_ADMIN"));
  if (profile.active === false || (!isSuperAdmin && !adminSomewhere)) {
    return (
      <div className="login">
        <div className="card login-card">
          <h1>No administrator access</h1>
          <p>{profile.active === false ? "Your account has been deactivated." : "The Admin console is for Super Admins and Company Admins. Use the ComplyDesk Android app for your compliance work."}</p>
          <Button onClick={() => signOut(auth)}>Sign out</Button>
        </div>
      </div>
    );
  }
  return (
    <LookupsProvider>
      <Layout>
        <Routes>
          <Route path="/" element={isSuperAdmin && !companyId ? <BusinessPage /> : <DashboardPage />} />
          <Route path="/companies" element={<CompaniesPage />} />
          <Route path="/companies/:id" element={<CompanyRoute />} />
          <Route path="/users" element={<UsersPage />} />
          <Route path="/definitions" element={<DefinitionsPage />} />
          <Route path="/definitions/new" element={<DefinitionEditorPage />} />
          <Route path="/definitions/:id" element={<DefinitionDetailPage />} />
          <Route path="/definitions/:id/edit" element={<DefinitionEditorPage />} />
          <Route path="/approvals" element={<ApprovalsPage />} />
          <Route path="/rules" element={<ApplicabilityPage />} />
          <Route path="/recommendations" element={<RecommendationsPage />} />
          <Route path="/obligations" element={<ObligationsPage />} />
          <Route path="/workflow" element={<WorkflowPage />} />
          <Route path="/templates" element={<SuperOnly><TemplatesPage /></SuperOnly>} />
          <Route path="/templates/:id" element={<SuperOnly><TemplateEditorPage /></SuperOnly>} />
          <Route path="/references" element={<SuperOnly><ReferencesPage /></SuperOnly>} />
          <Route path="/config/lookups" element={<SuperOnly><LookupsPage /></SuperOnly>} />
          <Route path="/config/system" element={<SuperOnly><SystemSettingsPage /></SuperOnly>} />
          <Route path="/config/notifications" element={<SuperOnly><NotificationSettingsPage /></SuperOnly>} />
          <Route path="/billing" element={<BillingPage />} />
          <Route path="/invoice/:id" element={<InvoicePage />} />
          <Route path="/business" element={<SuperOnly><BusinessPage /></SuperOnly>} />
          <Route path="/business/customers" element={<SuperOnly><CustomersPage /></SuperOnly>} />
          <Route path="/business/customers/:id" element={<SuperOnly><CustomerPage /></SuperOnly>} />
          <Route path="/business/payments" element={<SuperOnly><PaymentsPage /></SuperOnly>} />
          <Route path="/business/settings" element={<SuperOnly><BusinessSettingsPage /></SuperOnly>} />
          <Route path="/import-export" element={<ImportExportPage />} />
          <Route path="/audit" element={<AuditPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Layout>
    </LookupsProvider>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        {/* Opened from a login link, signed out: no session needed. */}
        <Route path="/set-password" element={<SetPassword />} />
        <Route path="/about" element={<AboutPage />} />
        <Route path="/contact" element={<ContactPage />} />
        <Route path="/terms" element={<TermsPage />} />
        <Route path="/privacy" element={<PrivacyPage />} />
        <Route path="/refunds" element={<RefundsPage />} />
        <Route path="/signup" element={<SessionProvider><SignUpPage /></SessionProvider>} />
        <Route
          path="*"
          element={
            <SessionProvider>
              <Gate />
            </SessionProvider>
          }
        />
      </Routes>
    </BrowserRouter>
  );
}
