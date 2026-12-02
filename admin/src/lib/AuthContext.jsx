import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

import {
  api,
  clearSession,
  errorMessage,
  getStoredUser,
  getToken,
  setSession,
} from "./api";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() =>
    getToken() ? getStoredUser() : null
  );

  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [initializing, setInitializing] = useState(true);

  useEffect(() => {
    let active = true;
    const token = getToken();
    const storedUser = getStoredUser();

    const handleSessionExpired = () => {
      clearSession();
      if (active) setUser(null);
    };

    window.addEventListener("admin-session-expired", handleSessionExpired);

    const validateSession = async () => {
      if (!token || !storedUser) {
        clearSession();
        if (active) {
          setUser(null);
          setInitializing(false);
        }
        return;
      }

      const role = storedUser.role?.toLowerCase();
      if (!["staff", "admin", "superadmin"].includes(role)) {
        clearSession();
        if (active) {
          setUser(null);
          setInitializing(false);
        }
        return;
      }

      try {
        await api.get(role === "staff" ? "/staff/dashboard" : "/admin/dashboard");
      } catch (err) {
        if (err.status === 401) {
          clearSession();
          if (active) setUser(null);
        }
      } finally {
        if (active) setInitializing(false);
      }
    };

    validateSession();

    return () => {
      active = false;
      window.removeEventListener("admin-session-expired", handleSessionExpired);
    };
  }, []);

  const login = useCallback(async (username, password) => {
    setLoading(true);
    setError("");
    clearSession();
    setUser(null);

    try {
      const data = await api.post("/auth/login", {
        username,
        password,
      });

      // Backend returns user fields directly:
      // { _id, name, email, username, role, token }
      const { token, ...loggedInUser } = data;

      const role = loggedInUser.role?.toLowerCase();

      if (
        role !== "staff" &&
        role !== "admin" &&
        role !== "superadmin"
      ) {
        throw new Error("This account does not have access to the admin panel.");
      }

      loggedInUser.role = role;
      setSession(token, loggedInUser);
      setUser(loggedInUser);

      return loggedInUser;
    } catch (err) {
      const message = errorMessage(err);
      setError(message);
      throw new Error(message, { cause: err });
    } finally {
      setLoading(false);
    }
  }, []);

  const logout = useCallback(async () => {
    try {
      if (getToken()) {
        await api.post("/auth/logout");
      }
    } catch {
      // Local logout still succeeds if the API request fails.
    }

    clearSession();
    setUser(null);
  }, []);

  const value = useMemo(
    () => ({
      user,
      isAuthenticated: Boolean(user),
      initializing,
      login,
      logout,
      error,
      loading,
    }),
    [user, initializing, login, logout, error, loading]
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }

  return context;
}