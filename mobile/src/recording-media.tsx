import { useRef, useState, type ComponentRef, type ReactNode, type Ref } from "react";
import { Image, Keyboard, Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { randomUUID } from "expo-crypto";
import { getDocumentAsync } from "expo-document-picker";
import { File } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { launchCameraAsync, launchImageLibraryAsync, requestCameraPermissionsAsync } from "expo-image-picker";
import { Camera, ChevronRight, FileText, FolderOpen, Images, Plus, type LucideIcon } from "lucide-react-native";
import type { Attachment, AttachmentDraft, JournalEntry, MachineryPhotoSlot, Site } from "../shared/contracts";
import { useResource, type MobileApi } from "./client";
import { pdfPreview, removeLocalCopy, writePreviewFile } from "./attachment-files";
import { AttachmentViewer, mediaPath, type Media } from "./attachment-viewer";
import { EntryControl } from "./entry-form";
import { RegisterIcon } from "./register";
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

export function DiaryThumbnail({ api, site, entry, enabled, size = "history" }: {
  api: MobileApi; site: Site; entry: Pick<JournalEntry, "id" | "date" | "photo">; enabled: boolean; size?: "history" | "preview";
}) {
  const color = useTheme();
  const photo = entry.photo;
  const photoPath = photo ? mediaPath(api.sitePath(site.id, "records/media", entry.date) +
    "&metric=daily-work-notes&id=" + encodeURIComponent(entry.id), photo.id) : null;
  const result = useResource<Media>(api, photoPath, 0, { enabled });
  const style = { width: size === "preview" ? 70 : 46, height: size === "preview" ? 62 : 46, borderRadius: 8, backgroundColor: color.pale };
  return result.data ? <Image testID="diary-thumbnail" alt={photo?.caption || "Diary photo"}
    source={{ uri: mediaUri(result.data) }} resizeMode="cover" resizeMethod="resize" fadeDuration={0} style={style} />
    : <View aria-hidden style={[style, { alignItems: "center", justifyContent: "center" }]}>
      <Images size={17} color={color.muted} />
    </View>;
}

function StoredPhoto({ api, basePath, item, label, onOpen, compact, tile }: {
  api: MobileApi; basePath: string; item: Attachment; label: string; onOpen?: () => void; compact?: boolean; tile?: boolean;
}) {
  const color = useTheme();
  const photo = useResource<Media>(api, mediaPath(basePath, item.id));
  const thumbnail = photo.data
    ? <PhotoPreview uri={mediaUri(photo.data)} label={label} compact={compact} />
    : <View style={[compact ? receiptSize : { aspectRatio: 1.4 },
      { justifyContent: "center", alignItems: "center", backgroundColor: color.pale, borderRadius: 7 }]}>
      <Images size={22} color={color.muted} />
    </View>;
  if (tile) return <Pressable testID={"diary-photo-" + item.id} accessibilityRole="button" accessibilityLabel={label}
    onPress={onOpen} style={{ width: "100%", minHeight: 44 }}>{thumbnail}</Pressable>;
  if (compact && onOpen) return <Pressable testID="expense-receipt" accessibilityRole="button" accessibilityLabel={label}
    onPress={onOpen} style={({ pressed }) => [ui.row, { gap: 12, padding: 10,
      backgroundColor: pressed ? color.hover : color.surface }]}>
    {thumbnail}
    <View style={ui.fill}>
      <Copy>{label}</Copy><Copy tone="muted" small>Tap to open</Copy>
    </View>
    <ChevronRight size={17} color={color.muted} />
  </Pressable>;
  return onOpen ? <Pressable accessibilityRole="button" accessibilityLabel={label} style={{ minHeight: 44, gap: 5 }} onPress={onOpen}>
    {thumbnail}
    <Copy small>{label}</Copy>
  </Pressable> : thumbnail;
}

function BillRow({ label, detail, icon: Icon, testID, onPress, disabled, invalid, controlRef, inset }: {
  label: string; detail?: string; icon: LucideIcon; testID: string; onPress: () => void;
  disabled?: boolean; invalid?: boolean; controlRef?: Ref<ComponentRef<typeof View>>; inset?: boolean;
}) {
  const color = useTheme();
  return <Pressable ref={controlRef} testID={testID} accessibilityRole="button" accessibilityState={{ disabled }}
    accessibilityLabel={label} accessibilityHint={detail} disabled={disabled} onPress={onPress}
    style={({ pressed }) => [ui.row, { borderWidth: inset ? 0 : StyleSheet.hairlineWidth, borderRadius: 12, minHeight: 58,
      paddingHorizontal: inset ? 0 : 12, paddingVertical: 8, gap: 10, borderColor: invalid ? color.error : color.line,
      backgroundColor: pressed ? color.hover : color.surface, opacity: disabled ? 0.6 : 1 }]}>
    <View style={{ width: 32, height: 32, borderRadius: 8, alignItems: "center", justifyContent: "center", backgroundColor: color.pale }}>
      <Icon aria-hidden size={16} color={color.text} />
    </View>
    <View style={ui.fill}>
      <Text style={[ui.label, font.semibold, { color: color.text }]}>{label}</Text>
      {!!detail && <Text style={[font.regular, { fontSize: 12, lineHeight: 16, color: color.muted }]}>{detail}</Text>}
    </View>
    <ChevronRight aria-hidden size={16} color={color.text} />
  </Pressable>;
}

function DiaryPhotoRow({ label, thumbnail, testID, onPress, expanded }: {
  label: string; thumbnail: ReactNode; testID: string; onPress: () => void; expanded?: boolean;
}) {
  const color = useTheme();
  return <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ expanded }}
    onPress={onPress} style={({ pressed }) => [ui.row, { minHeight: 56, paddingVertical: 4, gap: 12,
      borderRadius: 8, backgroundColor: pressed ? color.hover : color.surface }]}>
    {thumbnail}
    <View style={ui.fill}><Copy>{label}</Copy></View>
    <ChevronRight aria-hidden size={17} color={color.muted} />
  </Pressable>;
}

export function AttachmentEditor({ api, basePath, bill, slot, label, required, attachments, update, add, disabled, preparing, error, attachmentRow, expenseEdit, diaryEdit }: {
  api: MobileApi; basePath?: string;
  bill: boolean; slot?: MachineryPhotoSlot; label?: string; required?: boolean;
  attachments: AttachmentDraft[]; update: (items: AttachmentDraft[]) => void;
  add: (source: AttachmentSource) => void; disabled: boolean; preparing: boolean; error?: string; attachmentRow?: boolean; expenseEdit?: boolean;
  diaryEdit?: boolean;
}) {
  const color = useTheme();
  const [choosingSource, setChoosingSource] = useState(false);
  const [preview, setPreview] = useState<AttachmentDraft>();
  const [editingPhoto, setEditingPhoto] = useState<string>();
  const sourceToOpen = useRef<AttachmentSource | undefined>(undefined);
  const multiple = !bill && !slot;
  const canAttach = !multiple || attachments.length < 8;
  const title = label ?? (bill ? "Expense bill" : "Photos");
  const photoIndex = multiple ? attachments.findIndex(photo => photo.id === editingPhoto) : -1;
  const photo = attachments[photoIndex];
  function openSelectedSource() {
    const source = sourceToOpen.current;
    sourceToOpen.current = undefined;
    if (source) add(source);
  }
  const choose = () => { Keyboard.dismiss(); setChoosingSource(true); };
  const pickLabel = preparing ? "Preparing attachment…" : slot ? attachments.length ? "Replace photo" : "Choose photo"
    : bill ? attachments.length ? "Replace bill" : attachmentRow ? "Attach bill" : "Choose bill" : "Add photo";
  const expenseBill = expenseEdit ? attachments[0] : undefined;
  const slotPhoto = slot ? attachments[0] : undefined;
  const slotHeading = slot && <View style={ui.row}>
    <RegisterIcon icon={slot === "photo" ? Camera : FileText} />
    <View style={ui.fill}><FieldLabel required={required}>{title}</FieldLabel>
      {!!slotPhoto && <Copy tone="muted" small>Photo attached</Copy>}
    </View>
  </View>;
  const sourceOptions = sources.map(({ id, label, icon }, index) => {
    function select() {
      sourceToOpen.current = id;
      setChoosingSource(false);
      // iOS presents the system picker only after the source sheet has dismissed.
      if (Platform.OS !== "ios") requestAnimationFrame(openSelectedSource);
    }
    return expenseEdit ? <View key={id} style={index ? [ui.rule, { borderColor: color.line }] : undefined}>
      <BillRow testID={"attachment-source-" + id} label={label} icon={icon} inset disabled={disabled} onPress={select}
        detail={["Use your camera", "Select an existing image", "Select a photo or PDF"][index]} />
    </View> : <Button key={id} testID={"attachment-source-" + id}
      label={label} icon={icon} leading trailingIcon={ChevronRight} kind="text" disabled={disabled} onPress={select} />;
  });
  const sourceCard = !!slot || multiple || expenseEdit;
  const photoControls = photo && <Group style={{ borderRadius: 10, padding: 10, gap: 6 }}>
    <FieldLabel>Caption</FieldLabel>
    <TextInput testID={"attachment-caption-" + (photoIndex + 1)} accessibilityLabel={"Caption for photo " + (photoIndex + 1)} value={photo.caption}
      placeholder="Caption (optional)" maxLength={160} editable={!disabled} placeholderTextColor={color.muted}
      onChangeText={caption => update(attachments.map(item => item.id === photo.id ? { ...item, caption } : item))}
      keyboardAppearance={color.mode === "dark" ? "dark" : "light"}
      style={[ui.input, { color: color.text, borderColor: color.frame, backgroundColor: color.surface }]} />
    <View style={ui.wrap}>
      <Button testID={"attachment-draft-preview-" + (photoIndex + 1)} label="Preview photo" kind="text" compact
        disabled={!photo.base64 && !basePath} onPress={() => { Keyboard.dismiss(); setPreview(photo); }} />
      <Button testID={"attachment-remove-photo-" + (photoIndex + 1)} label="Remove photo" kind="text" compact destructive
        disabled={disabled} onPress={() => { update(attachments.filter(item => item.id !== photo.id)); setEditingPhoto(undefined); }} />
    </View>
  </Group>;
  return <EntryControl id={slot ?? "attachments"}>{field => <View style={{ gap: 8 }}>
    {diaryEdit ? <View ref={field.attachAnchor} collapsable={false} accessibilityLiveRegion="polite" accessibilityState={{ busy: preparing }}>
      <Group style={{ padding: 12, gap: 8, borderRadius: 13 }}>
        <View style={[ui.wrap, { justifyContent: "space-between" }]}>
          <Title small>{title}</Title>
          {canAttach && <Button ref={field.attachControl} testID="choose-attachment" label={preparing ? "Preparing…" : "Add photos"}
            icon={Camera} disabled={disabled} invalid={!!error} onPress={choose} />}
        </View>
        {attachments.map((item, index) => {
          const rowLabel = item.caption || `Photo ${index + 1}`;
          const expanded = item.id === editingPhoto;
          const thumbnail = item.base64
            ? <PhotoPreview uri={mediaUri({ mime: item.mime, base64: item.base64 })} label={rowLabel} compact />
            : basePath && <StoredPhoto api={api} basePath={basePath} item={item} label={rowLabel} compact />;
          return <View key={item.id} style={[ui.rule, { borderColor: color.line, gap: 6, paddingTop: 4 }]}>
            <DiaryPhotoRow label={rowLabel} thumbnail={thumbnail} testID={"attachment-edit-photo-" + (index + 1)} expanded={expanded}
              onPress={() => { Keyboard.dismiss(); setEditingPhoto(expanded ? undefined : item.id); }} />
            {expanded && photoControls}
          </View>;
        })}
        {!!error && <Copy tone="error">{error}</Copy>}
      </Group>
    </View> : multiple ? <View ref={field.attachAnchor} collapsable={false} style={ui.stack}>
      <FieldLabel>{title}</FieldLabel>
      <View style={ui.wrap}>
        {canAttach && <Pressable ref={field.attachControl} testID="choose-attachment" accessibilityRole="button"
          disabled={disabled} accessibilityState={{ disabled }} onPress={choose}
          style={({ pressed }) => ({ width: 90, minHeight: 73, padding: 6, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth,
            borderColor: error ? color.error : color.line, backgroundColor: pressed ? color.hover : color.surface,
            alignItems: "center", justifyContent: "center", gap: 5 })}>
          <Camera aria-hidden color={color.muted} size={17} />
          <Copy small>{preparing ? "Preparing…" : "Add photos"}</Copy>
        </Pressable>}
        {attachments.map((item, index) => <Pressable key={item.id} testID={"attachment-edit-photo-" + (index + 1)}
          accessibilityRole="button" accessibilityLabel={item.caption ? `Photo ${index + 1}, ${item.caption}` : `Photo ${index + 1}`}
          accessibilityState={{ expanded: editingPhoto === item.id }}
          style={{ width: 90, minHeight: 73, justifyContent: "center" }}
          onPress={() => setEditingPhoto(editingPhoto === item.id ? undefined : item.id)}>
          {item.base64 ? <PhotoPreview testID={"attachment-thumbnail-" + (index + 1)} label={item.caption || `Photo ${index + 1}`}
            uri={mediaUri({ mime: item.mime, base64: item.base64 })} />
            : basePath && <StoredPhoto api={api} basePath={basePath} item={item} label={item.caption || `Photo ${index + 1}`} />}
        </Pressable>)}
      </View>
      {photoControls}
      {!!error && <Copy tone="error">{error}</Copy>}
    </View> : slot === "closingPhoto" && !slotPhoto ? <View ref={field.attachAnchor} collapsable={false}
      style={[ui.rule, { borderColor: color.line, paddingTop: 8 }]}>
      <Pressable ref={field.attachControl} testID="choose-closingPhoto" accessibilityRole="button"
        accessibilityLabel="Add closing meter photo" accessibilityState={{ disabled, busy: preparing }} disabled={disabled} onPress={choose}
        style={({ pressed }) => [ui.row, { minHeight: 44, gap: 8, opacity: disabled || pressed ? 0.55 : 1 }]}>
        <Camera aria-hidden size={18} color={color.muted} />
        <View style={ui.fill}><FieldLabel>{title}</FieldLabel><Copy tone="muted" small>Optional</Copy></View>
        <Copy small>{preparing ? "Preparing…" : "Add photo"}</Copy>
        <ChevronRight aria-hidden size={15} color={color.muted} />
      </Pressable>
      {!!error && <Copy tone="error">{error}</Copy>}
    </View> : slot ? <View ref={field.attachAnchor} collapsable={false} style={ui.fill} accessibilityLiveRegion="polite" accessibilityState={{ busy: preparing }}>
      <Group style={{ flex: 1, padding: 8, borderRadius: 12, gap: 6 }}>
        {slotPhoto ? <Pressable testID={"attachment-draft-preview-" + slot} accessibilityRole="button" accessibilityLabel={"Preview " + title}
          disabled={!slotPhoto.base64 && !basePath} style={{ minHeight: 44, justifyContent: "center" }}
          onPress={() => { Keyboard.dismiss(); setPreview({ ...slotPhoto, caption: title }); }}>{slotHeading}</Pressable> : slotHeading}
        {slotPhoto ? <View style={[ui.wrap, { gap: 3 }]}>
          <Button ref={field.attachControl} testID={"choose-" + slot} label={preparing ? "Preparing…" : "Replace"}
            accessibilityLabel={"Replace " + title} kind="text" compact disabled={disabled} onPress={choose} />
          <Button testID={"remove-" + slot} label="Remove" accessibilityLabel={"Remove " + title}
            kind="text" compact subdued disabled={disabled} onPress={() => update([])} />
        </View> : <Button ref={field.attachControl} testID={"choose-" + slot} label={pickLabel}
          accessibilityLabel={"Choose " + title} invalid={!!error} disabled={disabled} onPress={choose} />}
        {!!error && <Copy tone="error">{error}</Copy>}
      </Group>
    </View> : expenseEdit ? <View ref={field.attachAnchor} collapsable={false} accessibilityLiveRegion="polite" accessibilityState={{ busy: preparing }}>
      <Group style={{ padding: 12, gap: 8, borderRadius: 13 }}>
        <Title small>{title}</Title>
        {expenseBill ? <>
          <BillRow testID="attachment-draft-preview-1" label={title} inset
            detail={(expenseBill.mime === "application/pdf" ? "PDF" : "Photo") + " · Tap to preview"} icon={FileText}
            disabled={!expenseBill.base64 && !basePath || preparing}
            onPress={() => { Keyboard.dismiss(); setPreview({ ...expenseBill, caption: title }); }} />
          <View style={[ui.wrap, ui.rule, { borderColor: color.line, justifyContent: "space-between" }]}>
            <Button ref={field.attachControl} testID="choose-attachment" label={pickLabel} kind="text" leading disabled={disabled} onPress={choose} />
            <Button testID="attachment-remove-bill" label="Remove bill" kind="text" destructive disabled={disabled} onPress={() => update([])} />
          </View>
        </> : <BillRow controlRef={field.attachControl} testID="choose-attachment" label={preparing ? pickLabel : "Attach bill"}
          detail="Photo or PDF · Up to 1 MB" icon={FileText} disabled={disabled} invalid={!!error} onPress={choose} />}
        {!!error && <Copy tone="error">{error}</Copy>}
      </Group>
    </View> : <>
    <FieldLabel required={required}>{title}</FieldLabel>
    {attachments.map((item, index) => {
      const name = item.caption || title;
      return <View key={item.id} style={ui.stack}>
      <Pressable style={({ pressed }) => [ui.row, { gap: 10, minHeight: 44, opacity: pressed ? 0.75 : 1 }]}
        testID={"attachment-draft-preview-" + (index + 1)} accessibilityRole="button" accessibilityLabel={"Preview " + name}
        disabled={!item.base64 && !basePath} onPress={() => { Keyboard.dismiss(); setPreview({ ...item, caption: name }); }}>
        {item.mime === "application/pdf" ? <FileText size={22} color={color.muted} />
          : <View style={{ width: 94 }}>
            {item.base64 ? <PhotoPreview testID={"attachment-thumbnail-" + (index + 1)}
              label={title + " preview"} uri={mediaUri({ mime: item.mime, base64: item.base64 })} />
              : basePath && <StoredPhoto api={api} basePath={basePath} item={item} label={name} />}
          </View>}
        <Copy small>{item.mime === "application/pdf" ? "PDF ready" : "Photo ready"}</Copy>
        <ChevronRight size={17} color={color.muted} />
      </Pressable>
      {bill && <Button testID="attachment-remove-bill" label="Remove bill" kind="text" disabled={disabled}
        onPress={() => update([])} />}
    </View>;
    })}
    {(canAttach || error) && <View ref={field.attachAnchor} collapsable={false} style={{ gap: 10 }}
      accessibilityLiveRegion="polite" accessibilityState={{ busy: preparing }}>
      {canAttach && (attachmentRow
        ? <BillRow controlRef={field.attachControl} testID="choose-attachment" label={pickLabel} detail="Photo or PDF · Up to 1 MB"
          icon={Plus} disabled={disabled} invalid={!!error} onPress={choose} />
        : <Button ref={field.attachControl} invalid={!!error} testID="choose-attachment"
          label={pickLabel} disabled={disabled} onPress={choose} />)}
      {error && <Copy tone="error">{error}</Copy>}
    </View>}
    {bill && !attachmentRow && <Copy small tone="muted">Photo or PDF · Up to 1 MB</Copy>}
    </>}
    <Sheet title={slot ? title : bill ? "Attach expense bill" : "Add photo"} prominent={sourceCard} visible={choosingSource}
      context={expenseEdit && <Copy small tone="muted">Photo or PDF · Up to 1 MB</Copy>}
      close={() => setChoosingSource(false)} onDismiss={openSelectedSource}>
      {sourceCard ? <Group style={{ paddingHorizontal: 10, borderRadius: 12 }}>{sourceOptions}</Group> : sourceOptions}
      <Button testID="attachment-source-cancel" label="Cancel" kind={sourceCard ? "secondary" : "text"} subdued={!sourceCard} onPress={() => setChoosingSource(false)} />
    </Sheet>
    <AttachmentViewer api={api} basePath={basePath} item={preview} diary={multiple} close={() => setPreview(undefined)} />
  </View>}</EntryControl>;
}

export function SavedAttachments({ api, basePath, attachments, bill, slottedPhotos, diary }: {
  api: MobileApi; basePath: string; attachments: Attachment[]; bill?: boolean; slottedPhotos?: boolean; diary?: boolean;
}) {
  const [selected, setSelected] = useState<Attachment>();
  if (!attachments.length) return null;
  const photos = attachments.filter(item => item.mime === "image/jpeg");
  const pdfs = attachments.filter(item => item.mime === "application/pdf");
  const onePhoto = photos.length === 1 ? photos[0] : undefined;
  const openBill = (item: Attachment) => setSelected({ ...item, caption: item.caption || "Expense bill" });
  return <View style={{ gap: 8, paddingTop: bill || diary ? 0 : 6 }}>
    {slottedPhotos ? attachments.map((item, index) => {
      const caption = item.slot === "photo" ? "Meter photo" : item.slot === "billPhoto" ? "Diesel bill photo" : item.caption || "View photo";
      return <BillRow key={item.id} testID={"attachment-open-" + (item.slot ?? index)} label={caption}
        icon={item.slot === "billPhoto" ? FileText : Camera} onPress={() => setSelected({ ...item, caption })} />;
    }) : bill ? <>
      {!!photos.length && <Group style={{ borderRadius: 12 }}>
        {photos.map(item => <StoredPhoto key={item.id} api={api} basePath={basePath} item={item} label={item.caption || "Expense bill"}
          compact onOpen={() => openBill(item)} />)}
      </Group>}
      {pdfs.map(item => <BillRow key={item.id} testID="attachment-open-pdf" label={item.caption || "Expense bill"}
        detail="PDF" icon={FileText} onPress={() => openBill(item)} />)}
    </> : diary ? <>
      <View style={ui.between}>
        <Title small>Photos</Title>
        <Copy tone="muted" small>{photos.length} {photos.length === 1 ? "photo" : "photos"}</Copy>
      </View>
      {onePhoto ? <DiaryPhotoRow label={onePhoto.caption || "Photo 1"} testID={"diary-photo-" + onePhoto.id}
        thumbnail={<StoredPhoto api={api} basePath={basePath} item={onePhoto} label={onePhoto.caption || "Photo 1"} compact />}
        onPress={() => setSelected(onePhoto)} /> : <View style={ui.wrap}>
        {photos.slice(0, 3).map((item, index) => <View key={item.id} style={{ flexBasis: "30%", flexGrow: 1, maxWidth: 118 }}>
          <StoredPhoto api={api} basePath={basePath} item={item} tile label={item.caption || "Photo " + (index + 1)}
            onOpen={() => setSelected(item)} />
        </View>)}
      </View>}
      {photos.length > 3 && <Button testID="diary-view-all-photos" compact label={`View all ${photos.length} photos`}
        onPress={() => setSelected(photos[0])} />}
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
    <AttachmentViewer api={api} basePath={basePath} item={selected} diary={diary} gallery={diary ? photos : undefined}
      select={setSelected} close={() => setSelected(undefined)} />
  </View>;
}
