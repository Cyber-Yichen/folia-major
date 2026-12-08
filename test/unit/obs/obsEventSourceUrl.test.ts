import { describe, expect, it } from 'vitest';
import { buildObsEventSourceUrl } from '../../../src/utils/obsBrowserSource';

// test/unit/obs/obsEventSourceUrl.test.ts

describe('OBS event source URL', () => {
    it('omits the token on the packaged same-origin page', () => {
        const url = buildObsEventSourceUrl('?obs=1&token=secret', 'http://127.0.0.1:9863');
        expect(url).toBe('http://127.0.0.1:9863/obs/events');
    });

    it('keeps the token when the dev page is on another origin', () => {
        const url = buildObsEventSourceUrl('?obs=1&token=secret&obsPort=9863', 'http://localhost:3000');
        expect(url).toBe('http://127.0.0.1:9863/obs/events?token=secret');
    });
});
