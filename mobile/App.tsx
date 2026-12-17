import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  SafeAreaView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { StatusBar } from "expo-status-bar";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Clipboard from "expo-clipboard";
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import { Audio } from "expo-av";
import { Ionicons } from "@expo/vector-icons";
import {
  PulseChatClient,
  evaluatePasswordStrength,
  formatDisappearingLabel,
  formatTime,
  type AuthResponse,
  type Conversation,
  type Message,
  type MessageInfo,
  type User,
  type WsEvent,
} from "@pulsechat/shared";
import { MessageItem } from "./src/MessageItem";
import {
  InfoModal,
  MessageActionsModal,
  SearchAndStarredModal,
  SettingsAndNewChatModal,
} from "./src/Modals";

const DEFAULT_API_URL =
  Platform.OS === "android" ? "http://10.0.2.2:8000" : "http://localhost:8000";

export default function App() {
  const [apiUrl, setApiUrl] = useState(DEFAULT_API_URL);
  const client = useMemo(() => new PulseChatClient(apiUrl), [apiUrl]);

  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);

  // Auth form
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  // Composer & actions
  const [draft, setDraft] = useState("");
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [editingMsg, setEditingMsg] = useState<Message | null>(null);
  const [actionMsg, setActionMsg] = useState<Message | null>(null);
  const [infoModal, setInfoModal] = useState<MessageInfo | null>(null);
  const [forwardMsg, setForwardMsg] = useState<Message | null>(null);
  const [searchOrStarred, setSearchOrStarred] = useState<{
    mode: "search" | "starred";
    items: Message[];
  } | null>(null);
  const [configModal, setConfigModal] = useState<"settings" | "new-chat" | "forward" | null>(null);
  const [typingByConv, setTypingByConv] = useState<Record<string, string[]>>({});
  const [recording, setRecording] = useState<Audio.Recording | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const activeConvIdRef = useRef<string | null>(null);
  activeConvIdRef.current = activeConvId;

  useEffect(() => {
    AsyncStorage.multiGet(["messager_token", "messager_api_url"]).then((entries) => {
      const savedToken = entries[0]?.[1];
      const savedUrl = entries[1]?.[1];
      if (savedUrl) setApiUrl(savedUrl);
      if (savedToken) setToken(savedToken);
    });
  }, []);

  const loadInitial = useCallback(async () => {
    const [me, allUsers, convs] = await Promise.all([
      client.getMe(),
      client.listUsers(),
      client.listConversations(),
    ]);
    setUser(me);
    setUsers(allUsers);
    setConversations(convs);
  }, [client]);

  useEffect(() => {
    if (!token) return;
    client.setToken(token);
    loadInitial().catch(() => {
      AsyncStorage.removeItem("messager_token");
      setToken(null);
      setUser(null);
    });
  }, [token, client, loadInitial]);

  useEffect(() => {
    if (!token || !activeConvId) return;
    client.listMessages(activeConvId).then((msgs) => {
      setMessages(msgs);
      client.markConversationRead(activeConvId).catch(() => {});
    });
  }, [token, activeConvId, client]);

  useEffect(() => {
    if (!token || !user) return;
    const ws = new WebSocket(client.getWsUrl());
    wsRef.current = ws;

    ws.onmessage = (ev) => {
      try {
        const parsed = JSON.parse(ev.data) as WsEvent;
        const payload = parsed.payload as Record<string, unknown>;
        if (parsed.event === "message.created") {
          const msg = payload as unknown as Message;
          if (msg.conversation_id === activeConvIdRef.current) {
            setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
            if (msg.sender_id !== user.id) {
              client.markConversationRead(msg.conversation_id).catch(() => {});
            }
          }
        } else if (
          parsed.event === "message.updated" ||
          parsed.event === "message.deleted_everyone"
        ) {
          const msg = payload as unknown as Message;
          if (msg.conversation_id === activeConvIdRef.current) {
            setMessages((prev) => prev.map((m) => (m.id === msg.id ? msg : m)));
          }
        } else if (parsed.event === "message.deleted_for_me") {
          const msgId = payload.message_id as string;
          setMessages((prev) => prev.filter((m) => m.id !== msgId));
        } else if (parsed.event === "message.expired") {
          const ids = (payload.message_ids as string[]) || [];
          setMessages((prev) => prev.filter((m) => !ids.includes(m.id)));
        } else if (parsed.event === "receipt.updated") {
          const msgId = payload.message_id as string;
          const status = payload.status as Message["delivery_status"];
          setMessages((prev) =>
            prev.map((m) => (m.id === msgId ? { ...m, delivery_status: status } : m))
          );
        } else if (
          parsed.event === "conversation.created" ||
          parsed.event === "conversation.updated"
        ) {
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
        } else if (parsed.event === "typing.updated") {
          const cid = payload.conversation_id as string;
          const uid = payload.user_id as string;
          const isTyping = Boolean(payload.is_typing);
          setTypingByConv((prev) => {
            const cur = prev[cid] || [];
            const next = isTyping
              ? Array.from(new Set([...cur, uid]))
              : cur.filter((x) => x !== uid);
            return { ...prev, [cid]: next };
          });
        }
      } catch {
        // ignore invalid frames
      }
    };

    return () => {
      ws.close();
      wsRef.current = null;
    };
  }, [token, user?.id, client]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleAuth = async (authPromise: Promise<AuthResponse>) => {
    try {
      const auth = await authPromise;
      await AsyncStorage.multiSet([
        ["messager_token", auth.access_token],
        ["messager_api_url", apiUrl],
      ]);
      client.setToken(auth.access_token);
      setToken(auth.access_token);
      setUser(auth.user);
    } catch (err) {
      Alert.alert("Auth Error", err instanceof Error ? err.message : "Failed");
    }
  };

  const handleSend = async () => {
    if (!activeConvId || !draft.trim()) return;
    const text = draft.trim();
    setDraft("");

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
  };

  const pickImageOrVideo = async () => {
    if (!activeConvId) return;
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert("Permission required", "Allow photo library access to share media.");
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images", "videos"],
      quality: 0.85,
    });
    if (res.canceled || !res.assets[0]) return;
    const asset = res.assets[0];
    const uploaded = await client.uploadFile({
      uri: asset.uri,
      name: asset.fileName || `media-${Date.now()}.jpg`,
      type: asset.mimeType || "image/jpeg",
    });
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
  };

  const pickDocument = async () => {
    if (!activeConvId) return;
    const res = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
    if (res.canceled || !res.assets[0]) return;
    const doc = res.assets[0];
    const uploaded = await client.uploadFile({
      uri: doc.uri,
      name: doc.name,
      type: doc.mimeType || "application/octet-stream",
    });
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
  };

  const toggleVoiceRecording = async () => {
    if (!activeConvId) return;
    if (recording) {
      await recording.stopAndUnloadAsync();
      const status = await recording.getStatusAsync();
      const uri = recording.getURI();
      setRecording(null);
      if (!uri) return;
      const uploaded = await client.uploadFile({
        uri,
        name: `voice-${Date.now()}.m4a`,
        type: "audio/mp4",
      });
      const created = await client.sendMessage(activeConvId, {
        type: "voice",
        attachment_url: uploaded.url,
        attachment_name: uploaded.name,
        attachment_mime: uploaded.mime,
        attachment_size: uploaded.size,
        voice_duration_ms: status.durationMillis ?? 0,
        reply_to_id: replyTo?.id ?? null,
      });
      setReplyTo(null);
      setMessages((prev) => (prev.some((m) => m.id === created.id) ? prev : [...prev, created]));
      return;
    }

    const perm = await Audio.requestPermissionsAsync();
    if (!perm.granted) {
      Alert.alert("Microphone required", "Grant microphone permission to record voice notes.");
      return;
    }
    await Audio.setAudioModeAsync({ allowsRecordingIOS: true, playsInSilentModeIOS: true });
    const { recording: rec } = await Audio.Recording.createAsync(
      Audio.RecordingOptionsPresets.HIGH_QUALITY
    );
    setRecording(rec);
  };

  const activeConv = conversations.find((c) => c.id === activeConvId) || null;

  const passwordStrength = evaluatePasswordStrength(password, username);

  if (!token || !user) {
    return (
      <SafeAreaView style={styles.container}>
        <StatusBar style="light" />
        <View style={styles.authBox}>
          <Text style={styles.brand}>Messager</Text>
          <Text style={styles.subtitle}>Secure messaging across iOS, Android &amp; Web</Text>

          <TextInput
            style={styles.input}
            placeholder="Backend API URL"
            placeholderTextColor="#64748b"
            value={apiUrl}
            onChangeText={setApiUrl}
            autoCapitalize="none"
          />

          <View style={styles.tabRow}>
            <TouchableOpacity
              style={[styles.tab, authMode === "login" && styles.tabActive]}
              onPress={() => setAuthMode("login")}
            >
              <Text style={[styles.tabText, authMode === "login" && styles.tabTextActive]}>
                Sign In
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.tab, authMode === "register" && styles.tabActive]}
              onPress={() => setAuthMode("register")}
            >
              <Text style={[styles.tabText, authMode === "register" && styles.tabTextActive]}>
                Sign Up
              </Text>
            </TouchableOpacity>
          </View>

          <TextInput
            style={styles.input}
            placeholder="Username"
            placeholderTextColor="#64748b"
            value={username}
            onChangeText={setUsername}
            autoCapitalize="none"
          />
          {authMode === "register" && (
            <TextInput
              style={styles.input}
              placeholder="Display Name"
              placeholderTextColor="#64748b"
              value={displayName}
              onChangeText={setDisplayName}
            />
          )}
          <View style={styles.passwordWrap}>
            <TextInput
              style={[styles.input, { flex: 1, borderWidth: 0 }]}
              placeholder="Password"
              placeholderTextColor="#64748b"
              value={password}
              onChangeText={setPassword}
              secureTextEntry={!showPassword}
            />
            <TouchableOpacity
              style={{ paddingHorizontal: 12 }}
              onPress={() => setShowPassword((prev) => !prev)}
            >
              <Ionicons name={showPassword ? "eye-off" : "eye"} size={20} color="#94a3b8" />
            </TouchableOpacity>
          </View>

          {authMode === "register" && (
            <>
              <TextInput
                style={styles.input}
                placeholder="Confirm Password"
                placeholderTextColor="#64748b"
                value={confirmPassword}
                onChangeText={setConfirmPassword}
                secureTextEntry={!showPassword}
              />
              <View style={styles.strengthBox}>
                <Text style={{ color: passwordStrength.isValid ? "#10b981" : "#f59e0b", fontWeight: "700", fontSize: 12 }}>
                  Password Security: {passwordStrength.label}
                </Text>
                <Text style={{ color: "#94a3b8", fontSize: 11, marginTop: 4 }}>
                  Requires 8+ chars, uppercase, lowercase, number, and special character.
                </Text>
              </View>
            </>
          )}

          <TouchableOpacity
            style={styles.primaryBtn}
            onPress={() => {
              if (authMode === "register") {
                if (!passwordStrength.isValid) {
                  Alert.alert("Weak Password", "Use 8+ chars with upper, lower, number, and special character.");
                  return;
                }
                if (password !== confirmPassword) {
                  Alert.alert("Password Mismatch", "Passwords do not match.");
                  return;
                }
              }
              handleAuth(
                authMode === "login"
                  ? client.login(username, password)
                  : client.register(username, displayName || username, password)
              );
            }}
          >
            <Text style={styles.primaryBtnText}>
              {authMode === "login" ? "Sign In" : "Create Secure Account"}
            </Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar style="light" />
      {!activeConv ? (
        <View style={{ flex: 1 }}>
          <View style={styles.header}>
            <Text style={styles.headerTitle}>Chats ({user.display_name})</Text>
            <View style={{ flexDirection: "row", gap: 14 }}>
              <TouchableOpacity
                onPress={() => setSearchOrStarred({ mode: "search", items: [] })}
              >
                <Ionicons name="search" size={22} color="#cbd5e1" />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={async () => {
                  const starred = await client.listStarredMessages();
                  setSearchOrStarred({ mode: "starred", items: starred });
                }}
              >
                <Ionicons name="star" size={22} color="#fbbf24" />
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setConfigModal("new-chat")}>
                <Ionicons name="create-outline" size={22} color="#10b981" />
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setConfigModal("settings")}>
                <Ionicons name="settings-outline" size={22} color="#cbd5e1" />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={async () => {
                  await AsyncStorage.removeItem("messager_token");
                  setToken(null);
                  setUser(null);
                }}
              >
                <Ionicons name="log-out-outline" size={22} color="#fca5a5" />
              </TouchableOpacity>
            </View>
          </View>

          <FlatList
            data={conversations}
            keyExtractor={(item) => item.id}
            renderItem={({ item }) => (
              <TouchableOpacity
                style={styles.convRow}
                onPress={() => setActiveConvId(item.id)}
              >
                <View style={styles.avatar}>
                  <Text style={styles.avatarText}>
                    {item.title.slice(0, 1).toUpperCase()}
                  </Text>
                </View>
                <View style={{ flex: 1 }}>
                  <View style={styles.convTop}>
                    <Text style={styles.convTitle}>{item.title}</Text>
                    <Text style={styles.convTime}>
                      {item.last_message ? formatTime(item.last_message.created_at) : ""}
                    </Text>
                  </View>
                  <View style={styles.convTop}>
                    <Text style={styles.convSub} numberOfLines={1}>
                      {item.last_message
                        ? item.last_message.deleted_for_everyone
                          ? "Deleted message"
                          : item.last_message.content || `[${item.last_message.type}]`
                        : "No messages yet"}
                    </Text>
                    {item.unread_count > 0 && (
                      <View style={styles.badge}>
                        <Text style={styles.badgeText}>{item.unread_count}</Text>
                      </View>
                    )}
                  </View>
                </View>
              </TouchableOpacity>
            )}
          />
        </View>
      ) : (
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <View style={styles.header}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <TouchableOpacity onPress={() => setActiveConvId(null)}>
                <Ionicons name="arrow-back" size={22} color="#f8fafc" />
              </TouchableOpacity>
              <View>
                <Text style={styles.headerTitle}>{activeConv.title}</Text>
                <Text style={styles.headerSub}>
                  {(typingByConv[activeConv.id] || []).length > 0
                    ? "Typing..."
                    : activeConv.disappearing_seconds
                    ? `Disappearing: ${formatDisappearingLabel(activeConv.disappearing_seconds)}`
                    : `${activeConv.participants.length} participants`}
                </Text>
              </View>
            </View>
            <View style={{ flexDirection: "row", gap: 14 }}>
              <TouchableOpacity
                onPress={() => setSearchOrStarred({ mode: "search", items: [] })}
              >
                <Ionicons name="search" size={21} color="#cbd5e1" />
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setConfigModal("settings")}>
                <Ionicons name="timer-outline" size={22} color="#cbd5e1" />
              </TouchableOpacity>
            </View>
          </View>

          {activeConv.pinned_messages.length > 0 && (
            <View style={styles.pinnedBanner}>
              <Ionicons name="pin" size={14} color="#fbbf24" />
              <Text style={styles.pinnedText} numberOfLines={1}>
                Pinned: {activeConv.pinned_messages[0].content || `[${activeConv.pinned_messages[0].type}]`}
              </Text>
            </View>
          )}

          <FlatList
            data={messages}
            keyExtractor={(m) => m.id}
            contentContainerStyle={{ padding: 12 }}
            renderItem={({ item }) => (
              <View>
                {activeConv.unread_from_message_id === item.id && (
                  <View style={styles.unreadDivider}>
                    <Text style={styles.unreadDividerText}>Unread messages</Text>
                  </View>
                )}
                <MessageItem
                  message={item}
                  isMe={item.sender_id === user.id}
                  isGroup={activeConv.is_group}
                  client={client}
                  onLongPress={(msg) => setActionMsg(msg)}
                  onPressReaction={async (msg, emoji) => {
                    const updated = await client.toggleReaction(msg.id, emoji);
                    setMessages((prev) =>
                      prev.map((m) => (m.id === updated.id ? updated : m))
                    );
                  }}
                />
              </View>
            )}
          />

          {(replyTo || editingMsg) && (
            <View style={styles.contextBar}>
              <Text style={{ color: "#cbd5e1", flex: 1 }} numberOfLines={1}>
                {editingMsg ? "Editing: " : `Replying to ${replyTo?.sender_name}: `}
                {(editingMsg || replyTo)?.content || `[${(editingMsg || replyTo)?.type}]`}
              </Text>
              <TouchableOpacity
                onPress={() => {
                  setReplyTo(null);
                  setEditingMsg(null);
                  if (editingMsg) setDraft("");
                }}
              >
                <Ionicons name="close" size={18} color="#94a3b8" />
              </TouchableOpacity>
            </View>
          )}

          <View style={styles.composer}>
            <TouchableOpacity onPress={pickImageOrVideo}>
              <Ionicons name="image-outline" size={22} color="#94a3b8" />
            </TouchableOpacity>
            <TouchableOpacity onPress={pickDocument}>
              <Ionicons name="document-attach-outline" size={22} color="#94a3b8" />
            </TouchableOpacity>
            <TextInput
              style={styles.composerInput}
              placeholder={recording ? "Recording voice..." : "Type a message..."}
              placeholderTextColor="#64748b"
              value={draft}
              editable={!recording}
              onChangeText={(txt) => {
                setDraft(txt);
                if (wsRef.current?.readyState === WebSocket.OPEN) {
                  wsRef.current.send(
                    JSON.stringify({
                      event: "typing",
                      conversation_id: activeConv.id,
                      is_typing: txt.length > 0,
                    })
                  );
                }
              }}
            />
            <TouchableOpacity onPress={toggleVoiceRecording}>
              <Ionicons
                name={recording ? "stop-circle" : "mic-outline"}
                size={24}
                color={recording ? "#ef4444" : "#94a3b8"}
              />
            </TouchableOpacity>
            {!recording && (
              <TouchableOpacity style={styles.sendBtn} onPress={handleSend}>
                <Ionicons name="send" size={18} color="#032016" />
              </TouchableOpacity>
            )}
          </View>
        </KeyboardAvoidingView>
      )}

      <MessageActionsModal
        message={actionMsg}
        currentUserId={user.id}
        onClose={() => setActionMsg(null)}
        onReact={async (msg, emoji) => {
          const updated = await client.toggleReaction(msg.id, emoji);
          setMessages((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
        }}
        onReply={(msg) => {
          setEditingMsg(null);
          setReplyTo(msg);
        }}
        onCopy={async (msg) => {
          await Clipboard.setStringAsync(msg.content || msg.attachment_name || "");
          Alert.alert("Copied", "Message copied to clipboard");
        }}
        onForward={(msg) => {
          setForwardMsg(msg);
          setConfigModal("forward");
        }}
        onEdit={(msg) => {
          setReplyTo(null);
          setEditingMsg(msg);
          setDraft(msg.content || "");
        }}
        onStar={async (msg) => {
          const updated = await client.toggleStar(msg.id);
          setMessages((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
        }}
        onPin={async (msg) => {
          const updated = await client.togglePin(msg.id);
          setMessages((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
        }}
        onMarkUnread={async (msg) => {
          await client.markAsUnread(msg.id);
          Alert.alert("Marked unread", "Conversation marked unread from this message.");
        }}
        onViewInfo={async (msg) => {
          setInfoModal(await client.getMessageInfo(msg.id));
        }}
        onDeleteForMe={async (msg) => {
          await client.deleteForMe(msg.id);
          setMessages((prev) => prev.filter((m) => m.id !== msg.id));
        }}
        onDeleteForEveryone={async (msg) => {
          const updated = await client.deleteForEveryone(msg.id);
          setMessages((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
        }}
      />

      <InfoModal info={infoModal} onClose={() => setInfoModal(null)} />

      <SearchAndStarredModal
        visible={Boolean(searchOrStarred)}
        mode={searchOrStarred?.mode || "search"}
        initialMessages={searchOrStarred?.items || []}
        onClose={() => setSearchOrStarred(null)}
        onSearch={(q) => client.searchMessages(q, activeConvId || undefined)}
        onSelectMessage={(m) => setActiveConvId(m.conversation_id)}
      />

      <SettingsAndNewChatModal
        visible={Boolean(configModal)}
        mode={configModal || "settings"}
        user={user}
        users={users}
        conversations={conversations}
        activeConversation={activeConv}
        onClose={() => {
          setConfigModal(null);
          setForwardMsg(null);
        }}
        onToggleReadReceipts={async (enabled) => {
          setUser(await client.updateSettings({ read_receipts_enabled: enabled }));
        }}
        onUpdateDisappearing={async (seconds) => {
          if (!activeConv) return;
          const updated = await client.updateDisappearing(activeConv.id, seconds);
          setConversations((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
        }}
        onCreateConversation={async (participantIds, title) => {
          const conv = await client.createConversation({
            participant_ids: participantIds,
            title,
            is_group: participantIds.length > 1 || Boolean(title),
          });
          setConversations((prev) =>
            prev.some((c) => c.id === conv.id) ? prev : [conv, ...prev]
          );
          setActiveConvId(conv.id);
        }}
        onForwardToConversations={async (convIds) => {
          if (!forwardMsg) return;
          await client.forwardMessage(forwardMsg.id, convIds);
          Alert.alert("Forwarded", `Forwarded to ${convIds.length} chat(s)`);
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#0f172a" },
  authBox: { flex: 1, justifyContent: "center", padding: 24, gap: 12 },
  brand: { color: "#10b981", fontSize: 28, fontWeight: "800" },
  subtitle: { color: "#94a3b8", fontSize: 14, marginBottom: 8 },
  tabRow: { flexDirection: "row", backgroundColor: "#1e293b", borderRadius: 10, padding: 4 },
  tab: { flex: 1, paddingVertical: 8, alignItems: "center", borderRadius: 8 },
  tabActive: { backgroundColor: "#10b981" },
  tabText: { color: "#94a3b8", fontWeight: "600" },
  tabTextActive: { color: "#032016" },
  input: {
    backgroundColor: "#111827",
    color: "#f8fafc",
    borderWidth: 1,
    borderColor: "#273449",
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  primaryBtn: {
    backgroundColor: "#10b981",
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: "center",
  },
  primaryBtnText: { color: "#032016", fontWeight: "700", fontSize: 15 },
  passwordWrap: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#111827",
    borderWidth: 1,
    borderColor: "#273449",
    borderRadius: 10,
  },
  strengthBox: {
    backgroundColor: "#1e293b",
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: "#334155",
  },
  demoBtn: {
    flex: 1,
    backgroundColor: "#1e293b",
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#334155",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: "#111827",
    borderBottomWidth: 1,
    borderBottomColor: "#273449",
  },
  headerTitle: { color: "#f8fafc", fontSize: 17, fontWeight: "700" },
  headerSub: { color: "#94a3b8", fontSize: 12 },
  convRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#1e293b",
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "#059669",
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { color: "#fff", fontWeight: "700", fontSize: 18 },
  convTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  convTitle: { color: "#f8fafc", fontWeight: "600", fontSize: 15 },
  convTime: { color: "#64748b", fontSize: 11 },
  convSub: { color: "#94a3b8", fontSize: 13, flex: 1, marginTop: 2 },
  badge: {
    backgroundColor: "#10b981",
    borderRadius: 999,
    minWidth: 20,
    paddingHorizontal: 6,
    paddingVertical: 2,
    alignItems: "center",
  },
  badgeText: { color: "#032016", fontSize: 11, fontWeight: "700" },
  pinnedBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: "rgba(245,158,11,0.12)",
    borderBottomWidth: 1,
    borderBottomColor: "rgba(245,158,11,0.3)",
  },
  pinnedText: { color: "#fde68a", fontSize: 13, flex: 1 },
  unreadDivider: {
    alignSelf: "center",
    backgroundColor: "rgba(16,185,129,0.16)",
    borderColor: "rgba(16,185,129,0.4)",
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 3,
    marginVertical: 6,
  },
  unreadDividerText: { color: "#10b981", fontSize: 11, fontWeight: "700" },
  contextBar: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: "#1e293b",
    borderTopWidth: 1,
    borderTopColor: "#334155",
  },
  composer: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 10,
    backgroundColor: "#111827",
    borderTopWidth: 1,
    borderTopColor: "#273449",
  },
  composerInput: {
    flex: 1,
    backgroundColor: "#0f172a",
    color: "#f8fafc",
    borderWidth: 1,
    borderColor: "#273449",
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  sendBtn: {
    backgroundColor: "#10b981",
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
});
