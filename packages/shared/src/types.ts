export type MessageType = "text" | "image" | "video" | "document" | "voice";
export type DeliveryStatus = "sent" | "delivered" | "read";

export interface User {
  id: string;
  username: string;
  display_name: string;
  avatar_color: string;
  read_receipts_enabled: boolean;
  last_seen_at: string;
  online: boolean;
}

export interface AuthResponse {
  access_token: string;
  token_type: string;
  user: User;
}

export interface ReplySnippet {
  id: string;
  sender_id: string;
  sender_name: string;
  type: MessageType | string;
  content: string | null;
  deleted_for_everyone: boolean;
}

export interface ReactionGroup {
  emoji: string;
  count: number;
  user_ids: string[];
  reacted_by_me: boolean;
}

export interface Receipt {
  user_id: string;
  username: string;
  display_name: string;
  status: DeliveryStatus;
  delivered_at: string | null;
  read_at: string | null;
}

export interface Message {
  id: string;
  conversation_id: string;
  sender_id: string;
  sender_name: string;
  sender_avatar_color: string;
  type: MessageType;
  content: string | null;
  attachment_url: string | null;
  attachment_name: string | null;
  attachment_mime: string | null;
  attachment_size: number | null;
  voice_duration_ms: number | null;
  reply_to_id: string | null;
  reply_to: ReplySnippet | null;
  forwarded_from_id: string | null;
  forwarded_from_name: string | null;
  edited_at: string | null;
  deleted_for_everyone: boolean;
  deleted_for_everyone_at: string | null;
  is_pinned: boolean;
  pinned_by: string | null;
  pinned_at: string | null;
  is_starred: boolean;
  expires_at: string | null;
  created_at: string;
  reactions: ReactionGroup[];
  delivery_status: DeliveryStatus;
}

export interface MessageInfo {
  message: Message;
  receipts: Receipt[];
  read_receipts_restricted: boolean;
}

export interface ConversationParticipant {
  user: User;
  role: string;
  unread_count: number;
  unread_from_message_id: string | null;
}

export interface Conversation {
  id: string;
  title: string;
  is_group: boolean;
  disappearing_seconds: number | null;
  unread_count: number;
  unread_from_message_id: string | null;
  last_message: Message | null;
  pinned_messages: Message[];
  participants: ConversationParticipant[];
  updated_at: string;
}

export interface UploadResult {
  url: string;
  name: string;
  mime: string;
  size: number;
  suggested_type: "image" | "video" | "document" | "voice";
}

export interface SendMessageInput {
  type: MessageType;
  content?: string | null;
  attachment_url?: string | null;
  attachment_name?: string | null;
  attachment_mime?: string | null;
  attachment_size?: number | null;
  voice_duration_ms?: number | null;
  reply_to_id?: string | null;
}

export interface WsEvent {
  event: string;
  payload: Record<string, unknown>;
}
