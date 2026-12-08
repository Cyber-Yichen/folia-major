// src/types/lyricApi.ts
// Renderer-facing status contract for the desktop-local lyrics endpoint.

export interface LyricApiStatus {
    enabled: boolean;
    running: boolean;
    port: number;
    url: string | null;
    /** True when a token is set. Empty means any local program can read the lyrics. */
    authRequired: boolean;
    error: string | null;
}
