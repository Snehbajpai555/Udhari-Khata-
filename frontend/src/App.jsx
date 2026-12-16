import SuperAdmin from "./Pages/SuperAdmin";
import TeamRoles from "./Pages/TeamRoles";
import FollowUps from "./Pages/FollowUps";
import AdminDashboard from "./Pages/AdminDashboard";
import { MotionConfig } from "motion/react";
import { useEffect } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation, useSearchParams } from "react-router-dom";
import { AuthProvider } from "./contexts/AuthContext.jsx";
import { useAuth } from "./contexts/auth-context.js";
import Landing from "./Pages/Landing.jsx";
import Login from "./Pages/Login.jsx";
import Signup from "./Pages/Signup.jsx";
import { Dashboard } from "./Pages/Dashboard.jsx";
import Parties from "./Pages/Parties.jsx";
import Transaction from "./Pages/transaction.jsx";
import Inventory from "./Pages/Inventory.jsx";
import BusinessOperations from "./Pages/BusinessOperations.jsx";
import Cashbook from "./Pages/Cashbook.jsx";
import Reports from "./Pages/Reports.jsx";
import Settings from "./Pages/Settings.jsx";
import Plans from "./Pages/Plans.jsx";
import AppLayout from "./Components/AppLayout.jsx";
import { getBusinessFeatures } from "./utils/businessTypes.js";
import { rememberAffiliateReferralCode } from "./utils/referralAttribution.js";

function ReferralCodeCapture() {
  const { search } = useLocation();

  useEffect(() => {
    const referralCode = new URLSearchParams(search).get("ref");
    if (referralCode) rememberAffiliateReferralCode(referralCode);
  }, [search]);

  return null;
}

function InventoryRoute() {
  const { session } = useAuth();
  const businessType = session?.shop?.businessType || session?.user?.role || "retailer";
  return getBusinessFeatures(businessType).showInventory
    ? <Inventory />
    : <Navigate to="/transactions" replace />;
}

function TransactionRoute() {
  const [searchParams] = useSearchParams();
  const permissions = searchParams.get("view") === "billing"
    ? ["transactions", "customers", "inventory"]
    : ["transactions"];
  return <PermissionRoute permissions={permissions}><Transaction /></PermissionRoute>;
}

function BusinessOperationsRoute() {
  const { session } = useAuth();
  const businessType = session?.shop?.businessType || session?.user?.role || "retailer";
  return getBusinessFeatures(businessType).operationType
    ? <BusinessOperations />
    : <Navigate to="/transactions" replace />;
}

function ProtectedRoute({ children }) {
  const { isAuthenticated, loading } = useAuth();
  if (loading) {
    return <div className="flex min-h-screen items-center justify-center text-sm font-semibold text-slate-500">Loading your shop…</div>;
  }
  return isAuthenticated ? children : <Navigate to="/login" replace />;
}

function PermissionRoute({ permissions = [], role, children }) {
  const { session } = useAuth();
  const hasPermissions = permissions.every((permission) => session?.shop?.permissions?.[permission] === true);
  const hasRole = !role || session?.shop?.role === role;
  return hasPermissions && hasRole
    ? children
    : <Navigate to="/access-denied" replace />;
}

function AccessDenied() {
  return (
    <AppLayout title="Access restricted" subtitle="Your company membership does not allow this section">
      <section className="mx-auto mt-10 max-w-xl rounded-xl border border-slate-200 bg-white p-8 text-center">
        <h1 className="text-xl font-bold text-[#172B4D]">You don’t have access to this section</h1>
        <p className="mt-2 text-sm leading-6 text-slate-500">Ask your company Owner to enable the required permission for your membership.</p>
      </section>
    </AppLayout>
  );
}

function GuestRoute({ children }) {
  const { isAuthenticated, loading } = useAuth();
  if (loading) return null;
  return isAuthenticated ? <Navigate to="/dashboard" replace /> : children;
}

function App() {
  return (
    <BrowserRouter>
      <ReferralCodeCapture />
      <AuthProvider>
        <MotionConfig reducedMotion="user">
          <Routes>
            <Route path="/" element={<GuestRoute><Landing /></GuestRoute>} />
            <Route path="/login" element={<GuestRoute><Login /></GuestRoute>} />
            <Route path="/signup" element={<GuestRoute><Signup /></GuestRoute>} />
            <Route path="/dashboard" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
            <Route path="/access-denied" element={<ProtectedRoute><AccessDenied /></ProtectedRoute>} />
            <Route path="/parties" element={<ProtectedRoute><PermissionRoute permissions={['customers', 'inventory']}><Parties /></PermissionRoute></ProtectedRoute>} />
            <Route path="/customers" element={<ProtectedRoute><PermissionRoute permissions={['customers', 'inventory']}><Navigate to="/parties?type=debtor" replace /></PermissionRoute></ProtectedRoute>} />
            <Route path="/transactions" element={<ProtectedRoute><TransactionRoute /></ProtectedRoute>} />
            <Route path="/inventory" element={<ProtectedRoute><PermissionRoute permissions={['inventory']}><InventoryRoute /></PermissionRoute></ProtectedRoute>} />
            <Route path="/business-operations" element={<ProtectedRoute><PermissionRoute permissions={['transactions', 'inventory']}><BusinessOperationsRoute /></PermissionRoute></ProtectedRoute>} />
            <Route path="/billing" element={<ProtectedRoute><PermissionRoute permissions={['transactions', 'customers', 'inventory']}><Navigate to="/transactions?view=billing" replace /></PermissionRoute></ProtectedRoute>} />
            <Route path="/cashbook" element={<ProtectedRoute><PermissionRoute permissions={['customers', 'inventory', 'transactions']}><Cashbook /></PermissionRoute></ProtectedRoute>} />
            <Route path="/suppliers" element={<ProtectedRoute><PermissionRoute permissions={['customers', 'inventory']}><Navigate to="/parties?type=creditor" replace /></PermissionRoute></ProtectedRoute>} />
            <Route path="/reports" element={<ProtectedRoute><PermissionRoute permissions={['reports']}><Reports /></PermissionRoute></ProtectedRoute>} />
            <Route path="/settings" element={<ProtectedRoute><PermissionRoute permissions={['settings']} role="Owner"><Settings /></PermissionRoute></ProtectedRoute>} />
            <Route path="/plans" element={<ProtectedRoute><PermissionRoute permissions={['settings']} role="Owner"><Plans /></PermissionRoute></ProtectedRoute>} />
            <Route path="/admin" element={<ProtectedRoute><PermissionRoute permissions={['settings']} role="Owner"><AdminDashboard /></PermissionRoute></ProtectedRoute>} />
            <Route path="/admin/super" element={<ProtectedRoute><PermissionRoute permissions={['settings']} role="Owner"><SuperAdmin /></PermissionRoute></ProtectedRoute>} />
            <Route path="/admin/team" element={<ProtectedRoute><PermissionRoute permissions={['settings']} role="Owner"><TeamRoles /></PermissionRoute></ProtectedRoute>} />
            <Route path="/admin/followups" element={<ProtectedRoute><PermissionRoute permissions={['settings']} role="Owner"><FollowUps /></PermissionRoute></ProtectedRoute>} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </MotionConfig>
      </AuthProvider>
    </BrowserRouter>
  );
}
export default App;