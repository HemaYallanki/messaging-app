import React from "react";
import { FileText, Pin, Timer, Users, X } from "lucide-react";
import {
  DISAPPEARING_OPTIONS,
  formatFileSize,
  type Conversation,
  type Message,
  type PulseChatClient,
} from "@pulsechat/shared";

interface ChatInfoDrawerProps {
  conversation: Conversation;
  messages: Message[];
  client: PulseChatClient;
  onClose: () => void;
  onJumpToMessage: (messageId: string) => void;
  onUpdateDisappearing: (seconds: number | null) => Promise<void>;
  onPreviewImage: (url: string, name: string) => void;
}

export const ChatInfoDrawer: React.FC<ChatInfoDrawerProps> = ({
  conversation,
  messages,
  client,
  onClose,
  onJumpToMessage,
  onUpdateDisappearing,
  onPreviewImage,
}) => {
  const images = messages.filter(
    (m) => !m.deleted_for_everyone && m.type === "image" && m.attachment_url
  );
  const docs = messages.filter(
    (m) => !m.deleted_for_everyone && m.type === "document" && m.attachment_url
  );

  return (
    <aside className="info-drawer">
      <div className="modal-header">
        <h3>Conversation Info</h3>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close drawer">
          <X size={18} />
        </button>
      </div>

      <div className="info-drawer-body">
        <div>
          <div className="drawer-section-title">
            <Users size={12} style={{ verticalAlign: "middle", marginRight: 4 }} />
            Participants ({conversation.participants.length})
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {conversation.participants.map((p) => (
              <div key={p.user.id} className="list-row">
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <div
                    className="avatar"
                    style={{ width: 30, height: 30, fontSize: "0.78rem", background: p.user.avatar_color }}
                  >
                    {p.user.display_name.slice(0, 1).toUpperCase()}
                    {p.user.online && <span className="online-dot" />}
                  </div>
                  <div>
                    <div style={{ fontSize: "0.86rem", fontWeight: 600 }}>{p.user.display_name}</div>
                    <div style={{ fontSize: "0.72rem", color: "var(--muted)" }}>
                      @{p.user.username} • {p.user.online ? "Online" : "Offline"}
                    </div>
                  </div>
                </div>
                <span style={{ fontSize: "0.72rem", color: "var(--muted)" }}>{p.role}</span>
              </div>
            ))}
          </div>
        </div>

        <div>
          <div className="drawer-section-title">
            <Timer size={12} style={{ verticalAlign: "middle", marginRight: 4 }} />
            Disappearing Messages
          </div>
          <select
            style={{ width: "100%" }}
            value={conversation.disappearing_seconds ?? ""}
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

        <div>
          <div className="drawer-section-title">
            <Pin size={12} style={{ verticalAlign: "middle", marginRight: 4 }} />
            Pinned Messages ({conversation.pinned_messages.length})
          </div>
          {conversation.pinned_messages.length === 0 ? (
            <div style={{ fontSize: "0.82rem", color: "var(--muted)" }}>No pinned messages.</div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {conversation.pinned_messages.map((pm) => (
                <button
                  key={pm.id}
                  type="button"
                  className="list-row"
                  style={{ textAlign: "left", flexDirection: "column", alignItems: "flex-start" }}
                  onClick={() => onJumpToMessage(pm.id)}
                >
                  <strong style={{ fontSize: "0.76rem", color: "var(--accent)" }}>
                    {pm.sender_name}
                  </strong>
                  <span style={{ fontSize: "0.82rem" }}>
                    {pm.content || `[${pm.type}]`}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div>
          <div className="drawer-section-title">Shared Media ({images.length})</div>
          {images.length === 0 ? (
            <div style={{ fontSize: "0.82rem", color: "var(--muted)" }}>No shared images yet.</div>
          ) : (
            <div className="media-grid">
              {images.map((im) => {
                const url = client.resolveAssetUrl(im.attachment_url)!;
                return (
                  <img
                    key={im.id}
                    src={url}
                    alt={im.attachment_name || "media"}
                    className="media-thumb"
                    onClick={() => onPreviewImage(url, im.attachment_name || "Image")}
                  />
                );
              })}
            </div>
          )}
        </div>

        <div>
          <div className="drawer-section-title">Documents ({docs.length})</div>
          {docs.length === 0 ? (
            <div style={{ fontSize: "0.82rem", color: "var(--muted)" }}>No documents shared.</div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {docs.map((dm) => {
                const url = client.resolveAssetUrl(dm.attachment_url)!;
                return (
                  <a
                    key={dm.id}
                    href={url}
                    target="_blank"
                    rel="noreferrer"
                    download
                    className="list-row"
                    style={{ textDecoration: "none", color: "inherit" }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                      <FileText size={16} color="#10b981" />
                      <span style={{ fontSize: "0.82rem", overflow: "hidden", textOverflow: "ellipsis" }}>
                        {dm.attachment_name || "Document"}
                      </span>
                    </div>
                    <span style={{ fontSize: "0.72rem", color: "var(--muted)" }}>
                      {formatFileSize(dm.attachment_size)}
                    </span>
                  </a>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </aside>
  );
};
