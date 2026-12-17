import type {
  AuthResponse,
  Conversation,
  Message,
  MessageInfo,
  SendMessageInput,
  UploadResult,
  User,
} from "./types";

export class PulseChatClient {
  private baseUrl: string;
  private token: string | null = null;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
  }

  setBaseUrl(baseUrl: string): void {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
  }

  getBaseUrl(): string {
    return this.baseUrl;
  }

  setToken(token: string | null): void {
    this.token = token;
  }

  resolveAssetUrl(pathOrUrl: string | null | undefined): string | null {
    if (!pathOrUrl) return null;
    if (pathOrUrl.startsWith("http://") || pathOrUrl.startsWith("https://")) {
      return pathOrUrl;
    }
    return `${this.baseUrl}${pathOrUrl.startsWith("/") ? "" : "/"}${pathOrUrl}`;
  }

  getWsUrl(): string {
    if (!this.token) {
      throw new Error("Token required for WebSocket connection");
    }
    if (!this.baseUrl) {
      const proto = typeof window !== "undefined" && window.location.protocol === "https:" ? "wss:" : "ws:";
      const host = typeof window !== "undefined" ? window.location.host : "localhost:8000";
      return `${proto}//${host}/ws?token=${encodeURIComponent(this.token)}`;
    }
    const wsBase = this.baseUrl.replace(/^http/, "ws");
    return `${wsBase}/ws?token=${encodeURIComponent(this.token)}`;
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers = new Headers(init.headers);
    if (this.token) {
      headers.set("Authorization", `Bearer ${this.token}`);
    }
    if (!(init.body instanceof FormData) && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }

    const res = await fetch(`${this.baseUrl}${path}`, { ...init, headers });
    if (!res.ok) {
      let detail = `HTTP ${res.status}`;
      try {
        const err = await res.json();
        if (Array.isArray(err.detail)) {
          detail = err.detail
            .map((item: { loc?: Array<string | number>; msg?: string }) => {
              const field = item.loc && item.loc.length > 0 ? String(item.loc[item.loc.length - 1]) : "";
              return field && item.msg ? `${field}: ${item.msg}` : item.msg || JSON.stringify(item);
            })
            .join("; ");
        } else if (typeof err.detail === "string" && err.detail.trim()) {
          detail = err.detail;
        } else if (err.detail && typeof err.detail === "object") {
          detail = JSON.stringify(err.detail);
        } else if (typeof err.message === "string" && err.message.trim()) {
          detail = err.message;
        }
      } catch {
        // ignore JSON parse failure
      }
      throw new Error(detail);
    }
    return (await res.json()) as T;
  }

  // Auth & Users
  register(username: string, display_name: string, password: string): Promise<AuthResponse> {
    return this.request<AuthResponse>("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({ username, display_name, password }),
    });
  }

  login(username: string, password: string): Promise<AuthResponse> {
    return this.request<AuthResponse>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    });
  }

  changePassword(current_password: string, new_password: string): Promise<{ status: string }> {
    return this.request<{ status: string }>("/api/auth/change-password", {
      method: "POST",
      body: JSON.stringify({ current_password, new_password }),
    });
  }

  getMe(): Promise<User> {
    return this.request<User>("/api/users/me");
  }

  updateSettings(patch: { read_receipts_enabled?: boolean; display_name?: string }): Promise<User> {
    return this.request<User>("/api/users/me/settings", {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
  }

  listUsers(): Promise<User[]> {
    return this.request<User[]>("/api/users");
  }

  // Conversations
  listConversations(): Promise<Conversation[]> {
    return this.request<Conversation[]>("/api/conversations");
  }

  createConversation(input: {
    participant_ids: string[];
    title?: string;
    is_group?: boolean;
    disappearing_seconds?: number | null;
  }): Promise<Conversation> {
    return this.request<Conversation>("/api/conversations", {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  updateDisappearing(conversationId: string, disappearing_seconds: number | null): Promise<Conversation> {
    return this.request<Conversation>(`/api/conversations/${conversationId}/disappearing`, {
      method: "PATCH",
      body: JSON.stringify({ disappearing_seconds }),
    });
  }

  markConversationRead(conversationId: string): Promise<{ marked: number }> {
    return this.request<{ marked: number }>(`/api/conversations/${conversationId}/read`, {
      method: "POST",
    });
  }

  listPinnedMessages(conversationId: string): Promise<Message[]> {
    return this.request<Message[]>(`/api/conversations/${conversationId}/pinned`);
  }

  // Messages (all 18 operations)
  listMessages(conversationId: string, limit = 100): Promise<Message[]> {
    return this.request<Message[]>(`/api/conversations/${conversationId}/messages?limit=${limit}`);
  }

  sendMessage(conversationId: string, input: SendMessageInput): Promise<Message> {
    return this.request<Message>(`/api/conversations/${conversationId}/messages`, {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  editMessage(messageId: string, content: string): Promise<Message> {
    return this.request<Message>(`/api/messages/${messageId}`, {
      method: "PATCH",
      body: JSON.stringify({ content }),
    });
  }

  deleteForMe(messageId: string): Promise<{ status: string; message_id: string }> {
    return this.request<{ status: string; message_id: string }>(`/api/messages/${messageId}/for-me`, {
      method: "DELETE",
    });
  }

  deleteForEveryone(messageId: string): Promise<Message> {
    return this.request<Message>(`/api/messages/${messageId}/for-everyone`, {
      method: "DELETE",
    });
  }

  forwardMessage(messageId: string, target_conversation_ids: string[]): Promise<Message[]> {
    return this.request<Message[]>(`/api/messages/${messageId}/forward`, {
      method: "POST",
      body: JSON.stringify({ target_conversation_ids }),
    });
  }

  toggleReaction(messageId: string, emoji: string): Promise<Message> {
    return this.request<Message>(`/api/messages/${messageId}/reactions`, {
      method: "POST",
      body: JSON.stringify({ emoji }),
    });
  }

  toggleStar(messageId: string): Promise<Message> {
    return this.request<Message>(`/api/messages/${messageId}/star`, {
      method: "POST",
    });
  }

  listStarredMessages(): Promise<Message[]> {
    return this.request<Message[]>("/api/messages/starred");
  }

  togglePin(messageId: string): Promise<Message> {
    return this.request<Message>(`/api/messages/${messageId}/pin`, {
      method: "POST",
    });
  }

  searchMessages(query: string, conversationId?: string): Promise<Message[]> {
    const params = new URLSearchParams({ q: query });
    if (conversationId) {
      params.set("conversation_id", conversationId);
    }
    return this.request<Message[]>(`/api/messages/search?${params.toString()}`);
  }

  markAsUnread(messageId: string): Promise<{
    conversation_id: string;
    unread_from_message_id: string;
    unread_count: number;
  }> {
    return this.request(`/api/messages/${messageId}/unread`, { method: "POST" });
  }

  getMessageInfo(messageId: string): Promise<MessageInfo> {
    return this.request<MessageInfo>(`/api/messages/${messageId}/info`);
  }

  uploadFile(file: File | Blob | { uri: string; name: string; type: string }, filename?: string): Promise<UploadResult> {
    const form = new FormData();
    if (typeof Blob !== "undefined" && file instanceof Blob) {
      form.append("file", file, filename || (file as File).name || "upload.bin");
    } else {
      // React Native FormData file object
      form.append("file", file as unknown as Blob);
    }
    return this.request<UploadResult>("/api/uploads", {
      method: "POST",
      body: form,
    });
  }
}
