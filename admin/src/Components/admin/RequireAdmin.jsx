import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../../lib/AuthContext'

function RoleGuard({ children, allowedRoles }) {
  const { user, isAuthenticated, initializing } = useAuth()
  const location = useLocation()

  if (initializing) {
    return <div className="admin-session-check" role="status" aria-label="Loading admin workspace" />
  }

  if (!isAuthenticated) {
    return <Navigate to="/admin/login" replace state={{ from: location }} />
  }

  const role = user?.role?.toLowerCase()
  if (!allowedRoles.includes(role)) {
    return <Navigate to={role === "staff" || role === "admin" || role === "superadmin" ? "/admin" : "/admin/login"} replace />
  }

  return children
}

export function RequireStaff({ children }) {
  return <RoleGuard allowedRoles={["staff", "admin", "superadmin"]}>{children}</RoleGuard>
}

function RequireAdmin({ children }) {
  return <RoleGuard allowedRoles={["admin", "superadmin"]}>{children}</RoleGuard>
}

export function RequireSuperAdmin({ children }) {
  return <RoleGuard allowedRoles={["superadmin"]}>{children}</RoleGuard>
}

export default RequireAdmin
