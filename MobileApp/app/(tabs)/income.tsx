import React, { useCallback, useEffect, useState } from "react";
import {
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import {
  createIncome,
  deleteIncome,
  listIncome,
  UnauthorizedError,
  type IncomeItem,
} from "../../src/api/ledger";
import { useAuth } from "../../src/auth/session";

export default function IncomeScreen() {
  const { session, signOut } = useAuth();
  const canEdit = Boolean(session?.canEdit);

  const [items, setItems] = useState<IncomeItem[]>([]);
  const [amount, setAmount] = useState("");
  const [source, setSource] = useState("Salary");
  const [accountType, setAccountType] = useState<"Cash" | "Bank">("Bank");
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await listIncome();
      setItems(res.items);
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        await signOut();
        return;
      }
      setError(err instanceof Error ? err.message : "Failed to load income");
    }
  }, [signOut]);

  useEffect(() => {
    let active = true;

    listIncome()
      .then((res) => {
        if (active) {
          setError(null);
          setItems(res.items);
        }
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof UnauthorizedError) {
          void signOut();
          return;
        }
        setError(err instanceof Error ? err.message : "Failed to load income");
      });

    return () => {
      active = false;
    };
  }, [signOut]);

  const handleAdd = async () => {
    const parsed = Number(amount);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setError("Enter a valid positive amount.");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const today = new Date().toISOString().slice(0, 10);
      const { item } = await createIncome({
        date: today,
        amount: parsed,
        currency: "AED",
        accountType,
        source: source.trim() || undefined,
      });
      setItems((prev) => [item, ...prev]);
      setAmount("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add income");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = (item: IncomeItem) => {
    Alert.alert("Delete Income", `Remove ${item.currency} ${item.amount}?`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => {
          void (async () => {
            try {
              await deleteIncome(item.id);
              setItems((prev) => prev.filter((x) => x.id !== item.id));
            } catch (err) {
              setError(
                err instanceof Error ? err.message : "Failed to delete income",
              );
            }
          })();
        },
      },
    ]);
  };

  return (
    <View style={styles.container}>
      {canEdit ? (
        <View style={styles.form}>
          <View style={styles.row}>
            <TextInput
              style={[styles.input, { flex: 1 }]}
              placeholder="Amount (AED)"
              placeholderTextColor="#64748b"
              keyboardType="decimal-pad"
              value={amount}
              onChangeText={setAmount}
            />
            <TextInput
              style={[styles.input, { flex: 1 }]}
              placeholder="Source"
              placeholderTextColor="#64748b"
              value={source}
              onChangeText={setSource}
            />
          </View>
          <View style={styles.row}>
            {(["Bank", "Cash"] as const).map((type) => (
              <Pressable
                key={type}
                style={[styles.chip, accountType === type && styles.chipActive]}
                onPress={() => setAccountType(type)}
              >
                <Text style={styles.chipText}>{type}</Text>
              </Pressable>
            ))}
            <Pressable
              style={[styles.addBtn, saving && { opacity: 0.6 }]}
              disabled={saving}
              onPress={() => void handleAdd()}
            >
              <Text style={styles.addBtnText}>{saving ? "..." : "Add"}</Text>
            </Pressable>
          </View>
        </View>
      ) : (
        <Text style={styles.readonlyBanner}>
          View-only role: income creation and deletion are disabled.
        </Text>
      )}

      {error ? <Text style={styles.error}>{error}</Text> : null}

      <FlatList
        data={items}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void load().finally(() => setRefreshing(false));
            }}
          />
        }
        renderItem={({ item }) => (
          <View style={styles.item}>
            <View style={{ flex: 1 }}>
              <Text style={styles.itemTitle}>
                {item.source ?? "Income"} · {item.currency}{" "}
                {item.amount.toFixed(2)}
              </Text>
              <Text style={styles.itemSub}>
                {item.date} · {item.accountType}
              </Text>
            </View>
            {canEdit ? (
              <Pressable onPress={() => handleDelete(item)}>
                <Text style={styles.deleteText}>Delete</Text>
              </Pressable>
            ) : null}
          </View>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#0f172a" },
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
  chipActive: { backgroundColor: "#0f766e", borderColor: "#2dd4bf" },
  chipText: { color: "#f8fafc", fontWeight: "600" },
  addBtn: {
    marginLeft: "auto",
    backgroundColor: "#0284c7",
    borderRadius: 8,
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  addBtnText: { color: "#fff", fontWeight: "700" },
  readonlyBanner: {
    color: "#cbd5e1",
    backgroundColor: "#1e293b",
    padding: 10,
    fontSize: 12,
    textAlign: "center",
  },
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
  deleteText: { color: "#f87171", fontWeight: "600", paddingLeft: 12 },
});
