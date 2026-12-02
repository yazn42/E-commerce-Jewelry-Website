import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import "./App.css";
import "./AdminTypography.css";
import { AuthProvider, useAuth } from "./lib/AuthContext";
import RequireAdmin, { RequireStaff, RequireSuperAdmin } from "./Components/admin/RequireAdmin";
import Sidebar from "./Components/admin/Sidebar";
import Login from "./pages/admin/Login";
import Dashboard from "./pages/admin/Dashboard";
import Products from "./pages/admin/Products";
import Categories from "./pages/admin/Categories"
import Orders from "./pages/admin/Orders";
import Inventory from "./pages/admin/Inventory";
import AdminManagement from "./pages/admin/AdminManagement";
import Analytics from "./pages/admin/Analytics";
import Coupons from "./pages/admin/Coupons";
import Customers from "./pages/admin/Customers";
import Reviews from "./pages/admin/Reviews";
import Referrals from "./pages/admin/Referrals";
import Rentals from "./pages/admin/Rentals"

function Profile() {
  return <h1>Profile Page</h1>;
}

function PanelLayout({ children }) {
  return (
    <>
      <Sidebar />
      <main className="main-content">{children}</main>
    </>
  );
}

function StaffLayout({ children }) {
  return <RequireStaff><PanelLayout>{children}</PanelLayout></RequireStaff>;
}

function AdminLayout({ children }) {
  return <RequireAdmin><PanelLayout>{children}</PanelLayout></RequireAdmin>;
}

function SuperAdminLayout({ children }) {
  return <RequireSuperAdmin><PanelLayout>{children}</PanelLayout></RequireSuperAdmin>;
}

function RootRedirect() {
  const { isAuthenticated, initializing } = useAuth();

  if (initializing) {
    return <div className="admin-session-check" role="status" aria-label="Loading admin workspace" />;
  }

  return <Navigate to={isAuthenticated ? "/admin" : "/admin/login"} replace />;
}

function App() {
  return (
    <AuthProvider>
      <BrowserRouter>

        <Routes>

          <Route path="/" element={<RootRedirect />} />
          <Route path="/admin/login" element={<Login />} />

          <Route
            path="/admin"
            element={<StaffLayout><Dashboard /></StaffLayout>}
          />
          <Route
            path="/admin/dashboard"
            element={<StaffLayout><Dashboard /></StaffLayout>}
          />

          <Route
            path="/admin/products"
            element={<StaffLayout><Products /></StaffLayout>}
          />
          <Route
            path="/admin/categories"
            element={<StaffLayout><Categories /></StaffLayout>}
          />

          <Route
            path="/admin/orders"
            element={<StaffLayout><Orders /></StaffLayout>}
          />

          <Route
            path="/admin/inventory"
            element={<StaffLayout><Inventory /></StaffLayout>}
          />

          <Route
            path="/admin/customers"
            element={<StaffLayout><Customers /></StaffLayout>}
          />

          <Route
            path="/admin/Profile"
            element={<AdminLayout><Profile /></AdminLayout>}
          />

          <Route
            path="/admin/admin-management"
            element={<SuperAdminLayout><AdminManagement /></SuperAdminLayout>}
          />

          <Route
            path="/admin/analytics"
            element={<SuperAdminLayout><Analytics /></SuperAdminLayout>}
          />

          <Route
            path="/admin/coupons"
            element={<AdminLayout><Coupons /></AdminLayout>}
          />

          <Route
            path="/admin/reviews"
            element={<StaffLayout><Reviews /></StaffLayout>}
          />

          <Route
            path="/admin/referrals"
            element={<StaffLayout><Referrals /></StaffLayout>}
          />

          <Route
            path="/admin/rentals"
            element={<StaffLayout><Rentals /></StaffLayout>}
          />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>

      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
