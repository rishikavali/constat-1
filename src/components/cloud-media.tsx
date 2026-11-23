"use client";

import { useEffect, useState } from "react";
import { downloadPrivateMedia, isPrivateMediaPath } from "@/lib/supabase/media";
import { useStore } from "./store";

export function isDemoPhoto(path: string) {
  return /^\/images\/[a-z0-9_/-]+\.(?:jpg|jpeg|png|webp)$/i.test(path);
}

export function useMediaPreview(path: string) {
  const { mode, supabase, workspace, selection } = useStore();
  const [resolved, setResolved] = useState({
    key: "",
    url: "",
    mime: "",
    error: "",
  });
  const [retryToken, setRetryToken] = useState(0);
  const needsPrivateDownload = !!path && !path.startsWith("data:") && !isDemoPhoto(path) && mode === "supabase";
  const userId = workspace.authUser?.id ?? "";
  const scope =
    userId && selection.companyId && selection.projectId
      ? `${userId}:${selection.companyId}:${selection.projectId}`
      : "";
  const requestKey = `${scope}:${path}:${retryToken}`;

  useEffect(() => {
    let active = true;
    let objectUrl = "";
    if (!needsPrivateDownload || !scope) return;
    void downloadPrivateMedia(supabase, path)
      .then((blob) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        const mime = blob.type === "" || blob.type === "application/octet-stream"
          ? isPrivateMediaPath(path) ? "image/jpeg" : blob.type : blob.type;
        setResolved({ key: requestKey, url: objectUrl, mime, error: "" });
      })
      .catch(() => {
        if (active)
          setResolved({
            key: requestKey,
            url: "",
            mime: "",
            error: "This private photo could not be loaded.",
          });
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [needsPrivateDownload, path, requestKey, scope, supabase]);

  if (!needsPrivateDownload)
    return { url: path, mime: path.match(/^data:([^;,]+)/)?.[1] ?? (isDemoPhoto(path) ? `image/${path.split(".").at(-1)?.replace("jpg", "jpeg")}` : ""), loading: false, error: "", retry: () => undefined };
  return {
    url: scope && resolved.key === requestKey ? resolved.url : "",
    mime: scope && resolved.key === requestKey ? resolved.mime : "",
    loading: Boolean(scope && resolved.key !== requestKey),
    error: scope && resolved.key === requestKey ? resolved.error : "",
    retry: () => setRetryToken((value) => value + 1),
  };
}

export function MediaReadError({ onRetry }: { onRetry: () => void }) {
  return (
    <span className="field-error" role="alert">
      This private photo could not be loaded.{" "}
      <button type="button" className="btn btn-ghost" onClick={onRetry}>
        Retry photo
      </button>
    </span>
  );
}

export function CloudMediaImage({
  path,
  alt,
  className,
}: {
  path: string;
  alt: string;
  className?: string;
}) {
  const preview = useMediaPreview(path);
  const [failedUrl, setFailedUrl] = useState("");
  const retry = () => {
    setFailedUrl("");
    preview.retry();
  };
  if (preview.error || (!!preview.url && failedUrl === preview.url))
    return <MediaReadError onRetry={retry} />;
  return preview.url ? (
    <img
      className={className}
      src={preview.url}
      alt={alt}
      onError={() => setFailedUrl(preview.url)}
    />
  ) : (
    <span className="hint" role="status">
      Loading private photo…
    </span>
  );
}
