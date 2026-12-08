import type { SubsonicResponse } from '../types/navidrome';

// Subsonic 请求的时限和失败分类。曲库列表靠抛出的错和空数组区分，不再把连不上或口令错误当成「没有专辑」。

/** 和飞牛等响应头的 12 秒同一档：NAS 关机或丢包时不再一直转圈。 */
export const SUBSONIC_REQUEST_TIMEOUT_MS = 12_000;

// Subsonic 把口令错、token 不被接受、没有权限都记在 40–44 和 50。
const AUTH_ERROR_CODES = new Set([40, 41, 42, 43, 44, 50]);

export type NavidromeRequestKind = 'network' | 'auth' | 'http' | 'subsonic';

export type NavidromeLibraryLoadError = 'auth' | 'network' | 'unavailable';

export class NavidromeRequestError extends Error {
    readonly kind: NavidromeRequestKind;
    readonly code?: number;

    constructor(kind: NavidromeRequestKind, message: string, code?: number) {
        super(code === undefined ? message : `${message} (${code})`);
        this.name = 'NavidromeRequestError';
        this.kind = kind;
        this.code = code;
    }
}

export const isNavidromeAuthOrNetworkError = (error: unknown): error is NavidromeRequestError => (
    error instanceof NavidromeRequestError && (error.kind === 'auth' || error.kind === 'network')
);

export const navidromeLibraryLoadError = (error: unknown): NavidromeLibraryLoadError => {
    if (error instanceof NavidromeRequestError) {
        if (error.kind === 'auth') return 'auth';
        if (error.kind === 'network') return 'network';
    }
    return 'unavailable';
};

/** 超时和连不上都算网络失败。请求地址不写进这句话：地址上带着本次的 token。 */
export const navidromeFailure = (error: unknown): NavidromeRequestError => {
    if (error instanceof NavidromeRequestError) return error;
    const name = error instanceof Error ? error.name : '';
    if (name === 'TimeoutError' || name === 'AbortError') {
        return new NavidromeRequestError('network', 'Navidrome request timed out');
    }
    return new NavidromeRequestError('network', 'Navidrome request failed');
};

export const navidromeHttpError = (status: number): NavidromeRequestError => (
    status === 401 || status === 403
        ? new NavidromeRequestError('auth', 'Navidrome rejected the username or password', status)
        : new NavidromeRequestError('http', 'Navidrome request failed', status)
);

/** status 不是 ok 时的错。ok 返回 null，调用方照常用空列表表示服务器说没有。 */
export const subsonicStatusError = (response: SubsonicResponse<unknown>): NavidromeRequestError | null => {
    const body = response?.['subsonic-response'];
    if (!body || body.status === 'ok') return null;
    const code = body.error?.code;
    if (code !== undefined && AUTH_ERROR_CODES.has(code)) {
        return new NavidromeRequestError('auth', 'Navidrome rejected the username or password', code);
    }
    return new NavidromeRequestError('subsonic', body.error?.message || 'Navidrome request failed', code);
};
