import React, { useState } from "react";
import {
  Modal,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import {
  DISAPPEARING_OPTIONS,
  QUICK_REACTIONS,
  formatDateTime,
  type Conversation,
  type Message,
  type MessageInfo,
  type User,
} from "@pulsechat/shared";

export const MessageActionsModal: React.FC<{
  message: Message | null;
  currentUserId: string;
  onClose: () => void;
  onReact: (msg: Message, emoji: string) => void;
  onReply: (msg: Message) => void;
  onCopy: (msg: Message) => void;
  onForward: (msg: Message) => void;
  onEdit: (msg: Message) => void;
  onStar: (msg: Message) => void;
  onPin: (msg: Message) => void;
  onMarkUnread: (msg: Message) => void;
  onViewInfo: (msg: Message) => void;
  onDeleteForMe: (msg: Message) => void;
  onDeleteForEveryone: (msg: Message) => void;
}> = ({
  message,
  currentUserId,
  onClose,
  onReact,
  onReply,
  onCopy,
  onForward,
  onEdit,
  onStar,
  onPin,
  onMarkUnread,
  onViewInfo,
  onDeleteForMe,
  onDeleteForEveryone,
}) => {
  if (!message) return null;
  const isMe = message.sender_id === currentUserId;

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={onClose}>
        <View style={styles.sheet} onStartShouldSetResponder={() => true}>
          {!message.deleted_for_everyone && (
            <View style={styles.emojiBar}>
              {QUICK_REACTIONS.map((emoji) => (
                <TouchableOpacity
                  key={emoji}
                  style={styles.emojiBtn}
                  onPress={() => {
                    onReact(message, emoji);
                    onClose();
                  }}
                >
                  <Text style={{ fontSize: 22 }}>{emoji}</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}
          <ScrollView>
            {!message.deleted_for_everyone && (
              <>
                <ActionRow label="Reply" onPress={() => { onReply(message); onClose(); }} />
                <ActionRow label="Copy message" onPress={() => { onCopy(message); onClose(); }} />
                <ActionRow label="Forward" onPress={() => { onForward(message); onClose(); }} />
                {isMe && message.type === "text" && (
                  <ActionRow label="Edit message" onPress={() => { onEdit(message); onClose(); }} />
                )}
                <ActionRow
                  label={message.is_starred ? "Unstar message" : "Star message"}
                  onPress={() => { onStar(message); onClose(); }}
                />
                <ActionRow
                  label={message.is_pinned ? "Unpin message" : "Pin message"}
                  onPress={() => { onPin(message); onClose(); }}
                />
                <ActionRow label="Mark as unread from here" onPress={() => { onMarkUnread(message); onClose(); }} />
                <ActionRow label="Message info" onPress={() => { onViewInfo(message); onClose(); }} />
              </>
            )}
            <ActionRow
              label="Delete for me"
              danger
              onPress={() => { onDeleteForMe(message); onClose(); }}
            />
            {isMe && !message.deleted_for_everyone && (
              <ActionRow
                label="Delete for everyone"
                danger
                onPress={() => { onDeleteForEveryone(message); onClose(); }}
              />
            )}
          </ScrollView>
        </View>
      </TouchableOpacity>
    </Modal>
  );
};

const ActionRow: React.FC<{ label: string; danger?: boolean; onPress: () => void }> = ({
  label,
  danger,
  onPress,
}) => (
  <TouchableOpacity style={styles.actionRow} onPress={onPress}>
    <Text style={[styles.actionLabel, danger && { color: "#fca5a5" }]}>{label}</Text>
  </TouchableOpacity>
);

export const InfoModal: React.FC<{ info: MessageInfo | null; onClose: () => void }> = ({
  info,
  onClose,
}) => (
  <Modal visible={Boolean(info)} transparent animationType="fade" onRequestClose={onClose}>
    <View style={styles.centerBackdrop}>
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Message Information</Text>
        {info && (
          <ScrollView style={{ maxHeight: 360 }}>
            <Text style={styles.metaLine}>Sender: {info.message.sender_name}</Text>
            <Text style={styles.metaLine}>Sent: {formatDateTime(info.message.created_at)}</Text>
            {info.message.edited_at && (
              <Text style={styles.metaLine}>Edited: {formatDateTime(info.message.edited_at)}</Text>
            )}
            {info.message.expires_at && (
              <Text style={styles.metaLine}>Expires: {formatDateTime(info.message.expires_at)}</Text>
            )}
            {info.read_receipts_restricted && (
              <Text style={[styles.metaLine, { color: "#fbbf24" }]}>
                Read receipts are disabled in your privacy settings.
              </Text>
            )}
            <Text style={[styles.cardTitle, { fontSize: 15, marginTop: 12 }]}>Receipts</Text>
            {info.receipts.map((r) => (
              <View key={r.user_id} style={styles.rowBox}>
                <Text style={styles.rowTitle}>
                  {r.display_name} ({r.status})
                </Text>
                <Text style={styles.rowSub}>
                  Delivered: {formatDateTime(r.delivered_at)} • Read: {formatDateTime(r.read_at)}
                </Text>
              </View>
            ))}
          </ScrollView>
        )}
        <TouchableOpacity style={styles.primaryBtn} onPress={onClose}>
          <Text style={styles.primaryBtnText}>Close</Text>
        </TouchableOpacity>
      </View>
    </View>
  </Modal>
);

export const SearchAndStarredModal: React.FC<{
  visible: boolean;
  mode: "search" | "starred";
  onClose: () => void;
  onSearch: (q: string) => Promise<Message[]>;
  initialMessages?: Message[];
  onSelectMessage: (msg: Message) => void;
}> = ({ visible, mode, onClose, onSearch, initialMessages = [], onSelectMessage }) => {
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<Message[]>(initialMessages);

  React.useEffect(() => {
    setItems(initialMessages);
  }, [initialMessages, visible]);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.centerBackdrop}>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>
            {mode === "search" ? "Search Messages" : "Starred Messages"}
          </Text>
          {mode === "search" && (
            <View style={{ flexDirection: "row", gap: 8, marginBottom: 10 }}>
              <TextInput
                style={[styles.input, { flex: 1 }]}
                placeholder="Search text or filename..."
                placeholderTextColor="#64748b"
                value={query}
                onChangeText={setQuery}
              />
              <TouchableOpacity
                style={styles.primaryBtn}
                onPress={async () => {
                  if (query.trim()) setItems(await onSearch(query.trim()));
                }}
              >
                <Text style={styles.primaryBtnText}>Go</Text>
              </TouchableOpacity>
            </View>
          )}
          <ScrollView style={{ maxHeight: 320 }}>
            {items.length === 0 ? (
              <Text style={styles.metaLine}>No messages to show.</Text>
            ) : (
              items.map((m) => (
                <TouchableOpacity
                  key={m.id}
                  style={styles.rowBox}
                  onPress={() => {
                    onSelectMessage(m);
                    onClose();
                  }}
                >
                  <Text style={styles.rowTitle}>{m.sender_name}</Text>
                  <Text style={styles.rowSub}>{m.content || m.attachment_name || `[${m.type}]`}</Text>
                </TouchableOpacity>
              ))
            )}
          </ScrollView>
          <TouchableOpacity style={styles.secondaryBtn} onPress={onClose}>
            <Text style={{ color: "#f8fafc", fontWeight: "600" }}>Close</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

export const SettingsAndNewChatModal: React.FC<{
  visible: boolean;
  mode: "settings" | "new-chat" | "forward";
  user: User;
  users: User[];
  conversations: Conversation[];
  activeConversation: Conversation | null;
  onClose: () => void;
  onToggleReadReceipts: (v: boolean) => void;
  onUpdateDisappearing: (seconds: number | null) => void;
  onCreateConversation: (participantIds: string[], title?: string) => void;
  onForwardToConversations: (convIds: string[]) => void;
}> = ({
  visible,
  mode,
  user,
  users,
  conversations,
  activeConversation,
  onClose,
  onToggleReadReceipts,
  onUpdateDisappearing,
  onCreateConversation,
  onForwardToConversations,
}) => {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [groupTitle, setGroupTitle] = useState("");

  const toggleId = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.centerBackdrop}>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>
            {mode === "settings"
              ? "Messaging Settings"
              : mode === "new-chat"
              ? "New Conversation"
              : "Forward Message"}
          </Text>

          {mode === "settings" && (
            <ScrollView style={{ maxHeight: 360 }}>
              <View style={[styles.rowBox, { flexDirection: "row", justifyContent: "space-between", alignItems: "center" }]}>
                <View style={{ flex: 1, paddingRight: 8 }}>
                  <Text style={styles.rowTitle}>Read Receipts</Text>
                  <Text style={styles.rowSub}>Share &amp; view read timestamps</Text>
                </View>
                <Switch
                  value={user.read_receipts_enabled}
                  onValueChange={onToggleReadReceipts}
                />
              </View>
              {activeConversation && (
                <>
                  <Text style={[styles.cardTitle, { fontSize: 15, marginTop: 10 }]}>
                    Disappearing Messages ({activeConversation.title})
                  </Text>
                  {DISAPPEARING_OPTIONS.map((opt) => (
                    <TouchableOpacity
                      key={opt.label}
                      style={[
                        styles.rowBox,
                        activeConversation.disappearing_seconds === opt.seconds && {
                          borderColor: "#10b981",
                          borderWidth: 1,
                        },
                      ]}
                      onPress={() => onUpdateDisappearing(opt.seconds)}
                    >
                      <Text style={styles.rowTitle}>{opt.label}</Text>
                    </TouchableOpacity>
                  ))}
                </>
              )}
            </ScrollView>
          )}

          {mode === "new-chat" && (
            <>
              <TextInput
                style={[styles.input, { marginBottom: 8 }]}
                placeholder="Group title (optional)"
                placeholderTextColor="#64748b"
                value={groupTitle}
                onChangeText={setGroupTitle}
              />
              <ScrollView style={{ maxHeight: 240 }}>
                {users.map((u) => (
                  <TouchableOpacity
                    key={u.id}
                    style={[
                      styles.rowBox,
                      selectedIds.includes(u.id) && { borderColor: "#10b981", borderWidth: 1 },
                    ]}
                    onPress={() => toggleId(u.id)}
                  >
                    <Text style={styles.rowTitle}>
                      {u.display_name} (@{u.username})
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
              <TouchableOpacity
                style={styles.primaryBtn}
                onPress={() => {
                  if (selectedIds.length > 0) {
                    onCreateConversation(selectedIds, groupTitle.trim() || undefined);
                    setSelectedIds([]);
                    setGroupTitle("");
                    onClose();
                  }
                }}
              >
                <Text style={styles.primaryBtnText}>Start Chat</Text>
              </TouchableOpacity>
            </>
          )}

          {mode === "forward" && (
            <>
              <ScrollView style={{ maxHeight: 260 }}>
                {conversations.map((c) => (
                  <TouchableOpacity
                    key={c.id}
                    style={[
                      styles.rowBox,
                      selectedIds.includes(c.id) && { borderColor: "#10b981", borderWidth: 1 },
                    ]}
                    onPress={() => toggleId(c.id)}
                  >
                    <Text style={styles.rowTitle}>{c.title}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
              <TouchableOpacity
                style={styles.primaryBtn}
                onPress={() => {
                  if (selectedIds.length > 0) {
                    onForwardToConversations(selectedIds);
                    setSelectedIds([]);
                    onClose();
                  }
                }}
              >
                <Text style={styles.primaryBtnText}>Forward ({selectedIds.length})</Text>
              </TouchableOpacity>
            </>
          )}

          <TouchableOpacity style={styles.secondaryBtn} onPress={onClose}>
            <Text style={{ color: "#f8fafc", fontWeight: "600" }}>Close</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(2,6,23,0.7)", justifyContent: "flex-end" },
  sheet: {
    backgroundColor: "#111827",
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 16,
    maxHeight: "75%",
  },
  emojiBar: {
    flexDirection: "row",
    justifyContent: "space-around",
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#273449",
    marginBottom: 8,
  },
  emojiBtn: { padding: 6 },
  actionRow: { paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: "#1e293b" },
  actionLabel: { color: "#f8fafc", fontSize: 15, fontWeight: "500" },
  centerBackdrop: {
    flex: 1,
    backgroundColor: "rgba(2,6,23,0.75)",
    justifyContent: "center",
    padding: 20,
  },
  card: {
    backgroundColor: "#111827",
    borderRadius: 16,
    padding: 18,
    borderWidth: 1,
    borderColor: "#273449",
    gap: 10,
  },
  cardTitle: { color: "#f8fafc", fontSize: 18, fontWeight: "700" },
  metaLine: { color: "#cbd5e1", fontSize: 13, marginBottom: 4 },
  rowBox: { backgroundColor: "#1e293b", padding: 10, borderRadius: 10, marginBottom: 6 },
  rowTitle: { color: "#f8fafc", fontWeight: "600", fontSize: 14 },
  rowSub: { color: "#94a3b8", fontSize: 12, marginTop: 2 },
  input: {
    backgroundColor: "#0f172a",
    color: "#f8fafc",
    borderWidth: 1,
    borderColor: "#273449",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  primaryBtn: {
    backgroundColor: "#10b981",
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 16,
    alignItems: "center",
  },
  primaryBtnText: { color: "#032016", fontWeight: "700", fontSize: 14 },
  secondaryBtn: {
    backgroundColor: "#1e293b",
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: "center",
  },
});
