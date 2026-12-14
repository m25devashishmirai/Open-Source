/**
 * Centralized feature flags for Pulse.
 * Set NEXT_PUBLIC_ENABLE_HISTORY=true to enable Historical Responsiveness UI & polling.
 */
export const ENABLE_HISTORY = process.env.NEXT_PUBLIC_ENABLE_HISTORY === "true";
