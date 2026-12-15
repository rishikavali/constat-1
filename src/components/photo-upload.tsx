"use client";
import { useState } from "react";
import { ImageIcon, Upload } from "lucide-react";
import { preparePhoto } from "@/lib/images";
import { MediaReadError, useMediaPreview } from "./cloud-media";
export function PhotoUpload({
  label,
  value,
  onChange,
  onBusyChange,
  optional = false,
  camera = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  onBusyChange: (busy: boolean) => void;
  optional?: boolean;
  camera?: boolean;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [failedPreview, setFailedPreview] = useState("");
  const preview = useMediaPreview(value);
  const previewFailed =
    !!preview.error || (!!preview.url && failedPreview === preview.url);
  async function upload(file?: File) {
    if (!file) return;
    setBusy(true);
    onBusyChange(true);
    setError("");
    try {
      onChange(await preparePhoto(file));
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not process this image.",
      );
    } finally {
      setBusy(false);
      onBusyChange(false);
    }
  }
  return (
    <>
      <span className="upload-box">
        {preview.url && !previewFailed ? (
          <img
            src={preview.url}
            alt={`${label} preview`}
            onError={() => setFailedPreview(preview.url)}
          />
        ) : (
          <ImageIcon size={24} />
        )}
        <span className="upload-text">
          <Upload size={16} />
          {busy
            ? "Processing photo…"
            : value
              ? `Replace ${label.toLowerCase()}`
              : `Upload ${label.toLowerCase()}`}
        </span>
        <input
          aria-label={label}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          disabled={busy}
          onChange={(e) => {
            void upload(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <small>JPG, PNG or WebP · Compressed automatically</small>
      </span>
      {camera && <label className="btn btn-secondary">
        Take photo
        <input aria-label={`Take ${label.toLowerCase()}`} className="sr-only" type="file" accept="image/*" capture="environment"
          disabled={busy} onChange={(event) => { void upload(event.target.files?.[0]); event.target.value = ""; }} />
      </label>}
      {error && (
        <small role="alert" className="field-error">
          {error}
        </small>
      )}
      {previewFailed && (
        <MediaReadError
          onRetry={() => {
            setFailedPreview("");
            preview.retry();
          }}
        />
      )}
      {value && optional && (
        <button
          type="button"
          className="btn btn-ghost"
          aria-label={camera ? `Remove ${label.toLowerCase()}` : undefined}
          onClick={(e) => {
            e.preventDefault();
            onChange("");
          }}
        >
          Remove photo
        </button>
      )}
    </>
  );
}
