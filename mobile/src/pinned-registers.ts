import { useEffect, useRef, useState } from "react";
import { CryptoDigestAlgorithm, digestStringAsync } from "expo-crypto";
import { apiUrl, local } from "./client";

const emptyPins: string[] = [];

export function usePinnedRegisters(enabled: boolean, accountId: string, siteId?: string) {
  const [stored, setStored] = useState<{ key: string; ids: string[] }>();
  const [writing, setWriting] = useState(false);
  const writeInProgress = useRef(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!enabled || !siteId || stored) return;
    let active = true;
    void (async () => {
      const digest = await digestStringAsync(CryptoDigestAlgorithm.SHA256, JSON.stringify([apiUrl, accountId, siteId]));
      const key = "constat-field.register-pins." + digest;
      const raw = await local.get(key);
      const value: unknown = raw ? JSON.parse(raw) : [];
      const ids = Array.isArray(value) ? [...new Set(value.filter((id): id is string => typeof id === "string"))] : [];
      if (active) setStored({ key, ids });
    })().catch(() => { if (active) setError("Couldn't load pins on this device."); });
    return () => { active = false; };
  }, [accountId, enabled, siteId, stored]);

  async function toggle(id: string) {
    if (!stored || writeInProgress.current) return false;
    const ids = stored.ids.includes(id) ? stored.ids.filter(pin => pin !== id) : [...stored.ids, id];
    writeInProgress.current = true;
    setWriting(true);
    setError("");
    setStored({ ...stored, ids });
    try {
      await local.set(stored.key, JSON.stringify(ids));
      return true;
    } catch {
      setStored(stored);
      setError("Couldn't save pins on this device.");
      return false;
    } finally { writeInProgress.current = false; setWriting(false); }
  }

  return { ids: stored?.ids ?? emptyPins, disabled: !stored || writing, error, toggle };
}
