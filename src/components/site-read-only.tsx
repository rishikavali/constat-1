"use client";
import { createContext } from "react";
// The live access gate may observe completion before the workspace refreshes.
export const SiteReadOnlyContext = createContext(false);
