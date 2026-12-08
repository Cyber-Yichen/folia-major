import { describe, expect, it } from 'vitest';
import {
    DEFAULT_SYNC_HOST,
    MIN_SYNC_TOKEN_LENGTH,
    cookieValue,
    dashboardSetCookie,
    resolveCorsOrigin,
    resolveSyncHost,
    secretsEqual,
    syncTokenError,
} from '../../../sync-server/src/security';

// test/unit/sync/syncServerSecurity.test.ts

describe('sync server token and bind defaults', () => {
    it('requires a 32 character token and listens on loopback unless told otherwise', () => {
        expect(MIN_SYNC_TOKEN_LENGTH).toBe(32);
        expect(syncTokenError()).toContain('32');
        expect(resolveSyncHost(undefined)).toBe(DEFAULT_SYNC_HOST);
        expect(resolveSyncHost('  ')).toBe('127.0.0.1');
        expect(resolveSyncHost('0.0.0.0')).toBe('0.0.0.0');
    });

    it('compares the whole token, including a different length', () => {
        const token = '0123456789abcdef0123456789abcdef';
        expect(secretsEqual(token, token)).toBe(true);
        expect(secretsEqual(token, `${token}x`)).toBe(false);
        expect(secretsEqual(token, token.replace('a', 'b'))).toBe(false);
    });

    it('allows the desktop null origin and listed web origins, not every site', () => {
        expect(resolveCorsOrigin(undefined, undefined)).toBeNull();
        expect(resolveCorsOrigin('null', undefined)).toBe('null');
        expect(resolveCorsOrigin('https://evil.example', undefined)).toBeNull();
        expect(resolveCorsOrigin('https://folia.example', 'https://folia.example, https://other.example')).toBe('https://folia.example');
        expect(resolveCorsOrigin('https://evil.example', '*')).toBe('*');
    });

    it('keeps the dashboard token in an HttpOnly cookie', () => {
        const cookie = dashboardSetCookie('abc/def', true);
        expect(cookie).toContain('HttpOnly');
        expect(cookie).toContain('Secure');
        expect(cookieValue(cookie, 'folia_dashboard')).toBe('abc/def');
    });
});
