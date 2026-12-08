import React, { useState } from "react";
import { MessageSquare } from "lucide-react";
import type { AuthResponse } from "@pulsechat/shared";
import type { PulseChatClient } from "@pulsechat/shared";

interface AuthScreenProps {
  client: PulseChatClient;
  onAuthenticated: (auth: AuthResponse) => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({ client, onAuthenticated }) => {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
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

  const quickLogin = async (demoUser: string) => {
    setError(null);
    setBusy(true);
    try {
      const auth = await client.login(demoUser, "password123");
      onAuthenticated(auth);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Demo login failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-wrapper">
      <div className="auth-card">
        <div className="auth-brand">
          <MessageSquare size={28} color="#10b981" />
          <h1>PulseChat</h1>
        </div>
        <p className="auth-subtitle">
          Real-time messaging with all 18 core operations across Web &amp; Mobile.
        </p>

        <div className="auth-tabs">
          <button
            type="button"
            className={`auth-tab ${mode === "login" ? "active" : ""}`}
            onClick={() => setMode("login")}
          >
            Sign In
          </button>
          <button
            type="button"
            className={`auth-tab ${mode === "register" ? "active" : ""}`}
            onClick={() => setMode("register")}
          >
            Create Account
          </button>
        </div>

        <form className="auth-form" onSubmit={handleSubmit}>
          <input
            placeholder="Username (e.g. alice)"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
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
          <input
            type="password"
            placeholder="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          {error && <div className="error-banner">{error}</div>}
          <button className="btn-primary" type="submit" disabled={busy}>
            {busy ? "Connecting..." : mode === "login" ? "Sign In" : "Create Account"}
          </button>
        </form>

        <div className="demo-box">
          <div className="demo-label">Quick demo accounts (password: password123)</div>
          <div className="demo-grid">
            <button type="button" className="btn-secondary" onClick={() => quickLogin("alice")}>
              Alice
            </button>
            <button type="button" className="btn-secondary" onClick={() => quickLogin("bob")}>
              Bob
            </button>
            <button type="button" className="btn-secondary" onClick={() => quickLogin("charlie")}>
              Charlie
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
