import React, { useMemo, useState } from "react";
import { X } from "lucide-react";
import {
  DISAPPEARING_OPTIONS,
  evaluatePasswordStrength,
  formatDateTime,
  type Conversation,
  type Message,
  type MessageInfo,
  type User,
} from "@pulsechat/shared";

export const NewChatModal: React.FC<{
  users: User[];
  onClose: () => void;
  onCreate: (input: {
    participant_ids: string[];
    title?: string;
    is_group: boolean;
    disappearing_seconds: number | null;
  }) => Promise<void>;
}> = ({ users, onClose, onCreate }) => {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const [disappearing, setDisappearing] = useState<string>("");

  const toggleUser = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const isGroup = selectedIds.length > 1 || title.trim().length > 0;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>New Conversation</h3>
          <button type="button" className="icon-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">
          <input
            placeholder="Group title (optional for 1:1 chat)"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <label style={{ fontSize: "0.84rem", color: "#94a3b8" }}>
            Disappearing messages timer
            <select
              style={{ width: "100%", marginTop: 6 }}
              value={disappearing}
              onChange={(e) => setDisappearing(e.target.value)}
            >
              {DISAPPEARING_OPTIONS.map((opt) => (
                <option key={opt.label} value={opt.seconds ?? ""}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
          <div style={{ fontSize: "0.84rem", color: "#94a3b8" }}>Select participants:</div>
          {users.map((u) => {
            const checked = selectedIds.includes(u.id);
            return (
              <label key={u.id} className="list-row" style={{ cursor: "pointer" }}>
                <span>
                  <strong>{u.display_name}</strong>{" "}
                  <span style={{ color: "#94a3b8", fontSize: "0.82rem" }}>@{u.username}</span>
                </span>
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleUser(u.id)}
                />
              </label>
            );
          })}
          <button
            type="button"
            className="btn-primary"
            disabled={selectedIds.length === 0}
            onClick={async () => {
              await onCreate({
                participant_ids: selectedIds,
                title: title.trim() || undefined,
                is_group: isGroup,
                disappearing_seconds: disappearing ? Number(disappearing) : null,
              });
              onClose();
            }}
          >
            Start {isGroup ? "Group" : "Chat"}
          </button>
        </div>
      </div>
    </div>
  );
};

export const ForwardModal: React.FC<{
  conversations: Conversation[];
  message: Message;
  onClose: () => void;
  onForward: (targetIds: string[]) => Promise<void>;
}> = ({ conversations, message, onClose, onForward }) => {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const toggleConv = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Forward Message</h3>
          <button type="button" className="icon-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">
          <div className="list-row" style={{ fontSize: "0.86rem", color: "#cbd5e1" }}>
            {message.content || `[${message.type}] ${message.attachment_name || ""}`}
          </div>
          {conversations.map((c) => (
            <label key={c.id} className="list-row" style={{ cursor: "pointer" }}>
              <span>{c.title}</span>
              <input
                type="checkbox"
                checked={selectedIds.includes(c.id)}
                onChange={() => toggleConv(c.id)}
              />
            </label>
          ))}
          <button
            type="button"
            className="btn-primary"
            disabled={selectedIds.length === 0}
            onClick={async () => {
              await onForward(selectedIds);
              onClose();
            }}
          >
            Forward to {selectedIds.length} chat(s)
          </button>
        </div>
      </div>
    </div>
  );
};

export const MessageInfoModal: React.FC<{
  info: MessageInfo;
  onClose: () => void;
}> = ({ info, onClose }) => {
  const { message, receipts, read_receipts_restricted } = info;
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Message Information</h3>
          <button type="button" className="icon-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">
          <div className="list-row">
            <span>Sender</span>
            <strong>{message.sender_name}</strong>
          </div>
          <div className="list-row">
            <span>Sent at</span>
            <span>{formatDateTime(message.created_at)}</span>
          </div>
          {message.edited_at && (
            <div className="list-row">
              <span>Edited at</span>
              <span>{formatDateTime(message.edited_at)}</span>
            </div>
          )}
          {message.expires_at && (
            <div className="list-row">
              <span>Expires at</span>
              <span>{formatDateTime(message.expires_at)}</span>
            </div>
          )}
          <div className="list-row">
            <span>Flags</span>
            <span>
              {message.is_pinned ? "Pinned " : ""}
              {message.is_starred ? "Starred " : ""}
              {message.forwarded_from_id ? "Forwarded " : ""}
              {!message.is_pinned && !message.is_starred && !message.forwarded_from_id ? "Standard" : ""}
            </span>
          </div>
          {read_receipts_restricted && (
            <div className="error-banner" style={{ borderColor: "#f59e0b", color: "#fcd34d" }}>
              You disabled read receipts, so read timestamps are hidden.
            </div>
          )}
          <div style={{ fontWeight: 600, marginTop: 4 }}>Delivery &amp; Read Receipts</div>
          {receipts.length === 0 ? (
            <div style={{ color: "#94a3b8", fontSize: "0.86rem" }}>No recipient receipts recorded.</div>
          ) : (
            receipts.map((r) => (
              <div key={r.user_id} className="list-row" style={{ flexDirection: "column", alignItems: "flex-start" }}>
                <div style={{ display: "flex", justifyContent: "space-between", width: "100%" }}>
                  <strong>{r.display_name}</strong>
                  <span style={{ textTransform: "capitalize", color: r.status === "read" ? "#38bdf8" : "#10b981" }}>
                    {r.status}
                  </span>
                </div>
                <div style={{ fontSize: "0.78rem", color: "#94a3b8" }}>
                  Delivered: {formatDateTime(r.delivered_at)} • Read: {formatDateTime(r.read_at)}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

export const StarredModal: React.FC<{
  messages: Message[];
  onClose: () => void;
  onJump: (msg: Message) => void;
}> = ({ messages, onClose, onJump }) => (
  <div className="modal-backdrop" onClick={onClose}>
    <div className="modal-card" onClick={(e) => e.stopPropagation()}>
      <div className="modal-header">
        <h3>Starred Messages</h3>
        <button type="button" className="icon-btn" onClick={onClose}>
          <X size={18} />
        </button>
      </div>
      <div className="modal-body">
        {messages.length === 0 ? (
          <div style={{ color: "#94a3b8" }}>No starred messages yet.</div>
        ) : (
          messages.map((m) => (
            <button
              key={m.id}
              type="button"
              className="list-row"
              style={{ flexDirection: "column", alignItems: "flex-start", textAlign: "left" }}
              onClick={() => {
                onJump(m);
                onClose();
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", width: "100%", fontSize: "0.8rem", color: "#94a3b8" }}>
                <strong>{m.sender_name}</strong>
                <span>{formatDateTime(m.created_at)}</span>
              </div>
              <div>{m.content || `[${m.type}] ${m.attachment_name || ""}`}</div>
            </button>
          ))
        )}
      </div>
    </div>
  </div>
);

export const SettingsModal: React.FC<{
  user: User;
  activeConversation: Conversation | null;
  onClose: () => void;
  onToggleReadReceipts: (enabled: boolean) => Promise<void>;
  onUpdateDisappearing: (seconds: number | null) => Promise<void>;
  onChangePassword: (currentPassword: string, newPassword: string) => Promise<void>;
}> = ({
  user,
  activeConversation,
  onClose,
  onToggleReadReceipts,
  onUpdateDisappearing,
  onChangePassword,
}) => {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNew, setConfirmNew] = useState("");
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSuccess, setPwSuccess] = useState(false);

  const newStrength = useMemo(
    () => evaluatePasswordStrength(newPassword, user.username),
    [newPassword, user.username]
  );

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError(null);
    setPwSuccess(false);
    if (!newStrength.isValid) {
      setPwError("New password must be 8+ chars with upper, lower, number, and special char.");
      return;
    }
    if (newPassword !== confirmNew) {
      setPwError("New passwords do not match.");
      return;
    }
    try {
      await onChangePassword(currentPassword, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmNew("");
      setPwSuccess(true);
    } catch (err) {
      setPwError(err instanceof Error ? err.message : "Failed to update password");
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Messager Settings</h3>
          <button type="button" className="icon-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">
          <label className="list-row" style={{ cursor: "pointer" }}>
            <div>
              <div style={{ fontWeight: 600 }}>Read Receipts</div>
              <div style={{ fontSize: "0.78rem", color: "#94a3b8" }}>
                If turned off, you won&apos;t send or see read timestamps in 1:1 chats.
              </div>
            </div>
            <input
              type="checkbox"
              checked={user.read_receipts_enabled}
              onChange={(e) => onToggleReadReceipts(e.target.checked)}
            />
          </label>

          {activeConversation && (
            <div className="list-row" style={{ flexDirection: "column", alignItems: "stretch" }}>
              <div style={{ fontWeight: 600 }}>
                Disappearing Messages ({activeConversation.title})
              </div>
              <select
                value={activeConversation.disappearing_seconds ?? ""}
                onChange={(e) =>
                  onUpdateDisappearing(e.target.value ? Number(e.target.value) : null)
                }
              >
                {DISAPPEARING_OPTIONS.map((opt) => (
                  <option key={opt.label} value={opt.seconds ?? ""}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          <form
            className="list-row"
            style={{ flexDirection: "column", alignItems: "stretch", gap: 8 }}
            onSubmit={handlePasswordSubmit}
          >
            <div style={{ fontWeight: 600 }}>Change Password</div>
            <input
              type="password"
              placeholder="Current password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              required
            />
            <input
              type="password"
              placeholder="New strong password (8+ chars, A-z, 0-9, !@#)"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
            />
            <input
              type="password"
              placeholder="Confirm new password"
              value={confirmNew}
              onChange={(e) => setConfirmNew(e.target.value)}
              required
            />
            {newPassword && (
              <div style={{ fontSize: "0.78rem", color: newStrength.isValid ? "#10b981" : "#f59e0b" }}>
                Strength: {newStrength.label}
              </div>
            )}
            {pwError && <div className="error-banner">{pwError}</div>}
            {pwSuccess && (
              <div style={{ fontSize: "0.82rem", color: "#10b981" }}>
                Password updated successfully.
              </div>
            )}
            <button type="submit" className="btn-primary">
              Update Password
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};

export const SearchModal: React.FC<{
  activeConversation: Conversation | null;
  onClose: () => void;
  onSearch: (query: string, scopeCurrent: boolean) => Promise<Message[]>;
  onJump: (msg: Message) => void;
}> = ({ activeConversation, onClose, onSearch, onJump }) => {
  const [query, setQuery] = useState("");
  const [scopeCurrent, setScopeCurrent] = useState(false);
  const [results, setResults] = useState<Message[]>([]);
  const [searched, setSearched] = useState(false);

  const runSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    const found = await onSearch(query.trim(), scopeCurrent);
    setResults(found);
    setSearched(true);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Search Messages</h3>
          <button type="button" className="icon-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">
          <form onSubmit={runSearch} style={{ display: "flex", gap: 8 }}>
            <input
              style={{ flex: 1 }}
              placeholder="Search text or filename..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              autoFocus
            />
            <button type="submit" className="btn-primary">
              Search
            </button>
          </form>
          {activeConversation && (
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: "0.84rem" }}>
              <input
                type="checkbox"
                checked={scopeCurrent}
                onChange={(e) => setScopeCurrent(e.target.checked)}
              />
              Only in &quot;{activeConversation.title}&quot;
            </label>
          )}
          {searched && results.length === 0 && (
            <div style={{ color: "#94a3b8", fontSize: "0.88rem" }}>No matching messages found.</div>
          )}
          {results.map((m) => (
            <button
              key={m.id}
              type="button"
              className="list-row"
              style={{ flexDirection: "column", alignItems: "flex-start", textAlign: "left" }}
              onClick={() => {
                onJump(m);
                onClose();
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", width: "100%", fontSize: "0.78rem", color: "#94a3b8" }}>
                <strong>{m.sender_name}</strong>
                <span>{formatDateTime(m.created_at)}</span>
              </div>
              <div>{m.content || m.attachment_name || `[${m.type}]`}</div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
