import React from "react";
import {
  Check,
  CheckCheck,
  Copy,
  Edit3,
  FileText,
  Forward,
  Info,
  MailWarning,
  MoreVertical,
  Pin,
  Reply,
  SmilePlus,
  Star,
  Timer,
  Trash2,
} from "lucide-react";
import {
  QUICK_REACTIONS,
  formatDuration,
  formatFileSize,
  formatTime,
  type Message,
  type PulseChatClient,
} from "@pulsechat/shared";

interface MessageBubbleProps {
  message: Message;
  isMe: boolean;
  isGroup: boolean;
  isHighlighted: boolean;
  isMenuOpen: boolean;
  client: PulseChatClient;
  onToggleMenu: () => void;
  onReply: (msg: Message) => void;
  onEdit: (msg: Message) => void;
  onCopy: (msg: Message) => void;
  onForward: (msg: Message) => void;
  onReact: (msg: Message, emoji: string) => void;
  onToggleStar: (msg: Message) => void;
  onTogglePin: (msg: Message) => void;
  onMarkUnread: (msg: Message) => void;
  onViewInfo: (msg: Message) => void;
  onDeleteForMe: (msg: Message) => void;
  onDeleteForEveryone: (msg: Message) => void;
  onJumpToMessage: (messageId: string) => void;
  onPreviewImage?: (url: string, name: string) => void;
}

export const MessageBubble: React.FC<MessageBubbleProps> = ({
  message,
  isMe,
  isGroup,
  isHighlighted,
  isMenuOpen,
  client,
  onToggleMenu,
  onReply,
  onEdit,
  onCopy,
  onForward,
  onReact,
  onToggleStar,
  onTogglePin,
  onMarkUnread,
  onViewInfo,
  onDeleteForMe,
  onDeleteForEveryone,
  onJumpToMessage,
  onPreviewImage,
}) => {
  const assetUrl = client.resolveAssetUrl(message.attachment_url);

  const renderStatusTick = () => {
    if (!isMe || message.deleted_for_everyone) return null;
    if (message.delivery_status === "read") {
      return (
        <span title="Read" style={{ display: "inline-flex" }}>
          <CheckCheck size={14} color="#38bdf8" />
        </span>
      );
    }
    if (message.delivery_status === "delivered") {
      return (
        <span title="Delivered" style={{ display: "inline-flex" }}>
          <CheckCheck size={14} />
        </span>
      );
    }
    return (
      <span title="Sent" style={{ display: "inline-flex" }}>
        <Check size={14} />
      </span>
    );
  };

  return (
    <div id={`msg-${message.id}`} className={`message-row ${isMe ? "me" : "other"}`}>
      {!message.deleted_for_everyone && (
        <div className={`msg-hover-bar ${isMenuOpen ? "open" : ""}`}>
          <button
            type="button"
            className="icon-btn"
            title="Reply"
            onClick={() => onReply(message)}
          >
            <Reply size={15} />
          </button>
          <button
            type="button"
            className="icon-btn"
            title="React"
            onClick={() => onToggleMenu()}
          >
            <SmilePlus size={15} />
          </button>
          <button
            type="button"
            className="icon-btn"
            title="More actions"
            onClick={(e) => {
              e.stopPropagation();
              onToggleMenu();
            }}
          >
            <MoreVertical size={15} />
          </button>
        </div>
      )}

      {isMenuOpen && (
        <div className="msg-menu-dropdown" onClick={(e) => e.stopPropagation()}>
          {!message.deleted_for_everyone && (
            <div className="emoji-bar">
              {QUICK_REACTIONS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  className="emoji-btn"
                  onClick={() => {
                    onReact(message, emoji);
                    onToggleMenu();
                  }}
                >
                  {emoji}
                </button>
              ))}
            </div>
          )}
          {!message.deleted_for_everyone && (
            <>
              <button
                type="button"
                className="menu-item"
                onClick={() => {
                  onReply(message);
                  onToggleMenu();
                }}
              >
                <Reply size={14} /> Reply
              </button>
              <button
                type="button"
                className="menu-item"
                onClick={() => {
                  onCopy(message);
                  onToggleMenu();
                }}
              >
                <Copy size={14} /> Copy message
              </button>
              <button
                type="button"
                className="menu-item"
                onClick={() => {
                  onForward(message);
                  onToggleMenu();
                }}
              >
                <Forward size={14} /> Forward
              </button>
              {isMe && message.type === "text" && (
                <button
                  type="button"
                  className="menu-item"
                  onClick={() => {
                    onEdit(message);
                    onToggleMenu();
                  }}
                >
                  <Edit3 size={14} /> Edit
                </button>
              )}
              <button
                type="button"
                className="menu-item"
                onClick={() => {
                  onToggleStar(message);
                  onToggleMenu();
                }}
              >
                <Star size={14} /> {message.is_starred ? "Unstar" : "Star message"}
              </button>
              <button
                type="button"
                className="menu-item"
                onClick={() => {
                  onTogglePin(message);
                  onToggleMenu();
                }}
              >
                <Pin size={14} /> {message.is_pinned ? "Unpin" : "Pin message"}
              </button>
              <button
                type="button"
                className="menu-item"
                onClick={() => {
                  onMarkUnread(message);
                  onToggleMenu();
                }}
              >
                <MailWarning size={14} /> Mark as unread
              </button>
              <button
                type="button"
                className="menu-item"
                onClick={() => {
                  onViewInfo(message);
                  onToggleMenu();
                }}
              >
                <Info size={14} /> Message info
              </button>
            </>
          )}
          <button
            type="button"
            className="menu-item danger"
            onClick={() => {
              onDeleteForMe(message);
              onToggleMenu();
            }}
          >
            <Trash2 size={14} /> Delete for me
          </button>
          {isMe && !message.deleted_for_everyone && (
            <button
              type="button"
              className="menu-item danger"
              onClick={() => {
                onDeleteForEveryone(message);
                onToggleMenu();
              }}
            >
              <Trash2 size={14} /> Delete for everyone
            </button>
          )}
        </div>
      )}

      <div className={`message-bubble ${isHighlighted ? "highlighted" : ""}`}>
        {isGroup && !isMe && (
          <div className="sender-name" style={{ color: message.sender_avatar_color }}>
            {message.sender_name}
          </div>
        )}

        {message.forwarded_from_id && !message.deleted_for_everyone && (
          <div className="forwarded-tag">
            <Forward size={12} /> Forwarded from {message.forwarded_from_name}
          </div>
        )}

        {message.reply_to && !message.deleted_for_everyone && (
          <div
            className="reply-quote"
            onClick={() => onJumpToMessage(message.reply_to!.id)}
          >
            <div className="reply-quote-author">{message.reply_to.sender_name}</div>
            <div>
              {message.reply_to.deleted_for_everyone
                ? "Deleted message"
                : message.reply_to.content || `[${message.reply_to.type}]`}
            </div>
          </div>
        )}

        {message.deleted_for_everyone ? (
          <div className="msg-deleted">This message was deleted for everyone</div>
        ) : (
          <>
            {message.type === "image" && assetUrl && (
              <img
                className="msg-media-img"
                src={assetUrl}
                alt={message.attachment_name || "image"}
                onClick={() =>
                  onPreviewImage
                    ? onPreviewImage(assetUrl, message.attachment_name || "Image")
                    : window.open(assetUrl, "_blank")
                }
              />
            )}
            {message.type === "video" && assetUrl && (
              <video className="msg-media-video" controls src={assetUrl} />
            )}
            {message.type === "document" && assetUrl && (
              <a className="doc-card" href={assetUrl} target="_blank" rel="noreferrer" download>
                <FileText size={22} color="#10b981" />
                <div>
                  <div style={{ fontWeight: 600, fontSize: "0.86rem" }}>
                    {message.attachment_name || "Document"}
                  </div>
                  <div style={{ fontSize: "0.74rem", color: "#94a3b8" }}>
                    {formatFileSize(message.attachment_size)}
                  </div>
                </div>
              </a>
            )}
            {message.type === "voice" && assetUrl && (
              <div className="voice-box">
                <audio controls src={assetUrl} />
                {message.voice_duration_ms ? (
                  <span style={{ fontSize: "0.76rem", color: "#cbd5e1" }}>
                    {formatDuration(message.voice_duration_ms)}
                  </span>
                ) : null}
              </div>
            )}
            {message.content && <div className="msg-text">{message.content}</div>}
          </>
        )}

        <div className="msg-footer">
          {message.expires_at && (
            <span title="Disappearing message" style={{ display: "inline-flex" }}>
              <Timer size={11} />
            </span>
          )}
          {message.is_pinned && (
            <span title="Pinned" style={{ display: "inline-flex" }}>
              <Pin size={11} color="#f59e0b" />
            </span>
          )}
          {message.is_starred && (
            <span title="Starred" style={{ display: "inline-flex" }}>
              <Star size={11} color="#f59e0b" fill="#f59e0b" />
            </span>
          )}
          {message.edited_at && !message.deleted_for_everyone && <span>edited</span>}
          <span>{formatTime(message.created_at)}</span>
          {renderStatusTick()}
        </div>
      </div>

      {message.reactions.length > 0 && !message.deleted_for_everyone && (
        <div className="reactions-row">
          {message.reactions.map((rx) => (
            <button
              key={rx.emoji}
              type="button"
              className={`reaction-pill ${rx.reacted_by_me ? "mine" : ""}`}
              onClick={() => onReact(message, rx.emoji)}
            >
              <span>{rx.emoji}</span>
              <span>{rx.count}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
