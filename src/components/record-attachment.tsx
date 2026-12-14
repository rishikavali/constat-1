"use client";

import { useState, type ReactNode } from "react";
import { Download, FileText, ZoomIn, ZoomOut } from "lucide-react";
import { isPrivateMediaPath } from "@/lib/supabase/media";
import { isDemoPhoto, MediaReadError, useMediaPreview } from "./cloud-media";
import { Button, Modal, ModalDismiss } from "./ui";

type Preview = ReturnType<typeof useMediaPreview>;

function attachmentSource(path: string) {
  return isPrivateMediaPath(path) || isDemoPhoto(path) || /^data:(?:image\/[\w.+-]+|application\/pdf);base64,/i.test(path) ? path : "";
}

function AttachmentContent({ preview, title, caption }: {
  preview: Preview; title: string; caption?: string;
}) {
  const [zoomed, setZoomed] = useState(false);
  const [failedImage, setFailedImage] = useState("");
  const [downloadError, setDownloadError] = useState("");
  const [downloading, setDownloading] = useState(false);
  const image = preview.mime.startsWith("image/");
  const pdf = preview.mime === "application/pdf";
  const failed = !!preview.error || !!preview.url && failedImage === preview.url;
  const download = async () => {
    if (!preview.url || downloading) return;
    setDownloading(true);
    setDownloadError("");
    try {
      const response = await fetch(preview.url);
      if (!response.ok) throw new Error("File unavailable");
      const blob = await response.blob();
      if (!blob.size) throw new Error("Empty attachment");
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      const extension = image ? preview.mime.slice(6).replace(/[^a-z0-9]/g, "") : pdf ? "pdf" : "bin";
      link.download = `${title.replace(/[^\p{L}\p{N} ._-]/gu, "-")}.${extension || "bin"}`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setDownloadError("Could not download the attachment. Try again.");
    } finally {
      setDownloading(false);
    }
  };

  return <>
    {failed ? <MediaReadError attachment onRetry={() => { setFailedImage(""); preview.retry(); }} /> :
      !preview.url ? <p className="hint" role="status">Loading attachment…</p> :
      image ? <div className={zoomed ? "record-attachment-image is-zoomed" : "record-attachment-image"}
        tabIndex={zoomed ? 0 : undefined} aria-label={zoomed ? "Scrollable enlarged photo" : undefined}>
        <img src={preview.url} alt={caption || title} onError={() => setFailedImage(preview.url)} />
      </div> : <p className="hint">{pdf ? "PDF attachment" : "Download to view this attachment."}</p>}
    {caption && <p className="record-attachment-caption">{caption}</p>}
    {downloadError && <p className="field-error" role="alert">{downloadError}</p>}
    <div className="form-actions">
      {preview.url && !failed && <>
        {image && <Button variant="secondary" onClick={() => setZoomed(!zoomed)}>
          {zoomed ? <ZoomOut size={16} /> : <ZoomIn size={16} />}{zoomed ? "Fit to screen" : "Zoom in"}
        </Button>}
        {pdf && <a className="btn btn-secondary" href={preview.url} target="_blank" rel="noopener noreferrer">Open PDF</a>}
        <Button variant="secondary" disabled={downloading} onClick={() => void download()}>
          <Download size={16} />{downloading ? "Downloading…" : "Download"}
        </Button>
      </>}
      <ModalDismiss><Button variant="secondary">Close</Button></ModalDismiss>
    </div>
  </>;
}

export function AttachmentViewer({ path, title, caption, navigation, onClose }: {
  path: string; title: string; caption?: string; navigation?: ReactNode; onClose: () => void;
}) {
  const source = attachmentSource(path);
  const preview = useMediaPreview(source);
  const unavailable = !source || !preview.url && !preview.error && !preview.loading;
  return <Modal open title={title} description={null} onClose={onClose} className="record-attachment-dialog">
    {navigation}
    {unavailable ? <>
      <p role="alert">This attachment is unavailable.</p>
      {caption && <p className="record-attachment-caption">{caption}</p>}
      <div className="form-actions"><ModalDismiss><Button variant="secondary">Close</Button></ModalDismiss></div>
    </> : <AttachmentContent key={path} preview={preview} title={title} caption={caption} />}
  </Modal>;
}

export function RecordAttachment({ path, title, caption, label, onOpen }: {
  path: string; title: string; caption?: string; label?: string; onOpen?: () => void;
}) {
  const source = attachmentSource(path);
  const preview = useMediaPreview(source);
  const [open, setOpen] = useState(false);
  const [failedThumbnail, setFailedThumbnail] = useState("");
  if (!source || (!preview.url && !preview.error && !preview.loading)) return <span className="hint" role="alert">This attachment is unavailable.</span>;
  if (preview.error || preview.url && failedThumbnail === preview.url)
    return <MediaReadError attachment onRetry={() => { setFailedThumbnail(""); preview.retry(); }} />;
  if (!preview.url) return <span className="hint" role="status">Loading attachment…</span>;

  return <>
    <button type="button" className="diary-photo-thumb record-attachment-thumb"
      aria-label={label || `Open ${title.toLowerCase()}`} onClick={event => {
        event.currentTarget.focus({ preventScroll: true });
        if (onOpen) onOpen();
        else setOpen(true);
      }}>
      {preview.mime.startsWith("image/") ? <img src={preview.url} alt={caption || title} onError={() => setFailedThumbnail(preview.url)} /> : <FileText size={20} />}
      {caption ? <span>{caption}</span> : !preview.mime.startsWith("image/") ? <span>{title}</span> : null}
    </button>
    {open && <Modal open title={title} description={null} onClose={() => setOpen(false)} className="record-attachment-dialog">
      <AttachmentContent preview={preview} title={title} caption={caption} />
    </Modal>}
  </>;
}
