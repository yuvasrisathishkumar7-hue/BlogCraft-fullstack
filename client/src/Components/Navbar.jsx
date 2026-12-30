import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../context/useAuth";

function Navbar() {
  const [apiConnected, setApiConnected] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const { user, isAuthenticated, logout } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    fetch("/api/health")
      .then((response) => {
        if (!response.ok) {
          throw new Error("API connection failed");
        }
        return response.json();
      })
      .then((data) => {
        setApiConnected(data.ok === true);
      })
      .catch((error) => {
        console.error(error);
        setApiConnected(false);
      });
  }, []);

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await logout();
      navigate("/");
    } catch (error) {
      console.error(error);
    } finally {
      setLoggingOut(false);
    }
  }

  return (
    <nav className="bc-navbar">
      <div className="bc-navbar-brand">
        <Link to="/" className="bc-brand-link">
          BlogCraft
        </Link>
        <span
          className="bc-health-badge"
          style={{ background: apiConnected ? "#15803d" : "#b91c1c" }}
        >
          {apiConnected ? "🟢 API Connected" : "🔴 API Disconnected"}
        </span>
      </div>

      <div className="bc-navbar-links">
        <Link to="/">Home</Link>
        {isAuthenticated && <Link to="/my-posts">My Posts</Link>}
        <Link to="/write">Write</Link>

        {isAuthenticated ? (
          <>
            <span className="bc-user-name">{user?.name}</span>
            <button
              type="button"
              className="bc-nav-btn"
              onClick={handleLogout}
              disabled={loggingOut}
            >
              {loggingOut ? "Logging out..." : "Logout"}
            </button>
          </>
        ) : (
          <>
            <Link to="/login">Login</Link>
            <Link to="/register" className="bc-nav-cta">
              Register
            </Link>
          </>
        )}
      </div>
    </nav>
  );
}

export default Navbar;
