import React, { useState } from "react";
import { Image, Linking, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Audio } from "expo-av";
import { Ionicons } from "@expo/vector-icons";
import {
  formatDuration,
  formatFileSize,
  formatTime,
  type Message,
  type PulseChatClient,
} from "@pulsechat/shared";

interface MessageItemProps {
  message: Message;
  isMe: boolean;
  isGroup: boolean;
  client: PulseChatClient;
  onLongPress: (msg: Message) => void;
  onPressReaction: (msg: Message, emoji: string) => void;
  onJumpToReply?: (replyId: string) => void;
}

export const MessageItem: React.FC<MessageItemProps> = ({
  message,
  isMe,
  isGroup,
  client,
  onLongPress,
  onPressReaction,
  onJumpToReply,
}) => {
  const [playing, setPlaying] = useState(false);
  const assetUrl = client.resolveAssetUrl(message.attachment_url);

  const toggleVoicePlay = async () => {
    if (!assetUrl) return;
    try {
      setPlaying(true);
      const { sound } = await Audio.Sound.createAsync(
        { uri: assetUrl },
        { shouldPlay: true }
      );
      sound.setOnPlaybackStatusUpdate((st) => {
        if (st.isLoaded && st.didJustFinish) {
          setPlaying(false);
          sound.unloadAsync().catch(() => {});
        }
      });
    } catch {
      setPlaying(false);
    }
  };

  const renderTicks = () => {
    if (!isMe || message.deleted_for_everyone) return null;
    if (message.delivery_status === "read") {
      return <Ionicons name="checkmark-done" size={14} color="#38bdf8" />;
    }
    if (message.delivery_status === "delivered") {
      return <Ionicons name="checkmark-done" size={14} color="#cbd5e1" />;
    }
    return <Ionicons name="checkmark" size={14} color="#cbd5e1" />;
  };

  return (
    <View style={[styles.row, isMe ? styles.rowMe : styles.rowOther]}>
      <TouchableOpacity
        activeOpacity={0.85}
        onLongPress={() => onLongPress(message)}
        style={[styles.bubble, isMe ? styles.bubbleMe : styles.bubbleOther]}
      >
        {isGroup && !isMe && (
          <Text style={[styles.sender, { color: message.sender_avatar_color }]}>
            {message.sender_name}
          </Text>
        )}

        {message.forwarded_from_id && !message.deleted_for_everyone && (
          <Text style={styles.forwarded}>Forwarded from {message.forwarded_from_name}</Text>
        )}

        {message.reply_to && !message.deleted_for_everyone && (
          <TouchableOpacity
            style={styles.replyBox}
            onPress={() => onJumpToReply?.(message.reply_to!.id)}
          >
            <Text style={styles.replyAuthor}>{message.reply_to.sender_name}</Text>
            <Text style={styles.replyText} numberOfLines={2}>
              {message.reply_to.deleted_for_everyone
                ? "Deleted message"
                : message.reply_to.content || `[${message.reply_to.type}]`}
            </Text>
          </TouchableOpacity>
        )}

        {message.deleted_for_everyone ? (
          <Text style={styles.deleted}>This message was deleted for everyone</Text>
        ) : (
          <>
            {message.type === "image" && assetUrl && (
              <Image source={{ uri: assetUrl }} style={styles.image} resizeMode="cover" />
            )}

            {(message.type === "document" || message.type === "video") && assetUrl && (
              <TouchableOpacity
                style={styles.docCard}
                onPress={() => Linking.openURL(assetUrl)}
              >
                <Ionicons
                  name={message.type === "video" ? "videocam" : "document-text"}
                  size={22}
                  color="#10b981"
                />
                <View style={{ flex: 1 }}>
                  <Text style={styles.docTitle} numberOfLines={1}>
                    {message.attachment_name || "Attachment"}
                  </Text>
                  <Text style={styles.docSub}>{formatFileSize(message.attachment_size)}</Text>
                </View>
              </TouchableOpacity>
            )}

            {message.type === "voice" && assetUrl && (
              <TouchableOpacity style={styles.voiceRow} onPress={toggleVoicePlay}>
                <Ionicons name={playing ? "volume-high" : "play"} size={20} color="#10b981" />
                <Text style={styles.voiceText}>
                  Voice message ({formatDuration(message.voice_duration_ms)})
                </Text>
              </TouchableOpacity>
            )}

            {message.content ? <Text style={styles.content}>{message.content}</Text> : null}
          </>
        )}

        <View style={styles.footer}>
          {message.expires_at && <Ionicons name="timer-outline" size={11} color="#fbbf24" />}
          {message.is_pinned && <Ionicons name="pin" size={11} color="#fbbf24" />}
          {message.is_starred && <Ionicons name="star" size={11} color="#fbbf24" />}
          {message.edited_at && !message.deleted_for_everyone && (
            <Text style={styles.metaText}>edited</Text>
          )}
          <Text style={styles.metaText}>{formatTime(message.created_at)}</Text>
          {renderTicks()}
        </View>
      </TouchableOpacity>

      {message.reactions.length > 0 && !message.deleted_for_everyone && (
        <View style={styles.reactionsRow}>
          {message.reactions.map((rx) => (
            <TouchableOpacity
              key={rx.emoji}
              style={[styles.reactionPill, rx.reacted_by_me && styles.reactionMine]}
              onPress={() => onPressReaction(message, rx.emoji)}
            >
              <Text style={styles.reactionText}>
                {rx.emoji} {rx.count}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  row: { marginVertical: 4, maxWidth: "84%" },
  rowMe: { alignSelf: "flex-end", alignItems: "flex-end" },
  rowOther: { alignSelf: "flex-start", alignItems: "flex-start" },
  bubble: {
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 8,
    minWidth: 120,
    borderWidth: 1,
  },
  bubbleMe: { backgroundColor: "#065f46", borderColor: "rgba(16,185,129,0.4)" },
  bubbleOther: { backgroundColor: "#1e293b", borderColor: "#273449" },
  sender: { fontSize: 12, fontWeight: "700", marginBottom: 2 },
  forwarded: { fontSize: 11, fontStyle: "italic", color: "#94a3b8", marginBottom: 4 },
  replyBox: {
    backgroundColor: "rgba(0,0,0,0.24)",
    borderLeftWidth: 3,
    borderLeftColor: "#10b981",
    borderRadius: 6,
    padding: 6,
    marginBottom: 6,
  },
  replyAuthor: { color: "#10b981", fontSize: 11, fontWeight: "700" },
  replyText: { color: "#cbd5e1", fontSize: 12 },
  content: { color: "#f8fafc", fontSize: 15, lineHeight: 20 },
  deleted: { color: "#94a3b8", fontStyle: "italic", fontSize: 13 },
  image: { width: 220, height: 180, borderRadius: 10, marginBottom: 6 },
  docCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "rgba(0,0,0,0.25)",
    padding: 8,
    borderRadius: 8,
    marginBottom: 6,
  },
  docTitle: { color: "#f8fafc", fontWeight: "600", fontSize: 13 },
  docSub: { color: "#94a3b8", fontSize: 11 },
  voiceRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 4,
  },
  voiceText: { color: "#e2e8f0", fontSize: 13, fontWeight: "600" },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 5,
    marginTop: 4,
  },
  metaText: { color: "#cbd5e1", fontSize: 10 },
  reactionsRow: { flexDirection: "row", flexWrap: "wrap", gap: 4, marginTop: 4 },
  reactionPill: {
    backgroundColor: "#1e293b",
    borderWidth: 1,
    borderColor: "#334155",
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  reactionMine: { borderColor: "#10b981", backgroundColor: "rgba(16,185,129,0.2)" },
  reactionText: { color: "#f8fafc", fontSize: 12 },
});
