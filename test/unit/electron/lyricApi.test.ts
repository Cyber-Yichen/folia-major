import net from 'node:net';
import http from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';

// test/unit/electron/lyricApi.test.ts
// Verifies the public lyric shape and unauthenticated loopback HTTP contract.

const { createLyricApi, sanitizeLyricData } = require('../../../electron/lyricApi.cjs') as {
    createLyricApi: (options: Record<string, unknown>) => {
        buildStatus: () => { running: boolean };
        publishLyricData: (lyrics: unknown, offset?: number, clipStartMs?: number) => boolean;
        setEnabled: (enabled: boolean) => Promise<{ enabled: boolean; running: boolean; url: string | null; authRequired: boolean }>;
        setToken: (token: string) => { authRequired: boolean };
        stop: () => Promise<unknown>;
    };
    sanitizeLyricData: (lyrics: unknown, offset?: number, clipStartMs?: number) => unknown;
};

const activeApis: Array<{ stop: () => Promise<unknown> }> = [];

afterEach(async () => {
    await Promise.all(activeApis.splice(0).map(api => api.stop()));
});

const getFreePort = () => new Promise<number>((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, '127.0.0.1', () => {
        const address = server.address();
        if (!address || typeof address === 'string') {
            reject(new Error('Failed to resolve a free port.'));
            return;
        }
        server.close(error => error ? reject(error) : resolve(address.port));
    });
    server.on('error', reject);
});

const createStore = () => {
    const values = new Map<string, unknown>();
    return {
        get: (key: string) => values.get(key),
        set: (key: string, value: unknown) => values.set(key, value),
    };
};

const getJson = (url: string, headers: Record<string, string> = {}) => new Promise<{ status: number; body: unknown; headers: http.IncomingHttpHeaders }>((resolve, reject) => {
    const target = new URL(url);
    const request = http.request({
        hostname: target.hostname,
        port: target.port,
        path: `${target.pathname}${target.search}`,
        headers,
    }, response => {
        let body = '';
        response.setEncoding('utf8');
        response.on('data', chunk => { body += chunk; });
        response.on('end', () => resolve({
            status: response.statusCode ?? 0,
            body: body ? JSON.parse(body) : null,
            headers: response.headers,
        }));
    });
    request.on('error', reject);
    request.end();
});

describe('desktop lyric API', () => {
    it('removes renderer-only fields and renames the public fields', () => {
        expect(sanitizeLyricData({
            title: 'Song',
            artist: 'Artist',
            isWordByWord: true,
            ttml: { timingMode: 'Word', agents: { v1: { id: 'v1' } } },
            lines: [{
                id: 'line-1',
                fullText: 'Hello',
                startTime: 1,
                endTime: 2,
                renderHints: { fastReveal: true },
                translation: '你好',
                words: [{ text: 'Hello', startTime: 1, endTime: 2, syllables: [{ text: 'Hel' }] }],
            }],
        })).toEqual({
            title: 'Song',
            artist: 'Artist',
            wordByWord: true,
            offset: 0,
            clipStartMs: 0,
            lines: [{
                text: 'Hello',
                startTime: 1,
                endTime: 2,
                translation: '你好',
                words: [{ text: 'Hello', startTime: 1, endTime: 2 }],
            }],
        });
    });

    it('serves the latest snapshot without authentication and returns null before publication', async () => {
        const port = await getFreePort();
        const api = createLyricApi({
            store: createStore(),
            getMainWindow: () => null,
            enabledSettingKey: 'TEST_LYRIC_API_ENABLED',
            port,
        });
        activeApis.push(api);

        const status = await api.setEnabled(true);
        expect(status).toMatchObject({ enabled: true, running: true, authRequired: false });
        expect((await getJson(`${status.url}`)).body).toBeNull();

        api.publishLyricData({
            lines: [{ fullText: 'Line', startTime: 0, endTime: 1, words: [] }],
        }, -250);
        const response = await getJson(`${status.url}`);
        expect(response.headers['access-control-allow-origin']).toBe('*');
        expect(response.body).toEqual({
            offset: -250,
            clipStartMs: 0,
            lines: [{ text: 'Line', startTime: 0, endTime: 1, words: [] }],
            wordByWord: false,
        });
    });

    it('adds where a preview clip starts without changing what offset means', async () => {
        const port = await getFreePort();
        const api = createLyricApi({
            store: createStore(),
            getMainWindow: () => null,
            enabledSettingKey: 'TEST_LYRIC_API_ENABLED',
            port,
        });
        activeApis.push(api);
        const status = await api.setEnabled(true);
        const lyrics = { lines: [{ fullText: 'Line', startTime: 70.5, endTime: 74.8, words: [] }] };

        api.publishLyricData(lyrics, -250, 64319);
        expect((await getJson(`${status.url}`)).body).toMatchObject({ offset: -250, clipStartMs: 64319 });

        // The same lyrics moved on to the whole song: published again with no clip start.
        api.publishLyricData(lyrics, -250, 0);
        expect((await getJson(`${status.url}`)).body).toMatchObject({ offset: -250, clipStartMs: 0 });
    });

    it('requires a token once one is set, and still allows an empty token', async () => {
        const port = await getFreePort();
        const api = createLyricApi({
            store: createStore(),
            getMainWindow: () => null,
            enabledSettingKey: 'TEST_LYRIC_API_ENABLED',
            tokenSettingKey: 'TEST_LYRIC_API_TOKEN',
            port,
        });
        activeApis.push(api);
        const status = await api.setEnabled(true);
        api.publishLyricData({ lines: [{ fullText: 'Line', startTime: 0, endTime: 1, words: [] }] });

        expect(() => api.setToken('too-short')).toThrow(/16 characters/);
        expect((await getJson(status.url!)).status).toBe(200);

        const token = '0123456789abcdef';
        expect(api.setToken(token)).toMatchObject({ authRequired: true });
        expect((await getJson(status.url!)).status).toBe(401);
        expect((await getJson(status.url!, { Authorization: `Bearer ${token}` })).status).toBe(200);
        expect((await getJson(`${status.url}?token=${token}`)).status).toBe(200);
        expect((await getJson(status.url!, { Authorization: 'Bearer wrong-token-value' })).status).toBe(401);

        expect(api.setToken('')).toMatchObject({ authRequired: false });
        expect((await getJson(status.url!)).status).toBe(200);
    });

    it('publishes 0 for a clip start that is missing, negative or not a number', () => {
        const lyrics = { lines: [] };
        for (const clipStartMs of [undefined, -1, Number.NaN, Number.POSITIVE_INFINITY, '64319' as unknown as number]) {
            expect(sanitizeLyricData(lyrics, 0, clipStartMs)).toMatchObject({ clipStartMs: 0 });
        }
    });
});
