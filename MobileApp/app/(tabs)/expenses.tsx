import React, { useCallback, useEffect, useState } from "react";
import {
  Alert,
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import * as ImagePicker from "expo-image-picker";
import { useAuth } from "../../src/auth/session";
import {
  createExpense,
  deleteExpense,
  DriveReconsentError,
  listExpenses,
  UnauthorizedError,
  updateExpense,
  type ExpenseItem,
  type ReceiptAssetInput,
} from "../../src/api/ledger";

function normalizeMimeType(raw?: string | null): string {
  if (!raw) return "image/jpeg";
  const lower = raw.toLowerCase();
  if (lower === "image/jpg") return "image/jpeg";
  return lower;
}

function assetToReceipt(
  asset: ImagePicker.ImagePickerAsset,
  prefix: string,
): ReceiptAssetInput {
  const mimeType = normalizeMimeType(asset.mimeType);
  const ext = mimeType.split("/")[1] || "jpg";
  return {
    uri: asset.uri,
    name: asset.fileName ?? `${prefix}-${Date.now()}.${ext}`,
    mimeType,
  };
}

export default function ExpensesScreen() {
  const { session, signOut } = useAuth();
  const canEdit = Boolean(session?.canEdit);

  const [items, setItems] = useState<ExpenseItem[]>([]);
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState("Groceries");
  const [merchant, setMerchant] = useState("");
  const [receipt, setReceipt] = useState<ReceiptAssetInput | null>(null);
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Edit modal state
  const [editingItem, setEditingItem] = useState<ExpenseItem | null>(null);
  const [editAmount, setEditAmount] = useState("");
  const [editCategory, setEditCategory] = useState("");
  const [editMerchant, setEditMerchant] = useState("");
  const [editDate, setEditDate] = useState("");
  const [editReceipt, setEditReceipt] = useState<ReceiptAssetInput | null>(
    null,
  );
  const [removeExistingReceipt, setRemoveExistingReceipt] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await listExpenses();
      setItems(res.items);
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        await signOut();
        return;
      }
      setError(err instanceof Error ? err.message : "Failed to load expenses");
    }
  }, [signOut]);

  useEffect(() => {
    let active = true;

    listExpenses()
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
        setError(
          err instanceof Error ? err.message : "Failed to load expenses",
        );
      });

    return () => {
      active = false;
    };
  }, [signOut]);

  const pickFromLibrary = async (): Promise<ReceiptAssetInput | null> => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      return null;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: false,
      quality: 0.85,
    });

    if (result.canceled || !result.assets[0]) return null;
    return assetToReceipt(result.assets[0], "receipt");
  };

  const captureFromCamera = async (): Promise<ReceiptAssetInput | null> => {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      return null;
    }

    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ["images"],
      allowsEditing: false,
      quality: 0.85,
    });

    if (result.canceled || !result.assets[0]) return null;
    return assetToReceipt(result.assets[0], "camera-receipt");
  };

  const handlePickReceipt = async () => {
    setError(null);
    const picked = await pickFromLibrary();
    if (!picked) {
      setError(
        "Photo library permission is required or no image was selected.",
      );
      return;
    }
    setReceipt(picked);
  };

  const handleCaptureReceipt = async () => {
    setError(null);
    const captured = await captureFromCamera();
    if (!captured) {
      setError("Camera permission is required or capture was canceled.");
      return;
    }
    setReceipt(captured);
  };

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
      const { item } = await createExpense({
        amount: parsed,
        currency: "AED",
        category: category.trim() || "General",
        merchant: merchant.trim() || undefined,
        date: today,
        receipt,
      });
      setItems((prev) => [item, ...prev]);
      setAmount("");
      setMerchant("");
      setReceipt(null);
    } catch (err) {
      if (err instanceof DriveReconsentError) {
        setError(
          `${err.message} Connect Google Drive in the web app, then retry.`,
        );
      } else {
        setError(err instanceof Error ? err.message : "Failed to add expense");
      }
    } finally {
      setSaving(false);
    }
  };

  const openEditModal = (item: ExpenseItem) => {
    setEditingItem(item);
    setEditAmount(String(item.amount));
    setEditCategory(item.category);
    setEditMerchant(item.merchant ?? "");
    setEditDate(item.date);
    setEditReceipt(null);
    setRemoveExistingReceipt(false);
    setModalError(null);
  };

  const closeEditModal = () => {
    if (updating) return;
    setEditingItem(null);
    setEditReceipt(null);
    setRemoveExistingReceipt(false);
    setModalError(null);
  };

  const handleSaveEdit = async () => {
    if (!editingItem) return;

    const parsed = Number(editAmount);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setModalError("Enter a valid non-negative amount.");
      return;
    }

    const trimmedDate = editDate.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmedDate)) {
      setModalError("Date must be in YYYY-MM-DD format.");
      return;
    }

    setUpdating(true);
    setModalError(null);
    try {
      const { item } = await updateExpense(editingItem.id, {
        amount: parsed,
        currency: editingItem.currency || "AED",
        category: editCategory.trim() || "General",
        merchant: editMerchant.trim(),
        date: trimmedDate,
        removeReceipt: !editReceipt && removeExistingReceipt,
        receipt: editReceipt,
      });

      setItems((prev) => prev.map((x) => (x.id === item.id ? item : x)));
      setEditingItem(null);
      setEditReceipt(null);
      setRemoveExistingReceipt(false);
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        setEditingItem(null);
        await signOut();
        return;
      }
      if (err instanceof DriveReconsentError) {
        setModalError(
          `${err.message} Connect Google Drive in the web app, then retry.`,
        );
      } else {
        setModalError(
          err instanceof Error ? err.message : "Failed to update expense",
        );
      }
    } finally {
      setUpdating(false);
    }
  };

  const handleDelete = (item: ExpenseItem) => {
    Alert.alert("Delete Expense", `Remove ${item.currency} ${item.amount}?`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => {
          void (async () => {
            try {
              await deleteExpense(item.id);
              setItems((prev) => prev.filter((x) => x.id !== item.id));
            } catch (err) {
              setError(
                err instanceof Error ? err.message : "Failed to delete expense",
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
            <Pressable
              style={styles.receiptBtn}
              onPress={() => void handleCaptureReceipt()}
            >
              <Text style={styles.receiptText} numberOfLines={1}>
                Camera
              </Text>
            </Pressable>
            <Pressable
              style={styles.receiptBtn}
              onPress={() => void handlePickReceipt()}
            >
              <Text style={styles.receiptText} numberOfLines={1}>
                {receipt ? `Receipt: ${receipt.name}` : "Gallery"}
              </Text>
            </Pressable>
            {receipt ? (
              <Pressable onPress={() => setReceipt(null)}>
                <Text style={styles.deleteText}>Clear</Text>
              </Pressable>
            ) : null}
          </View>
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
              placeholder="Category"
              placeholderTextColor="#64748b"
              value={category}
              onChangeText={setCategory}
            />
          </View>
          <View style={styles.row}>
            <TextInput
              style={[styles.input, { flex: 1 }]}
              placeholder="Merchant (optional)"
              placeholderTextColor="#64748b"
              value={merchant}
              onChangeText={setMerchant}
            />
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
          View-only role: expense creation and deletion are disabled.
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
                {item.category} · {item.currency} {item.amount.toFixed(2)}
              </Text>
              <Text style={styles.itemSub}>
                {item.date}
                {item.merchant ? ` · ${item.merchant}` : ""}
                {item.receiptName || item.receiptFileId ? " · Receipt" : ""}
              </Text>
            </View>
            {canEdit ? (
              <View style={styles.actions}>
                <Pressable onPress={() => openEditModal(item)}>
                  <Text style={styles.editText}>Edit</Text>
                </Pressable>
                <Pressable onPress={() => handleDelete(item)}>
                  <Text style={styles.deleteText}>Delete</Text>
                </Pressable>
              </View>
            ) : null}
          </View>
        )}
      />

      <Modal
        visible={Boolean(editingItem)}
        transparent
        animationType="slide"
        onRequestClose={closeEditModal}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Edit Expense</Text>

            {modalError ? <Text style={styles.error}>{modalError}</Text> : null}

            <View style={styles.row}>
              <TextInput
                style={[styles.input, { flex: 1 }]}
                placeholder="Amount"
                placeholderTextColor="#64748b"
                keyboardType="decimal-pad"
                value={editAmount}
                onChangeText={setEditAmount}
              />
              <TextInput
                style={[styles.input, { flex: 1 }]}
                placeholder="YYYY-MM-DD"
                placeholderTextColor="#64748b"
                value={editDate}
                onChangeText={setEditDate}
              />
            </View>

            <TextInput
              style={styles.input}
              placeholder="Category"
              placeholderTextColor="#64748b"
              value={editCategory}
              onChangeText={setEditCategory}
            />

            <TextInput
              style={styles.input}
              placeholder="Merchant (optional)"
              placeholderTextColor="#64748b"
              value={editMerchant}
              onChangeText={setEditMerchant}
            />

            <View style={styles.row}>
              <Pressable
                style={styles.receiptBtn}
                onPress={() => {
                  void (async () => {
                    setModalError(null);
                    const captured = await captureFromCamera();
                    if (captured) {
                      setEditReceipt(captured);
                      setRemoveExistingReceipt(false);
                    }
                  })();
                }}
              >
                <Text style={styles.receiptText} numberOfLines={1}>
                  Camera
                </Text>
              </Pressable>
              <Pressable
                style={styles.receiptBtn}
                onPress={() => {
                  void (async () => {
                    setModalError(null);
                    const picked = await pickFromLibrary();
                    if (picked) {
                      setEditReceipt(picked);
                      setRemoveExistingReceipt(false);
                    }
                  })();
                }}
              >
                <Text style={styles.receiptText} numberOfLines={1}>
                  {editReceipt ? editReceipt.name : "Replace Receipt"}
                </Text>
              </Pressable>
            </View>

            {editingItem?.receiptFileId ||
            editingItem?.receiptName ||
            editReceipt ? (
              <View style={styles.row}>
                <Text style={styles.itemSub} numberOfLines={1}>
                  {editReceipt
                    ? `New: ${editReceipt.name}`
                    : removeExistingReceipt
                      ? "Existing receipt will be removed"
                      : `Attached: ${editingItem?.receiptName ?? editingItem?.receiptFileId}`}
                </Text>
                <Pressable
                  style={{ marginLeft: "auto" }}
                  onPress={() => {
                    if (editReceipt) {
                      setEditReceipt(null);
                    } else {
                      setRemoveExistingReceipt((prev) => !prev);
                    }
                  }}
                >
                  <Text style={styles.deleteText}>
                    {editReceipt
                      ? "Undo"
                      : removeExistingReceipt
                        ? "Keep"
                        : "Remove"}
                  </Text>
                </Pressable>
              </View>
            ) : null}

            <View style={[styles.row, { marginTop: 6 }]}>
              <Pressable
                style={[styles.cancelBtn, { flex: 1 }]}
                disabled={updating}
                onPress={closeEditModal}
              >
                <Text style={styles.cancelText}>Cancel</Text>
              </Pressable>
              <Pressable
                style={[
                  styles.addBtn,
                  { flex: 1 },
                  updating && { opacity: 0.6 },
                ]}
                disabled={updating}
                onPress={() => void handleSaveEdit()}
              >
                <Text style={styles.addBtnText}>
                  {updating ? "Saving..." : "Save"}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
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
  receiptBtn: {
    flex: 1,
    backgroundColor: "#1e293b",
    borderRadius: 8,
    padding: 10,
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#334155",
  },
  receiptText: { color: "#f8fafc", fontWeight: "600" },
  input: {
    backgroundColor: "#1e293b",
    color: "#f8fafc",
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: "#334155",
  },
  addBtn: {
    backgroundColor: "#0284c7",
    borderRadius: 8,
    paddingHorizontal: 18,
    paddingVertical: 10,
    justifyContent: "center",
    alignItems: "center",
  },
  addBtnText: { color: "#fff", fontWeight: "700" },
  cancelBtn: {
    backgroundColor: "#1e293b",
    borderRadius: 8,
    paddingHorizontal: 18,
    paddingVertical: 10,
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#475569",
  },
  cancelText: { color: "#f8fafc", fontWeight: "600" },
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
  actions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginLeft: 8,
  },
  editText: { color: "#38bdf8", fontWeight: "600" },
  deleteText: { color: "#f87171", fontWeight: "600" },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(2, 6, 23, 0.78)",
    justifyContent: "center",
    padding: 16,
  },
  modalCard: {
    backgroundColor: "#0f172a",
    borderRadius: 14,
    padding: 16,
    gap: 10,
    borderWidth: 1,
    borderColor: "#334155",
  },
  modalTitle: { color: "#f8fafc", fontSize: 18, fontWeight: "700" },
});
