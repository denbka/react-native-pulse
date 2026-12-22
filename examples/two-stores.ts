// Import this module before registering the root component. Start Pulse only once.
import type { Agent } from "@madreir/react-native-pulse";
import { Platform } from "react-native";
import * as Keychain from "react-native-keychain";
import * as SecureStore from "expo-secure-store";

export const pulse: Agent | undefined = __DEV__
  ? require("@madreir/react-native-pulse").start({
      mode: "light",
      build: "dev",
      device: Platform.OS,
    })
  : undefined;

const area = Platform.OS === "ios" ? "keychain" : "keystore";
export const auth =
  pulse?.observeStorage(Keychain, {
    name: "Auth · Keychain",
    area,
  }) ?? Keychain;

export const settings =
  pulse?.observeStorage(SecureStore, {
    name: "App · SecureStore",
    area,
  }) ?? SecureStore;

// Optional. Call from a debug button, never while rendering.
export async function inspectServices() {
  if (Platform.OS === "ios") {
    return pulse?.keychain(Keychain, { name: "Auth · Keychain" });
  }
}
