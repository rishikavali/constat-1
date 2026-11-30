import { useRef, useState } from "react";
import { Image, Keyboard, Platform, Pressable, TextInput, View } from "react-native";
import { randomUUID } from "expo-crypto";
import { getDocumentAsync } from "expo-document-picker";
import { File, Paths } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { launchCameraAsync, launchImageLibraryAsync, requestCameraPermissionsAsync } from "expo-image-picker";
import { isAvailableAsync, shareAsync } from "expo-sharing";
import { Camera, ChevronRight, FileText, FolderOpen, Images } from "lucide-react-native";
import type { Attachment, AttachmentDraft, DieselPhotoSlot, JournalEntry, Site } from "../shared/contracts";
import { errorMessage, useResource, type MobileApi } from "./client";
import { EntryControl } from "./entry-form";
import { Button, Copy, Group, Sheet, Title, ui, useTheme } from "./ui";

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
      if (!bill) throw new Error("Choose a photo.");
      if (file.size > maxFileBytes) throw new Error("Choose a PDF no larger than 1 MB.");
      const base64 = await file.base64();
      // These characters encode the PDF signature (%PDF-) before the next byte.
      if (!/^JVBERi[0-3]/.test(base64)) throw new Error("Choose a valid PDF.");
      return { id: randomUUID(), caption: "Expense bill", mime: "application/pdf", base64 };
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

const receiptSize = { width: 58, height: 50 };

function PhotoPreview({ uri, label, testID, compact }: { uri: string; label: string; testID?: string; compact?: boolean }) {
  const color = useTheme();
  return <Image testID={testID} alt={label} source={{ uri }} resizeMode="cover"
    style={[compact ? receiptSize : { width: "100%", aspectRatio: 1.4 }, { borderRadius: 7, backgroundColor: color.pale }]} />;
}

type Media = { mime: string; base64: string };
const mediaPath = (basePath: string, id: string) => basePath + "&attachment=" + encodeURIComponent(id);
const mediaUri = (media: Media) => `data:${media.mime};base64,${media.base64}`;

export function JournalThumbnail({ api, site, entry, visible }: { api: MobileApi; site: Site; entry: JournalEntry; visible: boolean }) {
  const color = useTheme();
  const photo = entry.photo;
  const photoPath = photo ? mediaPath(api.sitePath(site.id, "records/media", entry.date) +
    "&metric=daily-work-notes&id=" + encodeURIComponent(entry.id), photo.id) : null;
  const result = useResource<Media>(api, photoPath, 0, { enabled: visible });
  if (result.error) return null;
  const style = { width: "100%" as const, aspectRatio: 2.65, backgroundColor: color.pale };
  return result.data ? <Image testID="journal-thumbnail" alt={photo?.caption || "Site journal photo"}
    source={{ uri: mediaUri(result.data) }} resizeMode="cover" resizeMethod="resize" fadeDuration={0} style={style} />
    : <View aria-hidden style={style} />;
}

function StoredPhoto({ api, basePath, item, label, onOpen, compact }: {
  api: MobileApi; basePath: string; item: Attachment; label: string; onOpen?: (photo?: Media) => void; compact?: boolean;
}) {
  const color = useTheme();
  const photo = useResource<Media>(api, mediaPath(basePath, item.id));
  const thumbnail = photo.data
    ? <PhotoPreview uri={mediaUri(photo.data)} label={label} compact={compact} />
    : <View style={[compact ? receiptSize : { aspectRatio: 1.4 },
      { justifyContent: "center", alignItems: "center", backgroundColor: color.pale, borderRadius: 7 }]}>
      <Images size={22} color={color.muted} />
    </View>;
  if (compact && onOpen) return <Pressable testID="expense-receipt" accessibilityRole="button" accessibilityLabel={label}
    onPress={() => onOpen(photo.data)} style={({ pressed }) => [ui.row, { gap: 12, padding: 10,
      backgroundColor: pressed ? color.hover : color.surface }]}>
    {thumbnail}
    <View style={ui.fill}><Copy>{label}</Copy><Copy tone="muted" small>Tap to open</Copy></View>
    <ChevronRight size={17} color={color.muted} />
  </Pressable>;
  return onOpen ? <Pressable accessibilityRole="button" accessibilityLabel={label} style={{ minHeight: 44, gap: 5 }} onPress={() => onOpen(photo.data)}>
    {thumbnail}
    <Copy small>{label}</Copy>
  </Pressable> : thumbnail;
}

export function AttachmentEditor({ api, basePath, bill, slot, label, required, attachments, update, add, disabled, preparing, error }: {
  api: MobileApi; basePath?: string;
  bill: boolean; slot?: DieselPhotoSlot; label?: string; required?: boolean;
  attachments: AttachmentDraft[]; update: (items: AttachmentDraft[]) => void;
  add: (source: AttachmentSource) => void; disabled: boolean; preparing: boolean; error?: string;
}) {
  const color = useTheme();
  const [choosingSource, setChoosingSource] = useState(false);
  const sourceToOpen = useRef<AttachmentSource | undefined>(undefined);
  const multiple = !bill && !slot;
  const canAttach = !multiple || attachments.length < 8;
  const title = label ?? (bill ? "Expense bill" : "Diary photos");
  function openSelectedSource() {
    const source = sourceToOpen.current;
    sourceToOpen.current = undefined;
    if (source) add(source);
  }
  return <EntryControl id={slot ?? "attachments"}>{field => <View style={{ gap: 8 }}>
    <Title small>{title}{required ? " *" : ""}</Title>
    {attachments.map((item, index) => <View key={item.id} style={ui.stack}>
      <View style={[ui.row, { gap: 10 }]}>
        {item.mime === "application/pdf" ? <FileText size={22} color={color.muted} />
          : <View style={{ width: 94 }}>
            {item.base64 ? <PhotoPreview testID={"attachment-thumbnail-" + (index + 1)}
              label={multiple ? "Preview of photo " + (index + 1) : title + " preview"}
              uri={mediaUri({ mime: item.mime, base64: item.base64 })} />
              : basePath && <StoredPhoto api={api} basePath={basePath} item={item} label={item.caption || "Photo " + (index + 1)} />}
          </View>}
        <Copy small>{multiple ? "Photo " + (index + 1) : item.mime === "application/pdf" ? "PDF ready" : "Photo ready"}</Copy>
      </View>
      {multiple && <>
        <TextInput accessibilityLabel={"Caption for photo " + (index + 1)} value={item.caption}
          placeholder="Caption (optional)" maxLength={160} editable={!disabled} placeholderTextColor={color.muted}
          onChangeText={caption => update(attachments.map(photo => photo.id === item.id ? { ...photo, caption } : photo))}
          keyboardAppearance={color.mode === "dark" ? "dark" : "light"}
          style={[ui.input, { color: color.text, borderColor: color.frame, backgroundColor: color.surface }]} />
        <Button ref={!canAttach && index === attachments.length - 1 ? field.attachControl : undefined} label="Remove photo" kind="text" disabled={disabled}
          onPress={() => update(attachments.filter(photo => photo.id !== item.id))} />
      </>}
    </View>)}
    {(canAttach || error) && <View ref={field.attachAnchor} collapsable={false} style={{ gap: 10 }}>
      {canAttach && <Button ref={field.attachControl} invalid={!!error} testID={slot ? "choose-" + slot : "choose-attachment"} label={preparing ? "Preparing…" : slot ?
          attachments.length ? "Replace photo" : "Choose photo" : bill ? attachments.length ? "Replace bill" : "Choose bill" : "Add photo"} disabled={disabled}
          onPress={() => { Keyboard.dismiss(); setChoosingSource(true); }} />}
      {error && <Copy tone="error">{error}</Copy>}
    </View>}
    {bill && <Copy small tone="muted">Photo or PDF · Up to 1 MB</Copy>}
    <Sheet title={slot ? title : bill ? "Attach expense bill" : "Add photo"} visible={choosingSource} close={() => setChoosingSource(false)} onDismiss={openSelectedSource}>
      {sources.map(({ id, label, icon }) => <Button key={id} testID={"attachment-source-" + id}
        label={label} icon={icon} leading trailingIcon={ChevronRight} kind="text" disabled={disabled} onPress={() => {
          sourceToOpen.current = id;
          setChoosingSource(false);
          // iOS presents the system picker only after the source sheet has dismissed.
          if (Platform.OS !== "ios") requestAnimationFrame(openSelectedSource);
        }} />)}
      <Button testID="attachment-source-cancel" label="Cancel" kind="text" subdued onPress={() => setChoosingSource(false)} />
    </Sheet>
  </View>}</EntryControl>;
}

export function SavedAttachments({ api, basePath, attachments, bill }: {
  api: MobileApi; basePath: string; attachments: Attachment[]; bill?: boolean;
}) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [image, setImage] = useState<{ uri: string; title: string }>();
  async function open(item: Attachment, preview?: Media) {
    if (busy) return;
    setBusy(item.id);
    setError("");
    try {
      const result = preview ?? await api.request<Media>(mediaPath(basePath, item.id));
      if (result.mime !== "application/pdf") {
        setImage({ title: item.caption || "Diary photo", uri: mediaUri(result) });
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
  const photos = attachments.filter(item => item.mime === "image/jpeg");
  const pdfs = attachments.filter(item => item.mime === "application/pdf");
  const openPDF = (item: Attachment) => <Button key={item.id} leading icon={FileText}
    label={busy === item.id ? "Opening…" : item.caption || "Expense bill"}
    trailingIcon={ChevronRight} disabled={!!busy} kind={bill ? "text" : "secondary"} onPress={() => void open(item)} />;
  return <View style={{ gap: 8, paddingTop: 6 }}>
    {bill ? <Group>
      {photos.map(item => <StoredPhoto key={item.id} api={api} basePath={basePath} item={item} label={item.caption || "Expense bill"}
        compact onOpen={photo => void open(item, photo)} />)}
      {pdfs.map(openPDF)}
    </Group> : <>
      <Title small>Attachments</Title>
      {!!photos.length && <View style={[ui.wrap, { alignItems: "flex-start" }]}>
        {photos.map((item, index) => <View key={item.id} style={{ flexBasis: "46%", flexGrow: 1, maxWidth: "50%" }}>
          <StoredPhoto api={api} basePath={basePath} item={item} label={item.caption || "View photo " + (index + 1)}
            onOpen={photo => void open(item, photo)} />
        </View>)}
      </View>}
      {pdfs.map(openPDF)}
    </>}
    {error && <Copy tone="error">{error}</Copy>}
    {image && <Sheet title={image.title} close={() => setImage(undefined)}>
      <Image alt={image.title} source={{ uri: image.uri }} resizeMode="contain"
        style={{ width: "100%", height: 360 }} />
    </Sheet>}
  </View>;
}
