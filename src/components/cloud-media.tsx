"use client";

import { useEffect, useState } from "react";
import { signedMediaUrl } from "@/lib/supabase/media";
import { useStore } from "./store";

export function useMediaPreview(path: string) {
  const { mode, supabase } = useStore();
  const [resolved, setResolved] = useState({
    path: "",
    url: "",
    error: "",
  });
  const [retryToken, setRetryToken] = useState(0);
  const needsSignedUrl =
    !!path && !path.startsWith("data:image/") && mode === "supabase";

  useEffect(() => {
    let active = true;
    if (!needsSignedUrl) return;
    void signedMediaUrl(supabase, path)
      .then((next) => {
        if (active) setResolved({ path, url: next, error: "" });
      })
      .catch(() => {
        if (active)
          setResolved({
            path,
            url: "",
            error: "This private photo could not be loaded.",
          });
      });
    return () => {
      active = false;
    };
  }, [needsSignedUrl, path, retryToken, supabase]);

  if (!needsSignedUrl)
    return { url: path, error: "", retry: () => undefined };
  return {
    url: resolved.path === path ? resolved.url : "",
    error: resolved.path === path ? resolved.error : "",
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
