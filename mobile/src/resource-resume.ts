type AppLifecycle = {
  currentState: string | null;
  addEventListener: (event: "change", listener: (state: string) => void) => { remove: () => void };
};

/** Recheck enabled reads after a real background/resume, not a picker or keyboard transition. */
export function onResourceResume(app: AppLifecycle, refresh: () => void) {
  let backgrounded = app.currentState === "background";
  const listener = app.addEventListener("change", state => {
    if (state === "background") backgrounded = true;
    if (state === "active" && backgrounded) {
      backgrounded = false;
      refresh();
    }
  });
  return () => listener.remove();
}
