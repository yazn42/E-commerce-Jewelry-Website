import { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Eye, EyeOff, Gem } from "lucide-react";
import { useAuth } from "../../lib/AuthContext";
import "./Login.css";

function Login() {
  const { login, loading } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [formError, setFormError] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});

  const handleSubmit = async (event) => {
    event.preventDefault();
    setFormError("");
    const nextErrors = {};
    if (!username.trim()) nextErrors.username = "Username is required.";
    if (!password) nextErrors.password = "Password is required.";
    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    try {
      await login(username.trim(), password);
      const redirectTo = location.state?.from?.pathname || "/admin";
      navigate(redirectTo, { replace: true });
    } catch (err) {
      setFormError(err.message || "Unable to log in. Please try again.");
    }
  };

  const handleFieldChange = (field, value) => {
    if (field === "username") setUsername(value);
    else setPassword(value);
    setFieldErrors((current) => ({ ...current, [field]: "" }));
    setFormError("");
  };

  return (
    <div className="admin-login-page">
      <div className="admin-login-card">
        <div className="login-flower-container" aria-hidden="true">
          <img
            src="/varnika-flower-emerald.png"
            alt="Varnika"
            className="login-flower-img"
          />
        </div>
        <h2 className="login-brand-title">VARNIKA</h2>
        <p className="login-brand-sub">— FINE JEWELLERY —</p>
        <h1>Admin Portal</h1>
        <p className="admin-login-subtitle">Log in with your staff or administrator credentials.</p>

        {formError && <p className="admin-login-error" role="alert">{formError}</p>}

        <form className="admin-login-form" onSubmit={handleSubmit} noValidate>
          <label htmlFor="admin-username">
            Username
            <input
              id="admin-username"
              type="text"
              autoComplete="username"
              value={username}
              onChange={(event) => handleFieldChange("username", event.target.value)}
              aria-invalid={Boolean(fieldErrors.username)}
              aria-describedby={fieldErrors.username ? "admin-username-error" : undefined}
              placeholder="Username"
            />
            {fieldErrors.username && <span className="admin-login-field-error" id="admin-username-error" role="alert">{fieldErrors.username}</span>}
          </label>

          <div className="admin-login-password-field">
            <label htmlFor="admin-password">Password</label>
            <div className="admin-login-password-input">
              <input
                id="admin-password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                value={password}
                onChange={(event) => handleFieldChange("password", event.target.value)}
                aria-invalid={Boolean(fieldErrors.password)}
                aria-describedby={fieldErrors.password ? "admin-password-error" : undefined}
                placeholder="Password"
              />
              <button
                className="admin-login-password-toggle"
                type="button"
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
                onClick={() => setShowPassword((visible) => !visible)}
              >
                {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
            {fieldErrors.password && <span className="admin-login-field-error" id="admin-password-error" role="alert">{fieldErrors.password}</span>}
          </div>

          <button className="admin-login-submit" type="submit" disabled={loading}>
            {loading ? "Logging in..." : "Login"}
          </button>
        </form>

        <p className="admin-login-note">
          Staff and admin accounts are created by an administrator.
        </p>
      </div>
    </div>
  );
}

export default Login;
