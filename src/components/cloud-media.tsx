"use client";

import { useEffect, useState } from "react";
import { downloadPrivateMedia, isEmbeddedPhoto } from "@/lib/supabase/media";
import { useStore } from "./store";

export function useMediaPreview(path: string) {
  const { mode, supabase, workspace, selection } = useStore();
  const [resolved, setResolved] = useState({
    key: "",
    url: "",
    error: "",
  });
  const [retryToken, setRetryToken] = useState(0);
  const needsPrivateDownload = !!path && !isEmbeddedPhoto(path) && mode === "supabase";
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
        setResolved({ key: requestKey, url: objectUrl, error: "" });
      })
      .catch(() => {
        if (active)
          setResolved({
            key: requestKey,
            url: "",
            error: "This private photo could not be loaded.",
          });
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [needsPrivateDownload, path, requestKey, scope, supabase]);

  if (!needsPrivateDownload)
    return { url: path, error: "", retry: () => undefined };
  return {
    url: scope && resolved.key === requestKey ? resolved.url : "",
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
