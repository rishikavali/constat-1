import { useEffect, useRef, useState } from "react";
import { errorMessage, RequestError } from "./client";

export function useDraftSave(dirty: boolean, guard: (dirty: boolean, busy: boolean) => void, preparing = false) {
  const submitting = useRef(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<{ message: string; field?: string }>();
  useEffect(() => { guard(dirty, saving || preparing); }, [dirty, guard, preparing, saving]);
  useEffect(() => () => guard(false, false), [guard]);

  async function save(commit: () => Promise<void>) {
    if (submitting.current || preparing) return;
    submitting.current = true;
    guard(dirty, true);
    setSaving(true);
    setError(undefined);
    try {
      await commit();
    } catch (cause) {
      const field = cause instanceof RequestError ? cause.field ??
        (cause.message === "Choose a date within this site’s available history." ? "date" : undefined) : undefined;
      setError({ message: errorMessage(cause), field });
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }
  return { save, saving, error, setError };
}
