import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Modal, StatusBar, StyleSheet, Text, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { ChevronLeft, ChevronRight, Share2 } from "lucide-react-native";
import { isAvailableAsync, shareAsync } from "expo-sharing";
import type { File } from "expo-file-system";
import type { Attachment, AttachmentDraft } from "../shared/contracts";
import { pdfPreview, previewFile, removeLocalCopy, writePreviewFile } from "./attachment-files";
import { AttachmentImage } from "./attachment-zoom";
import { errorMessage, RequestError, type MobileApi } from "./client";
import { Button, Copy, Group, palettes, SiteContentReady, Theme, ui, useTheme } from "./ui";
import { font } from "./typography";

export type Media = { mime: string; base64: string };
export const mediaPath = (basePath: string, id: string) => basePath + "&attachment=" + encodeURIComponent(id);

function MediaStatus({ status, retry, busy = !retry, heading }: { status: string; retry?: () => void; busy?: boolean; heading?: string }) {
  const color = useTheme();
  if (!busy) return <View style={[ui.fill, ui.centered]}>
    <Group style={{ padding: 14, gap: 8, width: "100%", maxWidth: 320, borderRadius: 12 }}>
      {heading && <Text accessibilityRole="alert" style={[ui.copy, font.semibold, { color: color.text, textAlign: "center" }]}>{heading}</Text>}
      <Text accessibilityRole={heading ? undefined : "alert"} style={[ui.small, { color: color.muted, textAlign: "center" }]}>{status}</Text>
      {retry && <Button label="Retry" testID="attachment-retry" onPress={retry} />}
    </Group>
  </View>;
  return <View style={[ui.fill, { justifyContent: "center", alignItems: "center", gap: 12, padding: 14 }]}>
    <ActivityIndicator color={color.muted} />
    <Text accessibilityLiveRegion="polite" style={[ui.copy, { textAlign: "center", color: color.muted }]}>{status}</Text>
  </View>;
}

function PreviewImage({ file, label, retry, paper }: { file: File; label: string; retry: () => void; paper?: boolean }) {
  const color = useTheme();
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const imageFailed = useCallback(() => setFailed(true), []);
  if (failed) return <MediaStatus status="Couldn’t display this image." retry={retry} />;
  return <View style={[ui.fill, paper && { marginHorizontal: 22, marginVertical: 14 }]}>
    <AttachmentImage uri={file.uri} label={label} onReady={() => setLoaded(true)} onError={imageFailed} />
    {!loaded && <View style={[StyleSheet.absoluteFill, { backgroundColor: color.background }]}>
      <MediaStatus status="Loading image…" />
    </View>}
  </View>;
}

function PdfPages({ file, share, sharing, shareError }: {
  file: File; share: () => void; sharing: boolean; shareError: string;
}) {
  const color = useTheme();
  const [index, setIndex] = useState(0);
  const [count, setCount] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [page, setPage] = useState<{ index: number; attempt: number; image?: File; error?: string }>();
  const activePage = page?.index === index && page.attempt === attempt ? page : undefined;
  const retry = () => setAttempt(value => value + 1);

  useEffect(() => {
    let closed = false;
    let image: File | undefined;
    void (async () => {
      if (!pdfPreview) {
        setPage({ index, attempt, error: "PDF preview needs the latest ConStat app build." });
        return;
      }
      try {
        image = previewFile("png");
        const pageCount = await pdfPreview.renderPage(file.uri, image.uri, index);
        if (closed) return;
        setCount(pageCount);
        setPage({ index, attempt, image });
      } catch {
        if (!closed) setPage({ index, attempt, error: "Couldn’t preview this PDF. It may be damaged or password protected." });
      } finally {
        if (closed) removeLocalCopy(image);
      }
    })();
    return () => { closed = true; removeLocalCopy(image); };
  }, [file, index, attempt]);

  return <>
    {activePage?.image ? <PreviewImage key={activePage.image.uri} file={activePage.image} label={"PDF page " + (index + 1)} paper retry={retry} />
      : <MediaStatus status={activePage?.error ?? "Preparing PDF preview…"} busy={!activePage?.error}
        retry={activePage?.error && pdfPreview ? retry : undefined} />}
    {count > 0 && <View style={{ backgroundColor: color.surface, borderTopWidth: StyleSheet.hairlineWidth, borderColor: color.line,
      paddingHorizontal: 16, paddingTop: 10, paddingBottom: 8, gap: 8 }}>
    <View style={[ui.between, { gap: 12 }]}>
      <Button testID="attachment-page-previous" icon={ChevronLeft} accessibilityLabel="Previous page"
        disabled={index === 0 || !activePage} onPress={() => setIndex(current => current - 1)} />
      <View accessibilityLiveRegion="polite" style={{ flex: 1, alignItems: "center" }}><Copy>Page {index + 1} of {count}</Copy></View>
      <Button testID="attachment-page-next" icon={ChevronRight} accessibilityLabel="Next page"
        disabled={index + 1 >= count || !activePage} onPress={() => setIndex(current => current + 1)} />
    </View>
    <Button testID="attachment-share-pdf" label={sharing ? "Preparing to share…" : "Share PDF"}
      kind="primary" icon={Share2} disabled={sharing} onPress={share} />
    {!!shareError && <Copy tone="error">{shareError}</Copy>}
    </View>}
  </>;
}

function ViewerBody({ api, basePath, item, title }: {
  api: MobileApi; basePath?: string; item: AttachmentDraft; title: string;
}) {
  const [content, setContent] = useState<{ file: File; pdf: boolean }>();
  const [failure, setFailure] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [sharing, setSharing] = useState(false);
  const [shareError, setShareError] = useState("");
  const access = useRef<{ signal: AbortSignal; verify: () => Promise<void> } | undefined>(undefined);
  const sharingNow = useRef(false);
  const retry = () => { setFailure(""); setAttempt(value => value + 1); };

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const savedPath = !item.base64 ? basePath : undefined;
    let copy: File | undefined;
    let recheck: ReturnType<typeof setTimeout> | undefined;
    let checking: Promise<void> | undefined;
    function stop() {
      controller.abort();
      clearTimeout(recheck);
      removeLocalCopy(copy);
    }
    function verify() {
      if (!savedPath) return Promise.resolve();
      return checking ??= (async () => {
        // Use the authenticated record scope and avoid redownloading the attachment.
        const record = await api.request<{ attachments?: Attachment[] }>(
          savedPath.replace("/media?", "/entry?") + "&quantitiesOnly=1", { signal });
        if (!record.attachments?.some(attachment => attachment.id === item.id))
          throw new RequestError(404, "This attachment is no longer available.");
      })().catch(error => {
        if (signal.aborted) throw error;
        stop();
        setContent(undefined);
        setFailure(error instanceof RequestError ? errorMessage(error) : "Couldn’t confirm attachment access. Check your connection.");
        throw error;
      }).finally(() => { checking = undefined; });
    }
    function scheduleCheck() {
      recheck = setTimeout(() => { void verify().then(() => { if (!signal.aborted) scheduleCheck(); }).catch(() => {}); }, 15000);
    }
    access.current = { signal, verify };

    void (async () => {
      try {
        const media = item.base64 ? { mime: item.mime, base64: item.base64 }
          : savedPath ? await api.request<Media>(mediaPath(savedPath, item.id), { signal }) : undefined;
        if (signal.aborted) return;
        if (!media?.base64) throw new Error("This attachment is unavailable.");
        const pdf = media.mime === "application/pdf";
        copy = await writePreviewFile(pdf ? "pdf" : media.mime === "image/png" ? "png" : media.mime === "image/webp" ? "webp" : "jpg", media.base64);
        if (signal.aborted) { removeLocalCopy(copy); return; }
        setContent({ file: copy, pdf });
        if (savedPath) scheduleCheck();
      } catch (error) {
        if (!signal.aborted) setFailure(errorMessage(error));
      }
    })();
    return stop;
  }, [api, basePath, item, attempt]);

  async function share() {
    const authorization = access.current;
    if (sharingNow.current || !authorization || !content?.pdf) return;
    sharingNow.current = true;
    setSharing(true);
    setShareError("");
    let shared: File | undefined;
    try {
      if (!await isAvailableAsync()) throw new Error("Sharing is unavailable on this device.");
      await authorization.verify();
      if (authorization.signal.aborted) return;
      // Android can background the viewer while its share chooser is open.
      shared = previewFile("pdf");
      await content.file.copy(shared);
      if (authorization.signal.aborted) return;
      await shareAsync(shared.uri, { mimeType: "application/pdf", UTI: "com.adobe.pdf", dialogTitle: "Share expense bill" });
    } catch (error) {
      if (!authorization.signal.aborted) setShareError(errorMessage(error));
    } finally {
      removeLocalCopy(shared);
      sharingNow.current = false;
      setSharing(false);
    }
  }

  if (failure) return <MediaStatus heading="Couldn’t load the attachment" status={failure} retry={retry} />;
  if (!content) return <MediaStatus status="Loading attachment…" />;
  return content.pdf ? <PdfPages file={content.file} share={() => void share()} sharing={sharing} shareError={shareError} />
    : <PreviewImage key={content.file.uri} file={content.file} label={title} retry={() => { setContent(undefined); retry(); }} />;
}

export function AttachmentViewer({ api, basePath, item, close, diary, gallery, select }: {
  api: MobileApi; basePath?: string; item?: AttachmentDraft; close: () => void; diary?: boolean;
  gallery?: readonly Attachment[]; select?: (item: Attachment) => void;
}) {
  const authorized = useContext(SiteContentReady);
  const theme = useTheme();
  if (!item || !authorized) return null;
  const darkPhoto = item.mime.startsWith("image/");
  const color = darkPhoto ? palettes.dark : theme;
  const title = diary ? "Diary photo" : item.caption || (item.mime === "application/pdf" ? "PDF attachment" : "Photo");
  const index = gallery?.findIndex(photo => photo.id === item.id) ?? -1;
  return <Modal presentationStyle="fullScreen" animationType="none" onRequestClose={close} statusBarTranslucent navigationBarTranslucent>
    <Theme.Provider value={color}>
    <SafeAreaProvider>
      <SafeAreaView testID="attachment-viewer" accessibilityViewIsModal style={[ui.fill, { backgroundColor: color.background }]}>
        <StatusBar barStyle={color.mode === "dark" ? "light-content" : "dark-content"} />
        <View style={[ui.between, { paddingHorizontal: 16, paddingVertical: 8, backgroundColor: darkPhoto ? color.background : color.surface,
          borderBottomWidth: StyleSheet.hairlineWidth, borderColor: color.line }]}>
          <Text accessibilityRole="header" accessibilityLabel={title} numberOfLines={2}
            style={[ui.heading, { color: color.text, flex: 1 }]}>{title}</Text>
          <Button label="Close" kind="text" testID="attachment-close" onPress={close} />
        </View>
        {!!select && !!gallery && gallery.length > 1 && index >= 0 && <View style={[ui.between, { paddingHorizontal: 16 }]}>
          <Button testID="diary-photo-previous" icon={ChevronLeft} kind="text" accessibilityLabel="Previous photo"
            disabled={index === 0} onPress={() => select(gallery[index - 1])} />
          <Copy small>{index + 1} of {gallery.length}</Copy>
          <Button testID="diary-photo-next" icon={ChevronRight} kind="text" accessibilityLabel="Next photo"
            disabled={index === gallery.length - 1} onPress={() => select(gallery[index + 1])} />
        </View>}
        <View style={ui.fill}>
          <ViewerBody key={item.id} api={api} basePath={basePath} item={item} title={title} />
          {diary && !!item.caption && <Text testID="diary-photo-caption" selectable
            style={[ui.copy, { color: color.text, textAlign: "center", paddingHorizontal: 16, paddingVertical: 12 }]}>{item.caption}</Text>}
        </View>
      </SafeAreaView>
    </SafeAreaProvider>
    </Theme.Provider>
  </Modal>;
}
