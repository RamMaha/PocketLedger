import React, { useCallback, useEffect, useState } from "react";
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
  Pressable,
} from "react-native";
import {
  getOpeningLedger,
  listExpenses,
  listIncome,
  UnauthorizedError,
  type OpeningLedger,
} from "../../src/api/ledger";
import { useAuth } from "../../src/auth/session";

export default function OverviewScreen() {
  const { session, signOut } = useAuth();
  const [opening, setOpening] = useState<OpeningLedger | null>(null);
  const [expenseTotal, setExpenseTotal] = useState(0);
  const [incomeTotal, setIncomeTotal] = useState(0);
  const [currency, setCurrency] = useState("AED");
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [openingRes, expRes, incRes] = await Promise.all([
        getOpeningLedger(),
        listExpenses(),
        listIncome(),
      ]);

      setOpening(openingRes.opening);
      const expSum = expRes.items.reduce((acc, i) => acc + i.amount, 0);
      const incSum = incRes.items.reduce((acc, i) => acc + i.amount, 0);
      setExpenseTotal(expSum);
      setIncomeTotal(incSum);
      setCurrency(
        openingRes.opening?.currency ??
          expRes.items[0]?.currency ??
          incRes.items[0]?.currency ??
          "AED",
      );
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        await signOut();
        return;
      }
      setError(err instanceof Error ? err.message : "Failed to load overview");
    }
  }, [signOut]);

  useEffect(() => {
    let active = true;

    Promise.all([getOpeningLedger(), listExpenses(), listIncome()])
      .then(([openingRes, expRes, incRes]) => {
        if (!active) return;
        setError(null);
        setOpening(openingRes.opening);
        const expSum = expRes.items.reduce((acc, i) => acc + i.amount, 0);
        const incSum = incRes.items.reduce((acc, i) => acc + i.amount, 0);
        setExpenseTotal(expSum);
        setIncomeTotal(incSum);
        setCurrency(
          openingRes.opening?.currency ??
            expRes.items[0]?.currency ??
            incRes.items[0]?.currency ??
            "AED",
        );
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof UnauthorizedError) {
          void signOut();
          return;
        }
        setError(
          err instanceof Error ? err.message : "Failed to load overview",
        );
      });

    return () => {
      active = false;
    };
  }, [signOut]);

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const openingCash = opening?.cashOpening ?? 0;
  const openingBank = opening?.bankOpening ?? 0;
  const netBalance = openingCash + openingBank + incomeTotal - expenseTotal;

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => void onRefresh()}
        />
      }
    >
      <View style={styles.card}>
        <Text style={styles.label}>SIGNED IN AS</Text>
        <Text style={styles.value}>{session?.user.email ?? "—"}</Text>
        <Text style={styles.meta}>
          Role: {session?.role ?? "viewer"} ·{" "}
          {session?.canEdit ? "Can Edit" : "Read-Only"}
        </Text>
      </View>

      {error ? <Text style={styles.error}>{error}</Text> : null}

      <View style={styles.grid}>
        <View style={styles.metric}>
          <Text style={styles.label}>NET BALANCE</Text>
          <Text style={styles.bigNumber}>
            {currency} {netBalance.toFixed(2)}
          </Text>
        </View>
        <View style={styles.metric}>
          <Text style={styles.label}>INCOME</Text>
          <Text style={[styles.number, { color: "#4ade80" }]}>
            {currency} {incomeTotal.toFixed(2)}
          </Text>
        </View>
        <View style={styles.metric}>
          <Text style={styles.label}>EXPENSES</Text>
          <Text style={[styles.number, { color: "#f87171" }]}>
            {currency} {expenseTotal.toFixed(2)}
          </Text>
        </View>
        <View style={styles.metric}>
          <Text style={styles.label}>OPENING (CASH / BANK)</Text>
          <Text style={styles.meta}>
            {openingCash.toFixed(2)} / {openingBank.toFixed(2)}
          </Text>
        </View>
      </View>

      <Pressable style={styles.signOutBtn} onPress={() => void signOut()}>
        <Text style={styles.signOutText}>Sign Out</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#0f172a" },
  content: { padding: 16, gap: 14 },
  card: {
    backgroundColor: "#1e293b",
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
    borderColor: "#334155",
    gap: 4,
  },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  metric: {
    width: "48%",
    backgroundColor: "#1e293b",
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: "#334155",
    gap: 6,
  },
  label: {
    fontSize: 11,
    fontWeight: "700",
    color: "#94a3b8",
    letterSpacing: 0.8,
  },
  value: { fontSize: 16, fontWeight: "600", color: "#f8fafc" },
  meta: { fontSize: 13, color: "#cbd5e1" },
  bigNumber: { fontSize: 20, fontWeight: "700", color: "#38bdf8" },
  number: { fontSize: 17, fontWeight: "700" },
  error: {
    color: "#fca5a5",
    backgroundColor: "rgba(127,29,29,0.35)",
    padding: 12,
    borderRadius: 8,
  },
  signOutBtn: {
    marginTop: 8,
    padding: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#475569",
    alignItems: "center",
  },
  signOutText: { color: "#f8fafc", fontWeight: "600" },
});
