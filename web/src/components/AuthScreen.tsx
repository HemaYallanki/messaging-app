import React, { useMemo, useState } from "react";
import {
  Check,
  Circle,
  Eye,
  EyeOff,
  Lock,
  MessageSquare,
  Mic,
  ShieldCheck,
  Timer,
  Zap,
} from "lucide-react";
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

  const cleanUsername = username.trim().toLowerCase();
  const usernameHasSpaces = /\s/.test(username.trim());
  const strength = useMemo(
    () => evaluatePasswordStrength(password, cleanUsername),
    [password, cleanUsername]
  );

  const switchMode = (next: "login" | "register") => {
    setMode(next);
    setError(null);
    setConfirmPassword("");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (cleanUsername.length < 2) {
      setError("Username must be at least 2 characters.");
      return;
    }
    if (usernameHasSpaces) {
      setError("Username cannot contain spaces (example: hema_y).");
      return;
    }

    if (mode === "register") {
      if (!displayName.trim()) {
        setError("Display Name is required.");
        return;
      }
      if (!strength.isValid) {
        setError("Please satisfy all password security requirements below.");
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
          ? await client.login(cleanUsername, password)
          : await client.register(cleanUsername, displayName.trim(), password);
      onAuthenticated(auth);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-wrapper">
      <div className="auth-hero-layout">
        <section className="auth-hero-panel">
          <span className="hero-badge">
            <ShieldCheck size={15} /> Messager v1.0 • Web &amp; Mobile
          </span>
          <h2 className="hero-title">
            Fast, encrypted-grade messaging built for every screen.
          </h2>
          <p className="hero-desc">
            Real-time WebSockets, voice notes, media &amp; document sharing, disappearing messages,
            read receipt privacy controls, and hardened account authentication.
          </p>
          <div className="hero-features">
            <div className="hero-feature-card">
              <div className="hero-feature-title">
                <Zap size={16} color="#10b981" /> Live WebSockets
              </div>
              <div className="hero-feature-sub">
                Instant delivery, typing indicators, reactions, pinning &amp; read receipts.
              </div>
            </div>
            <div className="hero-feature-card">
              <div className="hero-feature-title">
                <Mic size={16} color="#10b981" /> Voice &amp; Media
              </div>
              <div className="hero-feature-sub">
                Share photos, videos, PDFs, and record inline voice messages.
              </div>
            </div>
            <div className="hero-feature-card">
              <div className="hero-feature-title">
                <Timer size={16} color="#10b981" /> Disappearing Chats
              </div>
              <div className="hero-feature-sub">
                Auto-expiring message timers from 30 seconds up to 7 days.
              </div>
            </div>
            <div className="hero-feature-card">
              <div className="hero-feature-title">
                <Lock size={16} color="#10b981" /> Hardened Auth
              </div>
              <div className="hero-feature-sub">
                Strong password policy, PBKDF2-SHA256 hashing &amp; login rate limiting.
              </div>
            </div>
          </div>
        </section>

        <div className="auth-card">
          <div className="auth-brand">
            <MessageSquare size={28} color="#10b981" />
            <h1>Messager</h1>
          </div>
          <p className="auth-subtitle">
            {mode === "login"
              ? "Sign in to continue to your conversations."
              : "Create a secure Messager account."}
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
            <div className="field-group">
              <label className="field-label">
                <span>Username</span>
                <span className="field-hint">2+ chars, no spaces</span>
              </label>
              <input
                placeholder="e.g. hema_y"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                required
              />
            </div>

            {mode === "register" && (
              <div className="field-group">
                <label className="field-label">
                  <span>Display Name</span>
                </label>
                <input
                  placeholder="e.g. Hema Y"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  required
                />
              </div>
            )}

            <div className="field-group">
              <label className="field-label">
                <span>Password</span>
                {mode === "register" && (
                  <span className="field-hint">8+ chars, A-Z, a-z, 0-9, symbol</span>
                )}
              </label>
              <div className="password-field-wrap">
                <input
                  type={showPassword ? "text" : "password"}
                  placeholder={mode === "login" ? "Enter your password" : "Create a strong password"}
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
            </div>

            {mode === "register" && (
              <>
                <div className="field-group">
                  <label className="field-label">
                    <span>Confirm Password</span>
                  </label>
                  <div className="password-field-wrap">
                    <input
                      type={showConfirm ? "text" : "password"}
                      placeholder="Re-enter your password"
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
                    <RuleItem met={strength.checks.notCommonWeak} label="Not common" />
                    <RuleItem
                      met={Boolean(confirmPassword) && password === confirmPassword}
                      label="Passwords match"
                    />
                  </div>
                </div>
              </>
            )}

            {error && <div className="error-banner">{error}</div>}

            <button className="btn-primary" type="submit" disabled={busy}>
              {busy
                ? "Authenticating..."
                : mode === "login"
                ? "Sign In to Messager"
                : "Create Secure Account"}
            </button>
          </form>

          <div className="demo-box">
            <div className="security-badge">
              <ShieldCheck size={16} color="#10b981" />
              <span>
                Protected by PBKDF2-SHA256 hashing, strong password rules &amp; brute-force lockout.
              </span>
            </div>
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
