import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useState } from "react";
import { StyleSheet, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { getNotifications } from "../services/api"; 
import { useTechAuth } from "../context/TechAuthContext";
import { TechColors } from "./theme";
import { TechTopbar } from "./ui";

export function AppHeader() {
  const { technician, isLoggedIn } = useTechAuth();
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const [hasUnread, setHasUnread] = useState(false);

  useFocusEffect(
    useCallback(() => {
      if (!isLoggedIn) {
        setHasUnread(false);
        return;
      }

      let active = true;

      getNotifications()
        .then((res) => {
          if (active) setHasUnread(res.unread_count > 0);
        })
        .catch(() => {});

      return () => {
        active = false;
      };
    }, [isLoggedIn]),
  );

  return (
    <View
      style={{ paddingTop: insets.top, backgroundColor: TechColors.brandDark }}
    >
      <TechTopbar
        subtitle={isLoggedIn ? "Greeting-Online" : "Nepal Home Service"}
        title={
          isLoggedIn
            ? (technician?.name?.split(" ")[0] ?? "")
            : "Technician App"
        }
        right={
          <View style={styles.rightRow}>
            {isLoggedIn && (
              <TouchableOpacity
                style={{ position: "relative" }}
                onPress={() => router.push("/(tabs)/notifications")}
              >
                <Ionicons
                  name="notifications-outline"
                  size={22}
                  color={TechColors.white}
                />
                {hasUnread && <View style={styles.notifDot} />}
              </TouchableOpacity>
            )}
          </View>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  rightRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  notifDot: {
    position: "absolute",
    top: -1,
    right: -1,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: TechColors.red,
  },
});