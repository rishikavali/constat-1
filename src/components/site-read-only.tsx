"use client";
import { createContext } from "react";
// The live access gate may observe completion before the workspace refreshes.
export const SiteReadOnlyContext = createContext(false);

// A shortcut to another register must respect site locks independently of the current register's grant.
export const SiteWritesAllowedContext = createContext(false);
