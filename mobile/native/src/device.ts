import * as Files from "expo-file-system";
import * as Sharing from "expo-sharing";
import * as Notices from "expo-notifications";
import * as Secure from "expo-secure-store";
import * as Local from "expo-local-authentication";
import { NativeModules, Platform } from "react-native";

export async function verifyOwner() {
  const separate =
    Platform.OS === "android" &&
    (Platform.Version === 28 || Platform.Version === 29);
  const result = await Local.authenticateAsync({
    promptMessage: "Unlock Mintshade",
    cancelLabel: separate ? "Use device lock" : "Cancel",
    disableDeviceFallback: separate,
    fallbackLabel: "Use device passcode",
    biometricsSecurityLevel: "strong",
  });
  if (result.success || !separate) return result.success;
  if (["app_cancel", "system_cancel"].includes(result.error)) return false;
  return (await NativeModules.MintshadeCredential.confirm()) === true;
}
export const pref = (key: string, on: boolean) =>
  Secure.setItemAsync("mintshade." + key, on ? "1" : "0");
export const enabled = async (key: string) =>
  (await Secure.getItemAsync("mintshade." + key)) === "1";
Notices.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldShowAlert: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});
export async function allowAlerts() {
  if (Platform.OS === "android")
    await Notices.setNotificationChannelAsync("activity", {
      name: "Private activity",
      importance: Notices.AndroidImportance.DEFAULT,
      lockscreenVisibility: Notices.AndroidNotificationVisibility.PRIVATE,
    });
  return (await Notices.requestPermissionsAsync()).granted;
}
export async function alertUpdate() {
  await Notices.scheduleNotificationAsync({
    content: {
      title: "Mintshade",
      body: "A payment status changed. Open Mintshade to review.",
    },
    trigger: Platform.OS === "android" ? { channelId: "activity" } : null,
  });
}
const files: Record<string, string> = {
  "application/json": "json",
  "text/csv": "csv",
  "text/plain": "txt",
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};
export async function shareExport(data: unknown) {
  if (
    typeof data !== "string" ||
    !data.startsWith("data:") ||
    data.length > 18 * 1024 * 1024 ||
    !Files.cacheDirectory
  )
    throw Error();
  const i = data.indexOf(","),
    header = data.slice(5, i);
  const mime = header.split(";")[0],
    ext = files[mime];
  if (
    !Object.prototype.hasOwnProperty.call(files, mime) ||
    i < 1 ||
    i > 120 ||
    !(await Sharing.isAvailableAsync())
  )
    throw Error();
  const binary = header.endsWith(";base64");
  const body = binary
    ? data.slice(i + 1)
    : decodeURIComponent(data.slice(i + 1));
  if (body.length > (binary ? 16 : 12) * 1024 * 1024) throw Error();
  const path = Files.cacheDirectory + "mintshade-" + Date.now() + "." + ext;
  try {
    await Files.writeAsStringAsync(path, body, {
      encoding: binary ? Files.EncodingType.Base64 : Files.EncodingType.UTF8,
    });
    await Sharing.shareAsync(path, {
      dialogTitle: "Save privately",
      mimeType: mime,
    });
  } finally {
    await Files.deleteAsync(path, { idempotent: true });
  }
}
