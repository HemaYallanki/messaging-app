import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  LogOut,
  MessageSquarePlus,
  Mic,
  Paperclip,
  Pin,
  Search,
  Send,
  Settings,
  Square,
  Star,
  Timer,
  X,
} from "lucide-react";
import {
  PulseChatClient,
  formatDisappearingLabel,
  formatDuration,
  formatTime,
  type AuthResponse,
  type Conversation,
  type Message,
  type MessageInfo,
  type User,
  type WsEvent,
} from "@pulsechat/shared";
import { AuthScreen } from "./components/AuthScreen";
import { MessageBubble } from "./components/MessageBubble";
import {
  ForwardModal,
  MessageInfoModal,
  NewChatModal,
  SearchModal,
  SettingsModal,
  StarredModal,
} from "./components/Modals";

const API_BASE = import.meta.env.VITE_API_URL || "";

export default function App() {
  const client = useMemo(() => new PulseChatClient(API_BASE), []);
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(() => localStorage.getItem("messager_token"));

  const [users, setUsers] = useState<User[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [convFilter, setConvFilter] = useState("");

  const [draft, setDraft] = useState("");
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [editingMsg, setEditingMsg] = useState<Message | null>(null);
  const [openMenuMsgId, setOpenMenuMsgId] = useState<string | null>(null);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);

  const [typingByConv, setTypingByConv] = useState<Record<string, string[]>>({});
  const [toast, setToast] = useState<string | null>(null);

  // Modals
  const [showNewChat, setShowNewChat] = useState(false);
  const [forwardMsg, setForwardMsg] = useState<Message | null>(null);
  const [infoModal, setInfoModal] = useState<MessageInfo | null>(null);
  const [starredModalMsgs, setStarredModalMsgs] = useState<Message[] | null>(null);
  const [showSearchModal, setShowSearchModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);

  // Voice recording
  const [isRecording, setIsRecording] = useState(false);
  const [recordingMs, setRecordingMs] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordStartRef = useRef<number>(0);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const activeConvIdRef = useRef<string | null>(null);
  activeConvIdRef.current = activeConvId;

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 2800);
  }, []);

  const loadInitialData = useCallback(async () => {
    const [me, allUsers, convs] = await Promise.all([
      client.getMe(),
      client.listUsers(),
      client.listConversations(),
    ]);
    setUser(me);
    setUsers(allUsers);
    setConversations(convs);
    if (convs.length > 0 && !activeConvIdRef.current) {
      setActiveConvId(convs[0].id);
    }
  }, [client]);

  useEffect(() => {
    if (!token) return;
    client.setToken(token);
    loadInitialData().catch(() => {
      localStorage.removeItem("messager_token");
      setToken(null);
      client.setToken(null);
    });
  }, [token, client, loadInitialData]);

  // Load messages when active conversation changes
  useEffect(() => {
    if (!token || !activeConvId) return;
    let cancelled = false;
    client.listMessages(activeConvId).then((msgs) => {
      if (cancelled) return;
      setMessages(msgs);
      const conv = conversations.find((c) => c.id === activeConvId);
      if (conv && conv.unread_count === 0) {
        client.markConversationRead(activeConvId).catch(() => {});
      } else if (!conv || conv.unread_count > 0) {
        client.markConversationRead(activeConvId).catch(() => {});
      }
      window.setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: "smooth" }), 50);
    });
    return () => {
      cancelled = true;
    };
  }, [activeConvId, token, client]); // eslint-disable-line react-hooks/exhaustive-deps

  // Real-time WebSocket connection
  useEffect(() => {
    if (!token || !user) return;
    const ws = new WebSocket(client.getWsUrl());
    wsRef.current = ws;

    ws.onmessage = (ev) => {
      try {
        const parsed = JSON.parse(ev.data) as WsEvent;
        const payload = parsed.payload as Record<string, unknown>;
        switch (parsed.event) {
          case "message.created": {
            const msg = payload as unknown as Message;
            if (msg.conversation_id === activeConvIdRef.current) {
              setMessages((prev) =>
                prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]
              );
              if (msg.sender_id !== user.id) {
                client.markConversationRead(msg.conversation_id).catch(() => {});
              }
              window.setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: "smooth" }), 40);
            }
            break;
          }
          case "message.updated":
          case "message.deleted_everyone": {
            const msg = payload as unknown as Message;
            if (msg.conversation_id === activeConvIdRef.current) {
              setMessages((prev) => prev.map((m) => (m.id === msg.id ? msg : m)));
            }
            break;
          }
          case "message.deleted_for_me": {
            const msgId = payload.message_id as string;
            setMessages((prev) => prev.filter((m) => m.id !== msgId));
            break;
          }
          case "message.expired": {
            const ids = (payload.message_ids as string[]) || [];
            setMessages((prev) => prev.filter((m) => !ids.includes(m.id)));
            break;
          }
          case "receipt.updated": {
            const msgId = payload.message_id as string;
            const status = payload.status as Message["delivery_status"];
            setMessages((prev) =>
              prev.map((m) => (m.id === msgId ? { ...m, delivery_status: status } : m))
            );
            break;
          }
          case "conversation.created":
          case "conversation.updated": {
            const conv = payload as unknown as Conversation;
            setConversations((prev) => {
              const exists = prev.some((c) => c.id === conv.id);
              const next = exists
                ? prev.map((c) => (c.id === conv.id ? conv : c))
                : [conv, ...prev];
              return [...next].sort(
                (a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
              );
            });
            break;
          }
          case "presence.updated": {
            const uid = payload.user_id as string;
            const online = Boolean(payload.online);
            setUsers((prev) => prev.map((u) => (u.id === uid ? { ...u, online } : u)));
            setConversations((prev) =>
              prev.map((c) => ({
                ...c,
                participants: c.participants.map((p) =>
                  p.user.id === uid ? { ...p, user: { ...p.user, online } } : p
                ),
              }))
            );
            break;
          }
          case "typing.updated": {
            const cid = payload.conversation_id as string;
            const uid = payload.user_id as string;
            const isTyping = Boolean(payload.is_typing);
            setTypingByConv((prev) => {
              const current = prev[cid] || [];
              const next = isTyping
                ? Array.from(new Set([...current, uid]))
                : current.filter((x) => x !== uid);
              return { ...prev, [cid]: next };
            });
            break;
          }
        }
      } catch {
        // ignore malformed WS frames
      }
    };

    const pingId = window.setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ event: "ping" }));
      }
    }, 25000);

    return () => {
      window.clearInterval(pingId);
      ws.close();
      wsRef.current = null;
    };
  }, [token, user?.id, client]); // eslint-disable-line react-hooks/exhaustive-deps

  // Recording timer
  useEffect(() => {
    if (!isRecording) return;
    const id = window.setInterval(() => {
      setRecordingMs(Date.now() - recordStartRef.current);
    }, 200);
    return () => window.clearInterval(id);
  }, [isRecording]);

  const handleAuthenticated = (auth: AuthResponse) => {
    localStorage.setItem("messager_token", auth.access_token);
    client.setToken(auth.access_token);
    setToken(auth.access_token);
    setUser(auth.user);
  };

  const handleLogout = () => {
    localStorage.removeItem("messager_token");
    client.setToken(null);
    setToken(null);
    setUser(null);
    setConversations([]);
    setMessages([]);
    setActiveConvId(null);
  };

  const activeConv = conversations.find((c) => c.id === activeConvId) || null;

  const jumpToMessage = async (msgId: string, convId?: string) => {
    if (convId && convId !== activeConvId) {
      setActiveConvId(convId);
      const msgs = await client.listMessages(convId);
      setMessages(msgs);
    }
    window.setTimeout(() => {
      const el = document.getElementById(`msg-${msgId}`);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        setHighlightedMsgId(msgId);
        window.setTimeout(() => setHighlightedMsgId(null), 1800);
      }
    }, 100);
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConvId || !draft.trim()) return;

    const text = draft.trim();
    setDraft("");

    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({ event: "typing", conversation_id: activeConvId, is_typing: false })
      );
    }

    if (editingMsg) {
      const updated = await client.editMessage(editingMsg.id, text);
      setMessages((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
      setEditingMsg(null);
      return;
    }

    const created = await client.sendMessage(activeConvId, {
      type: "text",
      content: text,
      reply_to_id: replyTo?.id ?? null,
    });
    setReplyTo(null);
    setMessages((prev) => (prev.some((m) => m.id === created.id) ? prev : [...prev, created]));
    window.setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: "smooth" }), 30);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !activeConvId) return;
    try {
      showToast(`Uploading ${file.name}...`);
      const uploaded = await client.uploadFile(file, file.name);
      const created = await client.sendMessage(activeConvId, {
        type: uploaded.suggested_type,
        attachment_url: uploaded.url,
        attachment_name: uploaded.name,
        attachment_mime: uploaded.mime,
        attachment_size: uploaded.size,
        reply_to_id: replyTo?.id ?? null,
      });
      setReplyTo(null);
      setMessages((prev) => (prev.some((m) => m.id === created.id) ? prev : [...prev, created]));
      showToast("Attachment sent");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Upload failed");
    }
  };

  const toggleVoiceRecording = async () => {
    if (!activeConvId) return;
    if (isRecording) {
      mediaRecorderRef.current?.stop();
      setIsRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      recordStartRef.current = Date.now();
      setRecordingMs(0);

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const durationMs = Date.now() - recordStartRef.current;
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || "audio/webm" });
        if (blob.size === 0) return;
        const uploaded = await client.uploadFile(blob, `voice-${Date.now()}.webm`);
        const created = await client.sendMessage(activeConvId, {
          type: "voice",
          attachment_url: uploaded.url,
          attachment_name: uploaded.name,
          attachment_mime: uploaded.mime,
          attachment_size: uploaded.size,
          voice_duration_ms: durationMs,
          reply_to_id: replyTo?.id ?? null,
        });
        setReplyTo(null);
        setMessages((prev) => (prev.some((m) => m.id === created.id) ? prev : [...prev, created]));
        showToast("Voice message sent");
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
    } catch {
      showToast("Microphone permission unavailable in this browser");
    }
  };

  if (!token || !user) {
    return <AuthScreen client={client} onAuthenticated={handleAuthenticated} />;
  }

  const filteredConversations = conversations.filter((c) =>
    c.title.toLowerCase().includes(convFilter.trim().toLowerCase())
  );

  const otherParticipant =
    activeConv && !activeConv.is_group
      ? activeConv.participants.find((p) => p.user.id !== user.id)?.user
      : null;

  const typingUsers = (activeConvId ? typingByConv[activeConvId] : []) || [];
  const typingNames = typingUsers
    .map((uid) => activeConv?.participants.find((p) => p.user.id === uid)?.user.display_name)
    .filter(Boolean);

  return (
    <div className="app-shell" onClick={() => setOpenMenuMsgId(null)}>
      <aside className={`sidebar ${activeConvId ? "hidden-mobile" : ""}`}>
        <div className="sidebar-header">
          <div className="user-pill">
            <div className="avatar" style={{ background: user.avatar_color }}>
              {user.display_name.slice(0, 1).toUpperCase()}
              <span className="online-dot" />
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: "0.95rem" }}>{user.display_name}</div>
              <div style={{ fontSize: "0.75rem", color: "#94a3b8" }}>@{user.username}</div>
            </div>
          </div>
          <div className="sidebar-actions">
            <button
              type="button"
              className="icon-btn"
              title="Search messages"
              onClick={() => setShowSearchModal(true)}
            >
              <Search size={18} />
            </button>
            <button
              type="button"
              className="icon-btn"
              title="Starred messages"
              onClick={async () => {
                const starred = await client.listStarredMessages();
                setStarredModalMsgs(starred);
              }}
            >
              <Star size={18} />
            </button>
            <button
              type="button"
              className="icon-btn"
              title="New chat"
              onClick={() => setShowNewChat(true)}
            >
              <MessageSquarePlus size={18} />
            </button>
            <button
              type="button"
              className="icon-btn"
              title="Settings"
              onClick={() => setShowSettingsModal(true)}
            >
              <Settings size={18} />
            </button>
            <button type="button" className="icon-btn" title="Sign out" onClick={handleLogout}>
              <LogOut size={18} />
            </button>
          </div>
        </div>

        <div className="search-bar-inline">
          <input
            placeholder="Filter conversations..."
            value={convFilter}
            onChange={(e) => setConvFilter(e.target.value)}
          />
        </div>

        <div className="conv-list">
          {filteredConversations.map((c) => {
            const other = !c.is_group
              ? c.participants.find((p) => p.user.id !== user.id)?.user
              : null;
            const preview = c.last_message
              ? c.last_message.deleted_for_everyone
                ? "Deleted message"
                : c.last_message.content || `[${c.last_message.type}]`
              : "No messages yet";
            return (
              <button
                key={c.id}
                type="button"
                className={`conv-item ${c.id === activeConvId ? "active" : ""}`}
                onClick={() => setActiveConvId(c.id)}
              >
                <div
                  className="avatar"
                  style={{ background: other?.avatar_color || "#059669" }}
                >
                  {c.title.slice(0, 1).toUpperCase()}
                  {other?.online && <span className="online-dot" />}
                </div>
                <div className="conv-meta">
                  <div className="conv-top">
                    <span className="conv-title">{c.title}</span>
                    <span className="conv-time">
                      {c.last_message ? formatTime(c.last_message.created_at) : ""}
                    </span>
                  </div>
                  <div className="conv-bottom">
                    <span className="conv-preview">{preview}</span>
                    {c.unread_count > 0 && (
                      <span className="unread-badge">{c.unread_count}</span>
                    )}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </aside>

      <main className={`chat-pane ${!activeConvId ? "hidden-mobile" : ""}`}>
        {!activeConv ? (
          <div className="empty-state">
            <h2>Welcome to Messager</h2>
            <p>Select a conversation or click the new chat icon to start messaging.</p>
          </div>
        ) : (
          <>
            <header className="chat-header">
              <div className="chat-header-left">
                <button
                  type="button"
                  className="icon-btn mobile-back-btn"
                  onClick={() => setActiveConvId(null)}
                >
                  <ArrowLeft size={20} />
                </button>
                <div
                  className="avatar"
                  style={{ background: otherParticipant?.avatar_color || "#059669" }}
                >
                  {activeConv.title.slice(0, 1).toUpperCase()}
                  {otherParticipant?.online && <span className="online-dot" />}
                </div>
                <div>
                  <div style={{ fontWeight: 700 }}>{activeConv.title}</div>
                  <div className="chat-sub">
                    {typingNames.length > 0 ? (
                      <span style={{ color: "#10b981" }}>{typingNames.join(", ")} typing...</span>
                    ) : otherParticipant ? (
                      <span>{otherParticipant.online ? "Online" : "Offline"}</span>
                    ) : (
                      <span>{activeConv.participants.length} participants</span>
                    )}
                    {activeConv.disappearing_seconds ? (
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 4, color: "#f59e0b" }}>
                        <Timer size={12} /> {formatDisappearingLabel(activeConv.disappearing_seconds)}
                      </span>
                    ) : null}
                  </div>
                </div>
              </div>

              <div className="sidebar-actions">
                <button
                  type="button"
                  className="icon-btn"
                  title="Search in chat"
                  onClick={() => setShowSearchModal(true)}
                >
                  <Search size={18} />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  title="Disappearing messages & read receipts"
                  onClick={() => setShowSettingsModal(true)}
                >
                  <Timer size={18} />
                </button>
              </div>
            </header>

            {activeConv.pinned_messages.length > 0 && (
              <div className="pinned-banner">
                <div
                  className="pinned-banner-left"
                  onClick={() => jumpToMessage(activeConv.pinned_messages[0].id)}
                >
                  <Pin size={15} color="#f59e0b" />
                  <span>
                    <strong>Pinned:</strong>{" "}
                    {activeConv.pinned_messages[0].content ||
                      `[${activeConv.pinned_messages[0].type}]`}
                  </span>
                </div>
                <button
                  type="button"
                  style={{ fontSize: "0.78rem", color: "#fbbf24" }}
                  onClick={async () => {
                    await client.togglePin(activeConv.pinned_messages[0].id);
                  }}
                >
                  Unpin
                </button>
              </div>
            )}

            <div className="messages-scroll">
              {messages.map((m) => (
                <React.Fragment key={m.id}>
                  {activeConv.unread_from_message_id === m.id && (
                    <div className="unread-divider">Unread messages</div>
                  )}
                  <MessageBubble
                    message={m}
                    isMe={m.sender_id === user.id}
                    isGroup={activeConv.is_group}
                    isHighlighted={highlightedMsgId === m.id}
                    isMenuOpen={openMenuMsgId === m.id}
                    client={client}
                    onToggleMenu={() =>
                      setOpenMenuMsgId((prev) => (prev === m.id ? null : m.id))
                    }
                    onReply={(msg) => {
                      setEditingMsg(null);
                      setReplyTo(msg);
                    }}
                    onEdit={(msg) => {
                      setReplyTo(null);
                      setEditingMsg(msg);
                      setDraft(msg.content || "");
                    }}
                    onCopy={async (msg) => {
                      const text = msg.content || msg.attachment_name || "";
                      await navigator.clipboard.writeText(text);
                      showToast("Copied to clipboard");
                    }}
                    onForward={(msg) => setForwardMsg(msg)}
                    onReact={async (msg, emoji) => {
                      const updated = await client.toggleReaction(msg.id, emoji);
                      setMessages((prev) =>
                        prev.map((item) => (item.id === updated.id ? updated : item))
                      );
                    }}
                    onToggleStar={async (msg) => {
                      const updated = await client.toggleStar(msg.id);
                      setMessages((prev) =>
                        prev.map((item) => (item.id === updated.id ? updated : item))
                      );
                      showToast(updated.is_starred ? "Message starred" : "Removed star");
                    }}
                    onTogglePin={async (msg) => {
                      const updated = await client.togglePin(msg.id);
                      setMessages((prev) =>
                        prev.map((item) => (item.id === updated.id ? updated : item))
                      );
                      showToast(updated.is_pinned ? "Message pinned" : "Message unpinned");
                    }}
                    onMarkUnread={async (msg) => {
                      await client.markAsUnread(msg.id);
                      showToast("Marked as unread");
                    }}
                    onViewInfo={async (msg) => {
                      const info = await client.getMessageInfo(msg.id);
                      setInfoModal(info);
                    }}
                    onDeleteForMe={async (msg) => {
                      await client.deleteForMe(msg.id);
                      setMessages((prev) => prev.filter((item) => item.id !== msg.id));
                      showToast("Deleted for you");
                    }}
                    onDeleteForEveryone={async (msg) => {
                      const updated = await client.deleteForEveryone(msg.id);
                      setMessages((prev) =>
                        prev.map((item) => (item.id === updated.id ? updated : item))
                      );
                      showToast("Deleted for everyone");
                    }}
                    onJumpToMessage={(id) => jumpToMessage(id)}
                  />
                </React.Fragment>
              ))}
              <div ref={messagesEndRef} />
            </div>

            {(replyTo || editingMsg) && (
              <div className="composer-context">
                <div>
                  <strong>
                    {editingMsg
                      ? "Editing message"
                      : `Replying to ${replyTo?.sender_name}`}
                  </strong>
                  <div style={{ color: "#94a3b8", fontSize: "0.8rem" }}>
                    {(editingMsg || replyTo)?.content ||
                      `[${(editingMsg || replyTo)?.type}]`}
                  </div>
                </div>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => {
                    setReplyTo(null);
                    setEditingMsg(null);
                    if (editingMsg) setDraft("");
                  }}
                >
                  <X size={16} />
                </button>
              </div>
            )}

            <form className="composer" onSubmit={handleSend}>
              <input
                ref={fileInputRef}
                type="file"
                hidden
                onChange={handleFileChange}
              />
              <button
                type="button"
                className="icon-btn"
                title="Share media or document"
                onClick={() => fileInputRef.current?.click()}
              >
                <Paperclip size={19} />
              </button>

              {isRecording ? (
                <div className="recording-pill">
                  <span>Recording voice message... {formatDuration(recordingMs)}</span>
                  <button type="button" onClick={toggleVoiceRecording}>
                    <Square size={16} />
                  </button>
                </div>
              ) : (
                <input
                  className="composer-input"
                  placeholder="Type a message..."
                  value={draft}
                  onChange={(e) => {
                    setDraft(e.target.value);
                    if (wsRef.current?.readyState === WebSocket.OPEN && activeConvId) {
                      wsRef.current.send(
                        JSON.stringify({
                          event: "typing",
                          conversation_id: activeConvId,
                          is_typing: e.target.value.length > 0,
                        })
                      );
                    }
                  }}
                />
              )}

              <button
                type="button"
                className="icon-btn"
                title={isRecording ? "Stop and send voice" : "Record voice message"}
                onClick={toggleVoiceRecording}
              >
                {isRecording ? <Square size={18} color="#ef4444" /> : <Mic size={19} />}
              </button>

              {!isRecording && (
                <button type="submit" className="btn-primary" title="Send message">
                  <Send size={16} />
                </button>
              )}
            </form>
          </>
        )}
      </main>

      {showNewChat && (
        <NewChatModal
          users={users}
          onClose={() => setShowNewChat(false)}
          onCreate={async (input) => {
            const conv = await client.createConversation(input);
            setConversations((prev) =>
              prev.some((c) => c.id === conv.id) ? prev : [conv, ...prev]
            );
            setActiveConvId(conv.id);
          }}
        />
      )}

      {forwardMsg && (
        <ForwardModal
          conversations={conversations}
          message={forwardMsg}
          onClose={() => setForwardMsg(null)}
          onForward={async (targetIds) => {
            await client.forwardMessage(forwardMsg.id, targetIds);
            showToast("Message forwarded");
          }}
        />
      )}

      {infoModal && (
        <MessageInfoModal info={infoModal} onClose={() => setInfoModal(null)} />
      )}

      {starredModalMsgs && (
        <StarredModal
          messages={starredModalMsgs}
          onClose={() => setStarredModalMsgs(null)}
          onJump={(m) => jumpToMessage(m.id, m.conversation_id)}
        />
      )}

      {showSearchModal && (
        <SearchModal
          activeConversation={activeConv}
          onClose={() => setShowSearchModal(false)}
          onSearch={(q, scopeCurrent) =>
            client.searchMessages(q, scopeCurrent ? activeConv?.id : undefined)
          }
          onJump={(m) => jumpToMessage(m.id, m.conversation_id)}
        />
      )}

      {showSettingsModal && (
        <SettingsModal
          user={user}
          activeConversation={activeConv}
          onClose={() => setShowSettingsModal(false)}
          onToggleReadReceipts={async (enabled) => {
            const updated = await client.updateSettings({ read_receipts_enabled: enabled });
            setUser(updated);
            showToast(`Read receipts ${enabled ? "enabled" : "disabled"}`);
          }}
          onUpdateDisappearing={async (seconds) => {
            if (!activeConv) return;
            const updated = await client.updateDisappearing(activeConv.id, seconds);
            setConversations((prev) =>
              prev.map((c) => (c.id === updated.id ? updated : c))
            );
            showToast(
              seconds
                ? `Disappearing messages: ${formatDisappearingLabel(seconds)}`
                : "Disappearing messages turned off"
            );
          }}
          onChangePassword={async (currentPassword, newPassword) => {
            await client.changePassword(currentPassword, newPassword);
            showToast("Password updated");
          }}
        />
      )}

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
