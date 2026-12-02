// Deno exposes a web-compatible global window inside an Edge worker.
if (typeof window !== "undefined" && !("Deno" in globalThis)) throw new Error("This module is server-only.");
