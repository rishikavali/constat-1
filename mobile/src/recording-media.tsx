import { useRef, useState, type ComponentRef, type Ref } from "react";
import { Image, Keyboard, Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { randomUUID } from "expo-crypto";
import { getDocumentAsync } from "expo-document-picker";
import { File } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { launchCameraAsync, launchImageLibraryAsync, requestCameraPermissionsAsync } from "expo-image-picker";
import { Camera, ChevronRight, FileText, FolderOpen, Images, Plus, type LucideIcon } from "lucide-react-native";
import type { Attachment, AttachmentDraft, DieselPhotoSlot, JournalEntry, Site } from "../shared/contracts";
import { useResource, type MobileApi } from "./client";
import { pdfPreview, removeLocalCopy, writePreviewFile } from "./attachment-files";
import { AttachmentViewer, mediaPath, type Media } from "./attachment-viewer";
import { EntryControl } from "./entry-form";
import { font } from "./typography";
import { Button, Copy, FieldLabel, Group, Sheet, Title, ui, useTheme } from "./ui";

const maxFileBytes = 1024 * 1024;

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
      const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
      if (base64.length * 3 / 4 - padding > maxFileBytes) throw new Error("Choose a PDF no larger than 1 MB.");
      // These characters encode the PDF signature (%PDF-) before the next byte.
      if (!/^JVBERi[0-3]/.test(base64)) throw new Error("Choose a valid PDF.");
      if (pdfPreview) {
        const copy = await writePreviewFile("pdf", base64);
        try { await pdfPreview.validate(copy.uri); }
        catch { throw new Error("Choose a readable PDF without password protection."); }
        finally { removeLocalCopy(copy); }
      }
      return { id: randomUUID(), caption: "Expense bill", mime: "application/pdf", base64 };
    }
    let image;
    try {
      image = await ImageManipulator.manipulate(file.uri, { maxWidth: 1800, maxHeight: 2400 }).renderAsync();
      for (const compress of [0.8, 0.62, 0.46]) {
        const saved = await image.saveAsync({ compress, format: SaveFormat.JPEG, base64: true });
        const jpeg = new File(saved.uri);
        try {
          if (saved.base64 && jpeg.size <= maxFileBytes) {
            return { id: randomUUID(), caption: bill ? "Expense bill" : "", mime: "image/jpeg", base64: saved.base64 };
          }
        } finally { removeLocalCopy(jpeg); }
      }
    } catch {
      throw new Error("Couldn’t prepare this photo. Choose a readable image or try again.");
    } finally { image?.release(); }
    throw new Error("Choose a smaller photo.");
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
  api: MobileApi; basePath: string; item: Attachment; label: string; onOpen?: () => void; compact?: boolean;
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
    onPress={onOpen} style={({ pressed }) => [ui.row, { gap: 12, padding: 10,
      backgroundColor: pressed ? color.hover : color.surface }]}>
    {thumbnail}
    <View style={ui.fill}><Copy>{label}</Copy><Copy tone="muted" small>Tap to open</Copy></View>
    <ChevronRight size={17} color={color.muted} />
  </Pressable>;
  return onOpen ? <Pressable accessibilityRole="button" accessibilityLabel={label} style={{ minHeight: 44, gap: 5 }} onPress={onOpen}>
    {thumbnail}
    <Copy small>{label}</Copy>
  </Pressable> : thumbnail;
}

function BillRow({ label, detail, icon: Icon, testID, onPress, disabled, invalid, controlRef }: {
  label: string; detail: string; icon: LucideIcon; testID: string; onPress: () => void;
  disabled?: boolean; invalid?: boolean; controlRef?: Ref<ComponentRef<typeof View>>;
}) {
  const color = useTheme();
  return <Pressable ref={controlRef} testID={testID} accessibilityRole="button" accessibilityState={{ disabled }}
    accessibilityLabel={label} accessibilityHint={detail} disabled={disabled} onPress={onPress}
    style={({ pressed }) => [ui.row, { borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, minHeight: 58,
      paddingHorizontal: 12, paddingVertical: 8, gap: 10, borderColor: invalid ? color.error : color.line,
      backgroundColor: pressed ? color.hover : color.surface, opacity: disabled ? 0.6 : 1 }]}>
    <View style={{ width: 32, height: 32, borderRadius: 8, alignItems: "center", justifyContent: "center", backgroundColor: color.pale }}>
      <Icon aria-hidden size={16} color={color.text} />
    </View>
    <View style={ui.fill}>
      <Text style={[ui.label, font.semibold, { color: color.text }]}>{label}</Text>
      <Text style={[font.regular, { fontSize: 12, lineHeight: 16, color: color.muted }]}>{detail}</Text>
    </View>
    <ChevronRight aria-hidden size={16} color={color.text} />
  </Pressable>;
}

export function AttachmentEditor({ api, basePath, bill, slot, label, required, attachments, update, add, disabled, preparing, error, attachmentRow }: {
  api: MobileApi; basePath?: string;
  bill: boolean; slot?: DieselPhotoSlot; label?: string; required?: boolean;
  attachments: AttachmentDraft[]; update: (items: AttachmentDraft[]) => void;
  add: (source: AttachmentSource) => void; disabled: boolean; preparing: boolean; error?: string; attachmentRow?: boolean;
}) {
  const color = useTheme();
  const [choosingSource, setChoosingSource] = useState(false);
  const [preview, setPreview] = useState<AttachmentDraft>();
  const sourceToOpen = useRef<AttachmentSource | undefined>(undefined);
  const multiple = !bill && !slot;
  const canAttach = !multiple || attachments.length < 8;
  const title = label ?? (bill ? "Expense bill" : "Diary photos");
  function openSelectedSource() {
    const source = sourceToOpen.current;
    sourceToOpen.current = undefined;
    if (source) add(source);
  }
  const choose = () => { Keyboard.dismiss(); setChoosingSource(true); };
  const pickLabel = preparing ? "Preparing attachment…" : slot ? attachments.length ? "Replace photo" : "Choose photo"
    : bill ? attachments.length ? "Replace bill" : attachmentRow ? "Attach bill" : "Choose bill" : "Add photo";
  return <EntryControl id={slot ?? "attachments"}>{field => <View style={{ gap: 8 }}>
    <FieldLabel required={required}>{title}</FieldLabel>
    {attachments.map((item, index) => {
      const name = item.caption || (multiple ? "Photo " + (index + 1) : title);
      return <View key={item.id} style={ui.stack}>
      <Pressable style={({ pressed }) => [ui.row, { gap: 10, minHeight: 44, opacity: pressed ? 0.75 : 1 }]}
        testID={"attachment-draft-preview-" + (index + 1)} accessibilityRole="button" accessibilityLabel={"Preview " + name}
        disabled={!item.base64 && !basePath} onPress={() => { Keyboard.dismiss(); setPreview({ ...item, caption: name }); }}>
        {item.mime === "application/pdf" ? <FileText size={22} color={color.muted} />
          : <View style={{ width: 94 }}>
            {item.base64 ? <PhotoPreview testID={"attachment-thumbnail-" + (index + 1)}
              label={multiple ? "Preview of photo " + (index + 1) : title + " preview"}
              uri={mediaUri({ mime: item.mime, base64: item.base64 })} />
              : basePath && <StoredPhoto api={api} basePath={basePath} item={item} label={item.caption || "Photo " + (index + 1)} />}
          </View>}
        <Copy small>{multiple ? "Photo " + (index + 1) : item.mime === "application/pdf" ? "PDF ready" : "Photo ready"}</Copy>
        <ChevronRight size={17} color={color.muted} />
      </Pressable>
      {multiple && <>
        <TextInput accessibilityLabel={"Caption for photo " + (index + 1)} value={item.caption}
          placeholder="Caption (optional)" maxLength={160} editable={!disabled} placeholderTextColor={color.muted}
          onChangeText={caption => update(attachments.map(photo => photo.id === item.id ? { ...photo, caption } : photo))}
          keyboardAppearance={color.mode === "dark" ? "dark" : "light"}
          style={[ui.input, { color: color.text, borderColor: color.frame, backgroundColor: color.surface }]} />
        <Button ref={!canAttach && index === attachments.length - 1 ? field.attachControl : undefined} label="Remove photo" kind="text" disabled={disabled}
          onPress={() => update(attachments.filter(photo => photo.id !== item.id))} />
      </>}
      {bill && <Button testID="attachment-remove-bill" label="Remove bill" kind="text" disabled={disabled}
        onPress={() => update([])} />}
    </View>;
    })}
    {(canAttach || error) && <View ref={field.attachAnchor} collapsable={false} style={{ gap: 10 }}
      accessibilityLiveRegion="polite" accessibilityState={{ busy: preparing }}>
      {canAttach && (attachmentRow
        ? <BillRow controlRef={field.attachControl} testID="choose-attachment" label={pickLabel} detail="Photo or PDF · Up to 1 MB"
          icon={Plus} disabled={disabled} invalid={!!error} onPress={choose} />
        : <Button ref={field.attachControl} invalid={!!error} testID={slot ? "choose-" + slot : "choose-attachment"}
          label={pickLabel} disabled={disabled} onPress={choose} />)}
      {error && <Copy tone="error">{error}</Copy>}
    </View>}
    {bill && !attachmentRow && <Copy small tone="muted">Photo or PDF · Up to 1 MB</Copy>}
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
    <AttachmentViewer api={api} basePath={basePath} item={preview} close={() => setPreview(undefined)} />
  </View>}</EntryControl>;
}

export function SavedAttachments({ api, basePath, attachments, bill }: {
  api: MobileApi; basePath: string; attachments: Attachment[]; bill?: boolean;
}) {
  const [selected, setSelected] = useState<Attachment>();
  if (!attachments.length) return null;
  const photos = attachments.filter(item => item.mime === "image/jpeg");
  const pdfs = attachments.filter(item => item.mime === "application/pdf");
  const openBill = (item: Attachment) => setSelected({ ...item, caption: item.caption || "Expense bill" });
  return <View style={{ gap: 8, paddingTop: bill ? 0 : 6 }}>
    {bill ? <>
      {!!photos.length && <Group style={{ borderRadius: 12 }}>
        {photos.map(item => <StoredPhoto key={item.id} api={api} basePath={basePath} item={item} label={item.caption || "Expense bill"}
          compact onOpen={() => openBill(item)} />)}
      </Group>}
      {pdfs.map(item => <BillRow key={item.id} testID="attachment-open-pdf" label={item.caption || "Expense bill"}
        detail="PDF" icon={FileText} onPress={() => openBill(item)} />)}
    </> : <>
      <Title small>Attachments</Title>
      {!!photos.length && <View style={[ui.wrap, { alignItems: "flex-start" }]}>
        {photos.map((item, index) => <View key={item.id} style={{ flexBasis: "46%", flexGrow: 1, maxWidth: "50%" }}>
          <StoredPhoto api={api} basePath={basePath} item={item} label={item.caption || "View photo " + (index + 1)}
            onOpen={() => setSelected({ ...item, caption: item.caption || "Photo " + (index + 1) })} />
        </View>)}
      </View>}
      {pdfs.map(item => <Button key={item.id} testID="attachment-open-pdf" leading icon={FileText}
        label={item.caption || "Expense bill"} trailingIcon={ChevronRight} onPress={() => openBill(item)} />)}
    </>}
    <AttachmentViewer api={api} basePath={basePath} item={selected} close={() => setSelected(undefined)} />
  </View>;
}
