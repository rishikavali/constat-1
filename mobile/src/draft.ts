import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Alert } from "react-native";
import { errorMessage, RequestError } from "./client";
import type { LocalDraft } from "./draft-model";
import type { DraftStorage } from "./draft-storage";

export type DraftActions = { save: () => Promise<void>; discard: () => Promise<void> };
export type FormGuard = (dirty: boolean, busy: boolean, draft?: DraftActions) => void;

export function useLocalDraft<T extends LocalDraft>(store: DraftStorage, draft: T | undefined, dirty: boolean) {
  const [storageWarning, setStorageWarning] = useState("");
  const [persisted, setPersisted] = useState<T>();
  const [pending, setPending] = useState<T["submitted"]>(draft?.submitted);
  const writing = useRef(false);
  const closed = useRef(false);
  const wasDirty = useRef(false);
  const key = draft?.key;

  useLayoutEffect(() => {
    if (!draft || closed.current || writing.current) return;
    if (dirty || pending) {
      wasDirty.current = true;
      store.stage({ ...draft, submitted: pending } as T, message => {
        setStorageWarning(message);
        setPersisted(message ? undefined : draft);
      });
    } else if (wasDirty.current) {
      wasDirty.current = false;
      void store.remove(draft.key).then(() => setStorageWarning(""),
        () => setStorageWarning("The local draft couldn’t be cleared. Try again before leaving this form."));
    }
  }, [dirty, draft, pending, store]);

  const saveDraft = useCallback(async () => {
    if (!draft || closed.current || writing.current) throw new Error("This draft isn’t ready to save. Try again.");
    try {
      await store.persist({ ...draft, submitted: pending } as T);
      setStorageWarning("");
      setPersisted(draft);
    } catch (error) {
      setStorageWarning(errorMessage(error));
      setPersisted(undefined);
      throw error;
    }
  }, [draft, pending, store]);

  const discard = useCallback(async () => {
    if (!key) return;
    closed.current = true;
    try { await store.remove(key); }
    catch {
      closed.current = false;
      throw new Error("Couldn’t discard the local draft. Try again.");
    }
  }, [key, store]);

  function reset() {
    closed.current = false;
    wasDirty.current = false;
    setPending(undefined);
    setStorageWarning("");
    setPersisted(undefined);
  }

  async function commit<R>(attempt: T, before: () => Promise<R | undefined>, send: () => Promise<R>) {
    if (closed.current) throw new Error("This draft is being closed.");
    writing.current = true;
    try {
      const submitted = { ...attempt, submitted: attempt.submitted ?? pending } as T;
      try {
        await store.persist(submitted);
        setStorageWarning("");
      } catch (error) {
        setStorageWarning(errorMessage(error));
        throw error;
      }

      let sent = false;
      let result: R;
      try {
        const alreadySaved = await before();
        if (alreadySaved !== undefined) result = alreadySaved;
        else {
          sent = true;
          setPending(submitted.submitted);
          result = await send();
        }
      } catch (error) {
        const rejected = sent && error instanceof RequestError && [400, 403, 404, 409, 422, 428].includes(error.status);
        if (!sent && !pending || rejected) {
          setPending(undefined);
          try {
            if (dirty) await store.persist({ ...attempt, submitted: undefined } as T);
            else await store.remove(attempt.key);
          } catch (cause) { setStorageWarning(errorMessage(cause)); }
        }
        throw error;
      }
      try { await discard(); }
      catch {
        closed.current = true;
        Alert.alert("Entry saved", "ConStat saved the entry. The local draft couldn’t be cleared yet.");
      }
      return result;
    } finally {
      writing.current = false;
    }
  }

  const actions = useMemo(() => ({ save: saveDraft, discard }), [discard, saveDraft]);
  return { storageWarning, pending, savedLocally: dirty && !!draft && persisted === draft, actions, reset, commit };
}

export function useDraftSave(dirty: boolean, guard: FormGuard, preparing: boolean, draft: DraftActions) {
  const submitting = useRef(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<{ message: string; field?: string }>();
  useLayoutEffect(() => { guard(dirty, saving || preparing, draft); }, [dirty, guard, preparing, saving, draft]);
  useLayoutEffect(() => () => guard(false, false), [guard]);

  async function save(commit: () => Promise<void>) {
    if (submitting.current || preparing) return;
    submitting.current = true;
    guard(dirty, true, draft);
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
