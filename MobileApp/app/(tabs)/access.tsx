import React, { useCallback, useEffect, useState } from "react";
import {
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import {
  listPermissions,
  removePermission,
  UnauthorizedError,
  upsertPermission,
  type LedgerPermission,
} from "../../src/api/ledger";
import { useAuth } from "../../src/auth/session";

export default function AccessScreen() {
  const { session, signOut } = useAuth();
  const [members, setMembers] = useState<LedgerPermission[]>([]);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"editor" | "viewer">("viewer");
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshMembers = useCallback(async () => {
    setError(null);
    try {
      const res = await listPermissions();
      setMembers(res.permissions);
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        await signOut();
        return;
      }
      setError(err instanceof Error ? err.message : "Failed to load members");
    }
  }, [signOut]);

  useEffect(() => {
    if (!session?.canManageMembers) return;
    let active = true;

    listPermissions()
      .then((res) => {
        if (active) {
          setError(null);
          setMembers(res.permissions);
        }
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof UnauthorizedError) {
          void signOut();
          return;
        }
        setError(err instanceof Error ? err.message : "Failed to load members");
      });

    return () => {
      active = false;
    };
  }, [session?.canManageMembers, signOut]);

  if (!session?.canManageMembers) {
    return (
      <View style={styles.center}>
        <Text style={styles.muted}>
          Only the ledger owner can manage member access.
        </Text>
      </View>
    );
  }

  const handleSave = async () => {
    const normalized = email.trim().toLowerCase();
    if (!normalized.includes("@")) {
      setError("Enter a valid email address.");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const res = await upsertPermission({ memberEmail: normalized, role });
      setMembers(res.permissions);
      setEmail("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save member");
    } finally {
      setSaving(false);
    }
  };

  const handleRemove = async (memberEmail: string) => {
    setError(null);
    try {
      const res = await removePermission(memberEmail);
      setMembers(res.permissions);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to remove member");
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.form}>
        <TextInput
          style={styles.input}
          placeholder="member@example.com"
          placeholderTextColor="#64748b"
          autoCapitalize="none"
          keyboardType="email-address"
          value={email}
          onChangeText={setEmail}
        />
        <View style={styles.row}>
          {(["viewer", "editor"] as const).map((r) => (
            <Pressable
              key={r}
              style={[styles.chip, role === r && styles.chipActive]}
              onPress={() => setRole(r)}
            >
              <Text style={styles.chipText}>{r}</Text>
            </Pressable>
          ))}
          <Pressable
            style={[styles.addBtn, saving && { opacity: 0.6 }]}
            disabled={saving}
            onPress={() => void handleSave()}
          >
            <Text style={styles.addBtnText}>{saving ? "..." : "Grant"}</Text>
          </Pressable>
        </View>
      </View>

      {error ? <Text style={styles.error}>{error}</Text> : null}

      <FlatList
        data={members}
        keyExtractor={(m) => m.memberEmail}
        contentContainerStyle={styles.list}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void refreshMembers().finally(() => setRefreshing(false));
            }}
          />
        }
        renderItem={({ item }) => (
          <View style={styles.item}>
            <View style={{ flex: 1 }}>
              <Text style={styles.itemTitle}>{item.memberEmail}</Text>
              <Text style={styles.itemSub}>Role: {item.role}</Text>
            </View>
            <Pressable onPress={() => void handleRemove(item.memberEmail)}>
              <Text style={styles.removeText}>Revoke</Text>
            </Pressable>
          </View>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#0f172a" },
  center: {
    flex: 1,
    backgroundColor: "#0f172a",
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  muted: { color: "#94a3b8", textAlign: "center" },
  form: {
    padding: 12,
    gap: 8,
    borderBottomWidth: 1,
    borderBottomColor: "#1e293b",
  },
  row: { flexDirection: "row", gap: 8, alignItems: "center" },
  input: {
    backgroundColor: "#1e293b",
    color: "#f8fafc",
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: "#334155",
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: "#1e293b",
    borderWidth: 1,
    borderColor: "#334155",
  },
  chipActive: { backgroundColor: "#0369a1", borderColor: "#38bdf8" },
  chipText: {
    color: "#f8fafc",
    fontWeight: "600",
    textTransform: "capitalize",
  },
  addBtn: {
    marginLeft: "auto",
    backgroundColor: "#0284c7",
    borderRadius: 8,
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  addBtnText: { color: "#fff", fontWeight: "700" },
  error: { color: "#fca5a5", paddingHorizontal: 12, paddingTop: 8 },
  list: { padding: 12, gap: 8 },
  item: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#1e293b",
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#334155",
  },
  itemTitle: { color: "#f8fafc", fontWeight: "600", fontSize: 15 },
  itemSub: { color: "#94a3b8", fontSize: 12, marginTop: 2 },
  removeText: { color: "#f87171", fontWeight: "600", paddingLeft: 12 },
});
