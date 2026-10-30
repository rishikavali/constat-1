export type MotionPlaybackState = "playing" | "paused" | "reduced-motion";

type VisibilitySource = Pick<Document, "hidden" | "addEventListener" | "removeEventListener">;
type MotionMediaSource = Pick<MediaQueryList, "matches" | "addEventListener" | "removeEventListener">;

export function observeMotionEnvironment(
  documentSource: VisibilitySource,
  mediaSource: MotionMediaSource,
  onChange: (state: { pageVisible: boolean; reducedMotion: boolean }) => void,
) {
  const sync = () => onChange({ pageVisible: !documentSource.hidden, reducedMotion: mediaSource.matches });
  documentSource.addEventListener("visibilitychange", sync);
  mediaSource.addEventListener("change", sync);
  sync();
  return () => {
    documentSource.removeEventListener("visibilitychange", sync);
    mediaSource.removeEventListener("change", sync);
  };
}

export function motionPlaybackState({ requested, reducedMotion, inView, pageVisible }: {
  requested: boolean;
  reducedMotion: boolean;
  inView: boolean;
  pageVisible: boolean;
}): MotionPlaybackState {
  if (reducedMotion) return "reduced-motion";
  return requested && inView && pageVisible ? "playing" : "paused";
}
