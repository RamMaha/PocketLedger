import React, { useEffect } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import * as WebBrowser from "expo-web-browser";
import * as Google from "expo-auth-session/providers/google";
import { useAuth } from "../../src/auth/session";

WebBrowser.maybeCompleteAuthSession();

const WEB_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ?? "";

export default function LoginScreen() {
  const { signInWithCredential, isSigningIn, error, clearError } = useAuth();

  const [request, response, promptAsync] = Google.useIdTokenAuthRequest({
    clientId: WEB_CLIENT_ID,
    webClientId: WEB_CLIENT_ID,
  });

  useEffect(() => {
    if (response?.type !== "success") return;

    const idToken =
      response.params?.id_token ??
      (response.authentication as { idToken?: string } | null)?.idToken;

    if (!idToken) return;
    void signInWithCredential(idToken).catch(() => {
      // Error state is already stored in AuthContext.
    });
  }, [response, signInWithCredential]);

  const handlePress = async () => {
    clearError();
    if (!WEB_CLIENT_ID) {
      return;
    }
    await promptAsync();
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.card}>
        <Text style={styles.eyebrow}>POCKET LEDGER</Text>
        <Text style={styles.title}>Sign in to your ledger</Text>
        <Text style={styles.subtitle}>
          Uses your shared Google Sheet role (owner, editor, or viewer) with a
          mobile Bearer session.
        </Text>

        {!WEB_CLIENT_ID ? (
          <Text style={styles.errorText}>
            Missing EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID in .env.local
          </Text>
        ) : null}

        {error ? <Text style={styles.errorText}>{error}</Text> : null}

        <Pressable
          style={({ pressed }) => [
            styles.button,
            (!request || isSigningIn || !WEB_CLIENT_ID) &&
              styles.buttonDisabled,
            pressed && styles.buttonPressed,
          ]}
          disabled={!request || isSigningIn || !WEB_CLIENT_ID}
          onPress={() => void handlePress()}
        >
          {isSigningIn ? (
            <ActivityIndicator color="#ffffff" />
          ) : (
            <Text style={styles.buttonText}>Continue with Google</Text>
          )}
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#0f172a",
    justifyContent: "center",
    padding: 20,
  },
  card: {
    backgroundColor: "#1e293b",
    borderRadius: 16,
    padding: 24,
    borderWidth: 1,
    borderColor: "#334155",
    gap: 12,
  },
  eyebrow: {
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 1.4,
    color: "#38bdf8",
  },
  title: {
    fontSize: 24,
    fontWeight: "700",
    color: "#f8fafc",
  },
  subtitle: {
    fontSize: 14,
    lineHeight: 20,
    color: "#cbd5e1",
  },
  errorText: {
    fontSize: 13,
    color: "#fca5a5",
    backgroundColor: "rgba(127, 29, 29, 0.35)",
    padding: 10,
    borderRadius: 8,
  },
  button: {
    marginTop: 8,
    backgroundColor: "#0284c7",
    paddingVertical: 14,
    borderRadius: 10,
    alignItems: "center",
  },
  buttonDisabled: {
    opacity: 0.55,
  },
  buttonPressed: {
    opacity: 0.85,
  },
  buttonText: {
    color: "#ffffff",
    fontSize: 16,
    fontWeight: "600",
  },
});
