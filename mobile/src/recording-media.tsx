import { useState } from "react";
import { Image, Keyboard, Platform, TextInput, View } from "react-native";
import { randomUUID } from "expo-crypto";
import { getDocumentAsync } from "expo-document-picker";
import { File, Paths } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { launchCameraAsync, launchImageLibraryAsync, requestCameraPermissionsAsync } from "expo-image-picker";
import { isAvailableAsync, shareAsync } from "expo-sharing";
import { Camera, FolderOpen, Images } from "lucide-react-native";
import type { Attachment, AttachmentDraft } from "../shared/contracts";
import { errorMessage, type MobileApi } from "./client";
import { useEntryField } from "./entry-form";
import { Button, Card, Copy, Sheet, Title, ui, useTheme } from "./ui";

const maxFileBytes = 1024 * 1024;
const removeLocalCopy = (file: File) => {
  try { if (file.uri.startsWith(Paths.cache.uri) && file.exists) file.delete(); } catch { /* Cache eviction can race cleanup. */ }
};

const sources = [
  { id: "camera", label: "Take photo", icon: Camera },
  { id: "photos", label: "Choose from Photos", icon: Images },
  { id: "files", label: "Browse files", icon: FolderOpen },
] as const;
export type AttachmentSource = typeof sources[number]["id"];

export async function pickAttachment(source: AttachmentSource, bill: boolean): Promise<AttachmentDraft | undefined> {
  if (source === "files") {
    const result = await getDocumentAsync({
      type: bill ? ["image/*", "application/pdf"] : "image/*",
      // Android's picker grants read access to the selected URI. Expo Go's picker cache is outside the experience sandbox.
      copyToCacheDirectory: Platform.OS !== "android",
    });
    return result.canceled ? undefined : prepareAttachment(result.assets[0], bill);
  }
  if (source === "camera" && !(await requestCameraPermissionsAsync()).granted) {
    throw new Error("Camera access is off. Enable it in Settings or choose an existing photo.");
  }
  // The system Photos picker grants access to the selected image without broad library permissions.
  const launch = source === "camera" ? launchCameraAsync : launchImageLibraryAsync;
  const result = await launch({ mediaTypes: ["images"] });
  return result.canceled ? undefined : prepareAttachment(result.assets[0], bill);
}

async function prepareAttachment(asset: { uri: string; mimeType?: string; name?: string }, bill: boolean): Promise<AttachmentDraft> {
  const file = new File(asset.uri);
  try {
    if (asset.mimeType === "application/pdf" || /\.pdf$/i.test(asset.name ?? "")) {
      if (!bill) throw new Error("Choose a diary photo.");
      if (file.size > maxFileBytes) throw new Error("Choose a PDF no larger than 1 MB.");
      return { id: randomUUID(), caption: "Expense bill", mime: "application/pdf", base64: await file.base64() };
    }
    const image = await ImageManipulator.manipulate(file.uri).resize({ width: 1200 }).renderAsync();
    const saved = await image.saveAsync({ compress: 0.72, format: SaveFormat.JPEG, base64: true });
    removeLocalCopy(new File(saved.uri));
    if (!saved.base64 || saved.base64.length > 4 * Math.ceil(maxFileBytes / 3))
      throw new Error("Choose a smaller photo.");
    return { id: randomUUID(), caption: bill ? "Expense bill" : "", mime: "image/jpeg", base64: saved.base64 };
  } finally {
    removeLocalCopy(file);
  }
}

export function AttachmentEditor({ bill, attachments, update, add, disabled, preparing, error }: {
  bill: boolean; attachments: AttachmentDraft[]; update: (items: AttachmentDraft[]) => void;
  add: (source: AttachmentSource) => void; disabled: boolean; preparing: boolean; error?: string;
}) {
  const color = useTheme();
  const field = useEntryField("attachments");
  const [choosingSource, setChoosingSource] = useState(false);
  const canAttach = bill || attachments.length < 8;
  return <Card>
    <Title small>{bill ? "Expense bill" : "Diary photos"}</Title>
    {bill && <Copy small tone="muted">Choose a photo or a PDF up to 1 MB.</Copy>}
    {attachments.map((item, index) => <View key={item.id} style={ui.stack}>
      <Copy small>{bill ? item.mime === "application/pdf" ? "PDF bill ready" : "Photo bill ready" : "Photo " + (index + 1)}</Copy>
      {item.mime === "image/jpeg" && item.base64 && <Image testID={"attachment-thumbnail-" + (index + 1)}
        accessibilityLabel={bill ? "Expense photo preview" : "Preview of photo " + (index + 1)}
        source={{ uri: "data:image/jpeg;base64," + item.base64 }} resizeMode="cover"
        style={{ width: 72, height: 72, borderRadius: 7, backgroundColor: color.soft }} />}
      {!bill && <>
        <TextInput accessibilityLabel={"Caption for photo " + (index + 1)} value={item.caption}
          placeholder="Caption (optional)" maxLength={160} editable={!disabled} placeholderTextColor={color.muted}
          onChangeText={caption => update(attachments.map(photo => photo.id === item.id ? { ...photo, caption } : photo))}
          style={[ui.input, { color: color.text, borderColor: color.line, backgroundColor: color.surface }]} />
        <Button ref={!canAttach && index === attachments.length - 1 ? field.controlRef : undefined} label="Remove photo" kind="text" disabled={disabled}
          onPress={() => update(attachments.filter(photo => photo.id !== item.id))} />
      </>}
    </View>)}
    {(canAttach || error) && <View ref={field.anchorRef} collapsable={false} style={{ gap: 10 }}>
      {canAttach && (choosingSource
        ? <View style={ui.stack}>
          {sources.map(({ id, label, icon }, index) => <Button key={id} ref={index === 0 ? field.controlRef : undefined}
            testID={"attachment-source-" + id} label={label} icon={icon}
            leading disabled={disabled} onPress={() => { setChoosingSource(false); add(id); }} />)}
          <Button testID="attachment-source-cancel" label="Cancel" kind="text" subdued disabled={disabled} onPress={() => setChoosingSource(false)} />
        </View>
        : <Button ref={field.controlRef} invalid={!!error} testID="choose-attachment" label={preparing ? "Preparing…" : bill ?
          attachments.length ? "Replace bill" : "Choose bill" : "Add photo"} disabled={disabled}
          onPress={() => { Keyboard.dismiss(); setChoosingSource(true); }} />)}
      {error && <Copy tone="error">{error}</Copy>}
    </View>}
  </Card>;
}

export function SavedAttachments({ api, basePath, attachments }: { api: MobileApi; basePath: string; attachments: Attachment[] }) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [image, setImage] = useState<{ uri: string; title: string }>();
  async function open(item: Attachment) {
    if (busy) return;
    setBusy(item.id);
    setError("");
    try {
      const result = await api.request<{ mime: string; base64: string }>(basePath + "&attachment=" + encodeURIComponent(item.id));
      if (result.mime !== "application/pdf") {
        setImage({ title: item.caption || "Diary photo", uri: `data:${result.mime};base64,${result.base64}` });
        return;
      }
      if (!await isAvailableAsync()) throw new Error("PDF sharing is unavailable on this device.");
      const pdf = new File(Paths.cache, `constat-bill-${randomUUID()}.pdf`);
      try {
        pdf.create();
        await pdf.write(result.base64, { encoding: "base64" });
        await shareAsync(pdf.uri, { mimeType: "application/pdf", UTI: "com.adobe.pdf", dialogTitle: "Open expense bill" });
      } finally { removeLocalCopy(pdf); }
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(""); }
  }
  if (!attachments.length) return null;
  return <Card>
    <Title small>Attachments</Title>
    {attachments.map((item, index) => <Button key={item.id}
      label={busy === item.id ? "Opening…" : item.caption || "View photo " + (index + 1)}
      disabled={!!busy} onPress={() => void open(item)} />)}
    {error && <Copy tone="error">{error}</Copy>}
    {image && <Sheet title={image.title} close={() => setImage(undefined)}>
      <Image accessibilityLabel={image.title} source={{ uri: image.uri }} resizeMode="contain"
        style={{ width: "100%", height: 360 }} />
    </Sheet>}
  </Card>;
}
