import { describe, expect, it } from 'vitest';

// test/unit/electron/secretCompare.test.ts

const {
    secretsEqual,
    bearerFromAuthorization,
    cookieValue,
    httpOnlyCookie,
} = require('../../../electron/secretCompare.cjs') as {
    secretsEqual: (left: unknown, right: unknown) => boolean;
    bearerFromAuthorization: (header: unknown) => string | null;
    cookieValue: (header: unknown, name: string) => string | null;
    httpOnlyCookie: (name: string, value: string) => string;
};

describe('local token comparison', () => {
    it('matches equal tokens and rejects a different length without throwing', () => {
        expect(secretsEqual('abcdefghijklmnop', 'abcdefghijklmnop')).toBe(true);
        expect(secretsEqual('abcdefghijklmnop', 'abcdefghijklmnoX')).toBe(false);
        expect(secretsEqual('short', 'abcdefghijklmnop')).toBe(false);
        expect(secretsEqual(null, 'abcdefghijklmnop')).toBe(false);
    });

    it('reads a bearer token and an HttpOnly cookie', () => {
        expect(bearerFromAuthorization('Bearer secret-token')).toBe('secret-token');
        expect(bearerFromAuthorization('Basic secret-token')).toBeNull();
        expect(cookieValue('other=1; folia_obs_token=abc%2Fdef; extra=2', 'folia_obs_token')).toBe('abc/def');
        expect(httpOnlyCookie('folia_obs_token', 'a/b')).toContain('folia_obs_token=a%2Fb');
        expect(httpOnlyCookie('folia_obs_token', 'a/b')).toContain('HttpOnly');
    });
});
