import { useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/useAuth";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validateForm(mode, form) {
  const errors = {};

  if (mode === "register") {
    const trimmedName = form.name.trim();
    if (trimmedName.length < 2) {
      errors.name = "Name must be at least 2 characters.";
    } else if (trimmedName.length > 80) {
      errors.name = "Name must be at most 80 characters.";
    }
  }

  const trimmedEmail = form.email.trim();
  if (!trimmedEmail) {
    errors.email = "Email is required.";
  } else if (!EMAIL_PATTERN.test(trimmedEmail)) {
    errors.email = "Please enter a valid email address.";
  }

  if (!form.password) {
    errors.password = "Password is required.";
  } else if (mode === "register" && form.password.length < 8) {
    errors.password = "Password must be at least 8 characters.";
  } else if (form.password.length > 72) {
    errors.password = "Password must be at most 72 characters.";
  }

  if (mode === "register") {
    if (!form.confirmPassword) {
      errors.confirmPassword = "Please confirm your password.";
    } else if (form.password !== form.confirmPassword) {
      errors.confirmPassword = "Passwords do not match.";
    }
  }

  return errors;
}

function AuthPage({ initialMode = "login" }) {
  const { isAuthenticated, loading, login, register } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const mode = location.pathname === "/register" ? "register" : initialMode;
  const redirectTo = location.state?.from?.pathname || "/my-posts";

  const [form, setForm] = useState({
    name: "",
    email: "",
    password: "",
    confirmPassword: "",
  });
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  if (!loading && isAuthenticated) {
    return <Navigate to={redirectTo} replace />;
  }

  function handleChange(event) {
    const { name, value } = event.target;
    setForm((prev) => ({ ...prev, [name]: value }));
    setFieldErrors((prev) => ({ ...prev, [name]: "" }));
    setFormError("");
  }

  function switchMode(nextPath) {
    setFieldErrors({});
    setFormError("");
    navigate(nextPath, { state: location.state, replace: true });
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setFormError("");

    const errors = validateForm(mode, form);
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    setSubmitting(true);
    try {
      if (mode === "register") {
        await register({
          name: form.name.trim(),
          email: form.email.trim(),
          password: form.password,
          confirmPassword: form.confirmPassword,
        });
      } else {
        await login({
          email: form.email.trim(),
          password: form.password,
        });
      }
      navigate(redirectTo, { replace: true });
    } catch (error) {
      if (Array.isArray(error.details) && error.details.length > 0) {
        const nextErrors = {};
        for (const detail of error.details) {
          if (detail.field) {
            nextErrors[detail.field] = detail.message;
          }
        }
        setFieldErrors(nextErrors);
      }
      setFormError(error.message || "Authentication failed. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="bc-auth-wrapper">
      <div className="bc-auth-card">
        <div className="bc-auth-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "login"}
            className={`bc-auth-tab ${mode === "login" ? "active" : ""}`}
            onClick={() => switchMode("/login")}
          >
            Login
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "register"}
            className={`bc-auth-tab ${mode === "register" ? "active" : ""}`}
            onClick={() => switchMode("/register")}
          >
            Register
          </button>
        </div>

        <h1>{mode === "register" ? "Create your BlogCraft account" : "Sign in to BlogCraft"}</h1>
        <p className="bc-auth-subtitle">
          {mode === "register"
            ? "Join to write, save drafts, and publish articles."
            : "Welcome back. Enter your email and password to continue."}
        </p>

        {formError && (
          <div className="bc-alert-error" role="alert">
            {formError}
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate className="bc-auth-form">
          {mode === "register" && (
            <label className="bc-field">
              <span>Full Name</span>
              <input
                type="text"
                name="name"
                value={form.name}
                onChange={handleChange}
                autoComplete="name"
                placeholder="Your full name"
              />
              {fieldErrors.name && (
                <small className="bc-field-error">{fieldErrors.name}</small>
              )}
            </label>
          )}

          <label className="bc-field">
            <span>Email</span>
            <input
              type="email"
              name="email"
              value={form.email}
              onChange={handleChange}
              autoComplete="email"
              placeholder="you@example.com"
            />
            {fieldErrors.email && (
              <small className="bc-field-error">{fieldErrors.email}</small>
            )}
          </label>

          <label className="bc-field">
            <span>Password</span>
            <input
              type="password"
              name="password"
              value={form.password}
              onChange={handleChange}
              autoComplete={mode === "register" ? "new-password" : "current-password"}
              placeholder={mode === "register" ? "At least 8 characters" : "Your password"}
            />
            {fieldErrors.password && (
              <small className="bc-field-error">{fieldErrors.password}</small>
            )}
          </label>

          {mode === "register" && (
            <label className="bc-field">
              <span>Confirm Password</span>
              <input
                type="password"
                name="confirmPassword"
                value={form.confirmPassword}
                onChange={handleChange}
                autoComplete="new-password"
                placeholder="Re-enter your password"
              />
              {fieldErrors.confirmPassword && (
                <small className="bc-field-error">{fieldErrors.confirmPassword}</small>
              )}
            </label>
          )}

          <button type="submit" className="bc-btn-primary" disabled={submitting}>
            {submitting
              ? mode === "register"
                ? "Creating account..."
                : "Signing in..."
              : mode === "register"
                ? "Register"
                : "Login"}
          </button>
        </form>

        <p className="bc-auth-footer">
          {mode === "register" ? (
            <>
              Already have an account? <Link to="/login">Login</Link>
            </>
          ) : (
            <>
              Don&apos;t have an account? <Link to="/register">Register</Link>
            </>
          )}
        </p>
      </div>
    </section>
  );
}

export default AuthPage;
