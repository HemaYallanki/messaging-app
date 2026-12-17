import React, { useMemo, useState } from "react";
import { Check, Circle, Eye, EyeOff, MessageSquare, ShieldCheck } from "lucide-react";
import {
  evaluatePasswordStrength,
  type AuthResponse,
  type PulseChatClient,
} from "@pulsechat/shared";

interface AuthScreenProps {
  client: PulseChatClient;
  onAuthenticated: (auth: AuthResponse) => void;
}

const STRENGTH_COLORS = ["#ef4444", "#ef4444", "#f59e0b", "#eab308", "#10b981", "#10b981"];

export const AuthScreen: React.FC<AuthScreenProps> = ({ client, onAuthenticated }) => {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const strength = useMemo(
    () => evaluatePasswordStrength(password, username),
    [password, username]
  );

  const switchMode = (next: "login" | "register") => {
    setMode(next);
    setError(null);
    setConfirmPassword("");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (mode === "register") {
      if (!strength.isValid) {
        setError("Please satisfy all password security requirements.");
        return;
      }
      if (password !== confirmPassword) {
        setError("Passwords do not match.");
        return;
      }
    }

    setBusy(true);
    try {
      const auth =
        mode === "login"
          ? await client.login(username, password)
          : await client.register(username, displayName || username, password);
      onAuthenticated(auth);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-wrapper">
      <div className="auth-card">
        <div className="auth-brand">
          <MessageSquare size={28} color="#10b981" />
          <h1>Messager</h1>
        </div>
        <p className="auth-subtitle">
          Secure real-time messaging across Web &amp; Mobile.
        </p>

        <div className="auth-tabs">
          <button
            type="button"
            className={`auth-tab ${mode === "login" ? "active" : ""}`}
            onClick={() => switchMode("login")}
          >
            Sign In
          </button>
          <button
            type="button"
            className={`auth-tab ${mode === "register" ? "active" : ""}`}
            onClick={() => switchMode("register")}
          >
            Sign Up
          </button>
        </div>

        <form className="auth-form" onSubmit={handleSubmit}>
          <input
            placeholder="Username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
            required
          />
          {mode === "register" && (
            <input
              placeholder="Display Name"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              required
            />
          )}

          <div className="password-field-wrap">
            <input
              type={showPassword ? "text" : "password"}
              placeholder="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              required
            />
            <button
              type="button"
              className="password-toggle-btn"
              aria-label={showPassword ? "Hide password" : "Show password"}
              onClick={() => setShowPassword((prev) => !prev)}
            >
              {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
            </button>
          </div>

          {mode === "register" && (
            <>
              <div className="password-field-wrap">
                <input
                  type={showConfirm ? "text" : "password"}
                  placeholder="Confirm Password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  autoComplete="new-password"
                  required
                />
                <button
                  type="button"
                  className="password-toggle-btn"
                  aria-label={showConfirm ? "Hide confirm password" : "Show confirm password"}
                  onClick={() => setShowConfirm((prev) => !prev)}
                >
                  {showConfirm ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>

              <div className="strength-meter">
                <div className="strength-header">
                  <span>Password security</span>
                  <span style={{ color: STRENGTH_COLORS[strength.score] }}>
                    {strength.label}
                  </span>
                </div>
                <div className="strength-track">
                  <div
                    className="strength-fill"
                    style={{
                      width: `${(strength.score / 5) * 100}%`,
                      backgroundColor: STRENGTH_COLORS[strength.score],
                    }}
                  />
                </div>
                <div className="strength-rules">
                  <RuleItem met={strength.checks.minLength} label="8+ characters" />
                  <RuleItem met={strength.checks.hasUpper} label="Uppercase (A-Z)" />
                  <RuleItem met={strength.checks.hasLower} label="Lowercase (a-z)" />
                  <RuleItem met={strength.checks.hasDigit} label="Number (0-9)" />
                  <RuleItem met={strength.checks.hasSpecial} label="Special (!@#$...)" />
                  <RuleItem met={strength.checks.notContainsUsername} label="No username" />
                </div>
              </div>
            </>
          )}

          {error && <div className="error-banner">{error}</div>}

          <button className="btn-primary" type="submit" disabled={busy}>
            {busy ? "Authenticating..." : mode === "login" ? "Sign In" : "Create Secure Account"}
          </button>
        </form>

        <div className="demo-box">
          <div className="security-badge">
            <ShieldCheck size={16} color="#10b981" />
            <span>
              PBKDF2-SHA256 password hashing, strong password policy &amp; brute-force lockout protection.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};

const RuleItem: React.FC<{ met: boolean; label: string }> = ({ met, label }) => (
  <span className={`strength-rule ${met ? "met" : ""}`}>
    {met ? <Check size={12} /> : <Circle size={10} />}
    {label}
  </span>
);
