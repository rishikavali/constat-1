import { describe, expect, it } from "vitest";
import { motionPlaybackState, observeMotionEnvironment } from "@/lib/motion-playback";

const visible = { requested: true, reducedMotion: false, inView: true, pageVisible: true };

describe("decorative motion playback", () => {
  it("holds a static pose when reduced motion is requested, even while visible", () => {
    expect(motionPlaybackState({ ...visible, reducedMotion: true })).toBe("reduced-motion");
    expect(motionPlaybackState({ ...visible, reducedMotion: true, requested: false })).toBe("reduced-motion");
  });

  it("pauses in an inactive tab and resumes when it becomes visible", () => {
    expect(motionPlaybackState(visible)).toBe("playing");
    expect(motionPlaybackState({ ...visible, pageVisible: false })).toBe("paused");
    expect(motionPlaybackState(visible)).toBe("playing");
  });

  it("also pauses when offscreen or manually paused", () => {
    expect(motionPlaybackState({ ...visible, inView: false })).toBe("paused");
    expect(motionPlaybackState({ ...visible, requested: false })).toBe("paused");
  });

  it("reacts to simulated tab and reduced-motion changes and removes its listeners", () => {
    const documentEvents = new EventTarget();
    const mediaEvents = new EventTarget();
    let hidden = false;
    let matches = false;
    Object.defineProperty(documentEvents, "hidden", { get: () => hidden });
    Object.defineProperty(mediaEvents, "matches", { get: () => matches });
    const documentSource = documentEvents as Document;
    const mediaSource = mediaEvents as MediaQueryList;
    const states: string[] = [];
    const stop = observeMotionEnvironment(documentSource, mediaSource, ({ pageVisible, reducedMotion }) => {
      states.push(motionPlaybackState({ requested: true, inView: true, pageVisible, reducedMotion }));
    });

    hidden = true;
    documentEvents.dispatchEvent(new Event("visibilitychange"));
    hidden = false;
    documentEvents.dispatchEvent(new Event("visibilitychange"));
    matches = true;
    mediaEvents.dispatchEvent(new Event("change"));
    expect(states).toEqual(["playing", "paused", "playing", "reduced-motion"]);

    stop();
    documentEvents.dispatchEvent(new Event("visibilitychange"));
    mediaEvents.dispatchEvent(new Event("change"));
    expect(states).toHaveLength(4);
  });
});
