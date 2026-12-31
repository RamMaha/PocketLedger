import { Tabs } from "expo-router";
import { useAuth } from "../../src/auth/session";

export default function TabsLayout() {
  const { session } = useAuth();
  const canManageMembers = Boolean(session?.canManageMembers);

  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: "#0f172a" },
        headerTintColor: "#f8fafc",
        tabBarStyle: {
          backgroundColor: "#0f172a",
          borderTopColor: "#1e293b",
        },
        tabBarActiveTintColor: "#38bdf8",
        tabBarInactiveTintColor: "#94a3b8",
      }}
    >
      <Tabs.Screen name="index" options={{ title: "Overview" }} />
      <Tabs.Screen name="expenses" options={{ title: "Expenses" }} />
      <Tabs.Screen name="income" options={{ title: "Income" }} />
      <Tabs.Screen
        name="access"
        options={{
          title: "Access",
          href: canManageMembers ? "/(tabs)/access" : null,
        }}
      />
    </Tabs>
  );
}
