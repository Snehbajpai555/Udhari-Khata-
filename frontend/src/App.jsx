import { MotionConfig } from "motion/react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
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
import { getBusinessFeatures } from "./utils/businessTypes.js";

function InventoryRoute() {
  const { session } = useAuth();
  const businessType = session?.shop?.businessType || session?.user?.role || "retailer";
  return getBusinessFeatures(businessType).showInventory
    ? <Inventory />
    : <Navigate to="/transactions" replace />;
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

function GuestRoute({ children }) {
  const { isAuthenticated, loading } = useAuth();
  if (loading) return null;
  return isAuthenticated ? <Navigate to="/dashboard" replace /> : children;
}

function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <MotionConfig reducedMotion="user">
          <Routes>
            <Route path="/" element={<GuestRoute><Landing /></GuestRoute>} />
            <Route path="/login" element={<GuestRoute><Login /></GuestRoute>} />
            <Route path="/signup" element={<GuestRoute><Signup /></GuestRoute>} />
            <Route path="/dashboard" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
            <Route path="/parties" element={<ProtectedRoute><Parties /></ProtectedRoute>} />
            <Route path="/customers" element={<ProtectedRoute><Navigate to="/parties?type=debtor" replace /></ProtectedRoute>} />
            <Route path="/transactions" element={<ProtectedRoute><Transaction /></ProtectedRoute>} />
            <Route path="/inventory" element={<ProtectedRoute><InventoryRoute /></ProtectedRoute>} />
            <Route path="/business-operations" element={<ProtectedRoute><BusinessOperationsRoute /></ProtectedRoute>} />
            <Route path="/billing" element={<ProtectedRoute><Navigate to="/transactions?view=billing" replace /></ProtectedRoute>} />
            <Route path="/cashbook" element={<ProtectedRoute><Cashbook /></ProtectedRoute>} />
            <Route path="/suppliers" element={<ProtectedRoute><Navigate to="/parties?type=creditor" replace /></ProtectedRoute>} />
            <Route path="/reports" element={<ProtectedRoute><Reports /></ProtectedRoute>} />
            <Route path="/settings" element={<ProtectedRoute><Settings /></ProtectedRoute>} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </MotionConfig>
      </AuthProvider>
    </BrowserRouter>
  );
}
export default App;
