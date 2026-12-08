import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { omitSubsonicAuthFromSong, refreshNavidromeSongMediaUrls } from '@/services/navidromeMediaUrl';
import { NavidromeRequestError, SUBSONIC_REQUEST_TIMEOUT_MS } from '@/services/navidromeRequest';
import { clearStableUrlSaltCache, navidromeApi, saveNavidromeConfig } from '@/services/navidromeService';
import type { SongResult } from '@/types';
import type { NavidromeConfig } from '@/types/navidrome';

// test/unit/navidrome/navidromeService.test.ts
// Covers P0 Navidrome discovery and playback-report API wiring.

const config: NavidromeConfig = {
    serverUrl: 'https://navidrome.test',
    username: 'folio',
    passwordHash: 'secret',
};

const okResponse = (payload: unknown) => ({
    ok: true,
    json: async () => payload,
});

const subsonicOk = (payload: Record<string, unknown> = {}) => ({
    'subsonic-response': {
        status: 'ok',
        version: '1.16.1',
        type: 'navidrome',
        serverVersion: '0.58.0',
        openSubsonic: true,
        ...payload,
    },
});

const stubIncrementingCrypto = () => {
    let saltSeed = 0;
    vi.stubGlobal('crypto', {
        getRandomValues: (array: Uint8Array) => {
            saltSeed += 1;
            for (let index = 0; index < array.length; index += 1) {
                array[index] = (saltSeed >> ((index % 4) * 8)) & 0xff;
            }
            return array;
        },
    });
};

describe('navidromeService P0 endpoints', () => {
    beforeEach(() => {
        vi.stubGlobal('crypto', {
            getRandomValues: (array: Uint8Array) => {
                array.fill(1);
                return array;
            },
        });
    });

    afterEach(() => {
        clearStableUrlSaltCache();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('sends scrobble boolean and time parameters', async () => {
        const fetchMock = vi.fn(async () => okResponse(subsonicOk())) as any;
        vi.stubGlobal('fetch', fetchMock);

        const success = await navidromeApi.scrobble(config, 'song-1', {
            submission: false,
            time: 123456,
        });

        expect(success).toBe(true);
        const url = new URL(fetchMock.mock.calls[0][0]);
        expect(url.pathname).toBe('/rest/scrobble');
        expect(url.searchParams.get('id')).toBe('song-1');
        expect(url.searchParams.get('submission')).toBe('false');
        expect(url.searchParams.get('time')).toBe('123456');
    });

    it('serializes array and boolean parameters for playlist updates', async () => {
        const fetchMock = vi.fn(async () => okResponse(subsonicOk())) as any;
        vi.stubGlobal('fetch', fetchMock);

        const success = await navidromeApi.updatePlaylist(config, 'playlist-1', {
            public: false,
            songIdsToAdd: ['a', 'b'],
            songIndexesToRemove: [0, 2],
        });

        expect(success).toBe(true);
        const url = new URL(fetchMock.mock.calls[0][0]);
        expect(url.pathname).toBe('/rest/updatePlaylist');
        expect(url.searchParams.get('public')).toBe('false');
        expect(url.searchParams.getAll('songIdToAdd')).toEqual(['a', 'b']);
        expect(url.searchParams.getAll('songIndexToRemove')).toEqual(['0', '2']);
    });

    it('requests enhanced songLyrics so Navidrome returns word cue timing', async () => {
        const fetchMock = vi.fn(async () => okResponse(subsonicOk({
            lyricsList: {
                structuredLyrics: [{
                    line: [{ start: 1000, value: 'One' }],
                    cueLine: [{ index: 0, start: 1000, end: 1200, value: 'One', cue: [{ start: 1000, end: 1200, value: 'One' }] }],
                }],
            },
        }))) as any;
        vi.stubGlobal('fetch', fetchMock);

        const lyrics = await navidromeApi.getLyricsBySongId(config, 'song-1');

        const url = new URL(fetchMock.mock.calls[0][0]);
        expect(url.pathname).toBe('/rest/getLyricsBySongId');
        expect(url.searchParams.get('id')).toBe('song-1');
        expect(url.searchParams.get('enhanced')).toBe('true');
        expect(lyrics?.[0].cueLine?.[0].cue?.[0].start).toBe(1000);
    });

    it('returns enhanced-LRC text embedded in the legacy getLyrics value field', async () => {
        const enhancedLrc = '<00:00.000>恋<00:00.608>の<00:00.912>う<00:01.216>た';
        const fetchMock = vi.fn(async () => okResponse(subsonicOk({
            lyrics: { artist: 'Yunomi', title: '恋のうた', value: enhancedLrc },
        }))) as any;
        vi.stubGlobal('fetch', fetchMock);

        await expect(navidromeApi.getLyrics(config, 'Yunomi', '恋のうた')).resolves.toBe(enhancedLrc);
        expect(new URL(fetchMock.mock.calls[0][0]).pathname).toBe('/rest/getLyrics');
    });

    it('loads ReplayGain from the getSong OpenSubsonic payload', async () => {
        const fetchMock = vi.fn(async () => okResponse(subsonicOk({
            song: {
                id: 'song-1',
                replayGain: { trackGain: -7.2, albumGain: -6.4, trackPeak: 0.9, albumPeak: 0.95 },
            },
        }))) as any;
        vi.stubGlobal('fetch', fetchMock);

        const song = await navidromeApi.getSong(config, 'song-1');

        const url = new URL(fetchMock.mock.calls[0][0]);
        expect(url.pathname).toBe('/rest/getSong');
        expect(url.searchParams.get('id')).toBe('song-1');
        expect(song?.replayGain).toEqual({ trackGain: -7.2, albumGain: -6.4, trackPeak: 0.9, albumPeak: 0.95 });
    });

    it('keeps generated media URLs stable across repeated renders', () => {
        stubIncrementingCrypto();

        const stableConfig = { ...config, username: 'stable-media-url' };

        const firstCoverUrl = navidromeApi.getCoverArtUrl(stableConfig, 'cover-1', 600);
        const secondCoverUrl = navidromeApi.getCoverArtUrl(stableConfig, 'cover-1', 600);
        const otherCoverUrl = navidromeApi.getCoverArtUrl(stableConfig, 'cover-2', 600);
        const firstStreamUrl = navidromeApi.getStreamUrl(stableConfig, 'song-1');
        const secondStreamUrl = navidromeApi.getStreamUrl(stableConfig, 'song-1');

        expect(secondCoverUrl).toBe(firstCoverUrl);
        expect(secondStreamUrl).toBe(firstStreamUrl);
        expect(new URL(otherCoverUrl).searchParams.get('s')).not.toBe(new URL(firstCoverUrl).searchParams.get('s'));
    });

    it('clears stable media URL salts when config is saved', () => {
        stubIncrementingCrypto();
        vi.stubGlobal('localStorage', {
            getItem: vi.fn(() => null),
            setItem: vi.fn(),
            removeItem: vi.fn(),
        });

        const firstCoverUrl = navidromeApi.getCoverArtUrl(config, 'cover-1', 600);
        saveNavidromeConfig(config);
        const secondCoverUrl = navidromeApi.getCoverArtUrl(config, 'cover-1', 600);

        expect(new URL(secondCoverUrl).searchParams.get('s')).not.toBe(new URL(firstCoverUrl).searchParams.get('s'));
    });

    it('evicts old stable media URL salts after many unique media URLs', () => {
        stubIncrementingCrypto();
        const stableConfig = { ...config, username: 'bounded-media-url-cache' };

        const firstCoverUrl = navidromeApi.getCoverArtUrl(stableConfig, 'cover-0', 600);
        for (let index = 1; index <= 600; index += 1) {
            navidromeApi.getCoverArtUrl(stableConfig, `cover-${index}`, 600);
        }
        const refreshedCoverUrl = navidromeApi.getCoverArtUrl(stableConfig, 'cover-0', 600);

        expect(new URL(refreshedCoverUrl).searchParams.get('s')).not.toBe(new URL(firstCoverUrl).searchParams.get('s'));
    });

    it('builds a server profile even when extension discovery fails', async () => {
        const fetchMock = vi.fn(async (rawUrl: string) => {
            const url = new URL(rawUrl);
            const endpoint = url.pathname.replace('/rest/', '');

            if (endpoint === 'getOpenSubsonicExtensions') {
                return { ok: false, status: 404, json: async () => ({}) };
            }

            if (endpoint === 'getUser') {
                return okResponse(subsonicOk({ user: { username: 'folio', scrobblingEnabled: true } }));
            }

            if (endpoint === 'getMusicFolders') {
                return okResponse(subsonicOk({
                    musicFolders: {
                        musicFolder: [{ id: 'music', name: 'Music' }],
                    },
                }));
            }

            if (endpoint === 'getLicense') {
                return okResponse(subsonicOk({ license: { valid: true } }));
            }

            return okResponse(subsonicOk());
        }) as any;
        vi.stubGlobal('fetch', fetchMock);

        const profile = await navidromeApi.getServerProfile(config);

        expect(profile.serverVersion).toBe('0.58.0');
        expect(profile.user?.username).toBe('folio');
        expect(profile.musicFolders).toEqual([{ id: 'music', name: 'Music' }]);
        expect(profile.license?.valid).toBe(true);
        expect(profile.openSubsonicExtensions).toEqual([]);
        expect(profile.capabilities.supportsFormPost).toBe(false);
    });

    const authFailed = () => okResponse({
        'subsonic-response': {
            status: 'failed',
            version: '1.16.1',
            type: 'navidrome',
            serverVersion: '0.58.0',
            openSubsonic: true,
            error: { code: 40, message: 'Wrong username or password' },
        },
    });

    it('arms a Subsonic request with the library timeout and reports that abort as a network failure', async () => {
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
        const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => {
            const controller = new AbortController();
            controller.abort(new DOMException('The operation was aborted due to timeout', 'TimeoutError'));
            return controller.signal;
        });
        try {
            vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
                if (init?.signal?.aborted) {
                    throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
                }
                return okResponse(subsonicOk({ albumList2: { album: [] } }));
            }));
            await expect(navidromeApi.getAlbumList2(config, 'newest', 1)).rejects.toMatchObject({
                name: 'NavidromeRequestError',
                kind: 'network',
                message: 'Navidrome request timed out',
            });
            expect(timeout).toHaveBeenCalledWith(SUBSONIC_REQUEST_TIMEOUT_MS);
        } finally {
            timeout.mockRestore();
            logged.mockRestore();
        }
    });

    it('throws auth and network failures from library lists and keeps a real empty list', async () => {
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
        vi.stubGlobal('fetch', vi.fn(async () => authFailed()));
        await expect(navidromeApi.getAlbumList2(config, 'newest', 1)).rejects.toMatchObject({ kind: 'auth', code: 40 });
        await expect(navidromeApi.search(config, 'query')).rejects.toBeInstanceOf(NavidromeRequestError);

        vi.stubGlobal('fetch', vi.fn(async () => {
            throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
        }));
        await expect(navidromeApi.getArtists(config)).rejects.toMatchObject({ kind: 'network' });

        vi.stubGlobal('fetch', vi.fn(async () => okResponse(subsonicOk({ albumList2: {} }))));
        await expect(navidromeApi.getAlbumList2(config, 'alphabeticalByName', 10)).resolves.toEqual([]);
        logged.mockRestore();
    });

    it('reports a refused album as missing and an auth failure as an error', async () => {
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
        vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) })));
        await expect(navidromeApi.getAlbum(config, 'album-1')).resolves.toBeNull();

        vi.stubGlobal('fetch', vi.fn(async () => authFailed()));
        await expect(navidromeApi.getAlbum(config, 'album-1')).rejects.toMatchObject({ kind: 'auth', code: 40 });
        await expect(navidromeApi.ping(config)).resolves.toBe(false);
        logged.mockRestore();
    });

    it('does not block playback metadata when getSong cannot be reached', async () => {
        const logged = vi.spyOn(console, 'warn').mockImplementation(() => {});
        vi.stubGlobal('fetch', vi.fn(async () => {
            throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
        }));
        await expect(navidromeApi.getSong(config, 'song-1')).resolves.toBeNull();
        logged.mockRestore();
    });

    it('keeps optional extension discovery quiet on HTTP 404', async () => {
        const logged = vi.spyOn(console, 'warn').mockImplementation(() => {});
        vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404, json: async () => ({}) })));
        await expect(navidromeApi.getOpenSubsonicExtensions(config)).resolves.toEqual([]);
        logged.mockRestore();
    });

    it('strips saved stream credentials and rebuilds them from the current config', () => {
        const streamUrl = 'https://navidrome.test/rest/stream?u=folio&t=token&s=salt&id=song-1&format=raw';
        const coverUrl = 'https://navidrome.test/rest/getCoverArt?u=folio&t=token&s=salt&id=cover-1&size=600';
        const carrier = {
            id: -1,
            name: 'Song',
            artists: [],
            album: { id: 0, name: 'Album', coverUrl },
            durationMs: 1000,
            isNavidrome: true,
            navidromeData: {
                id: 'song-1',
                streamUrl,
                coverArtUrl: coverUrl,
                albumId: 'album-1',
                artistId: 'artist-1',
                path: 'song-1.flac',
                suffix: 'flac',
            },
        } as unknown as SongResult;
        const queued = { ...carrier, navidromeData: carrier } as SongResult;

        const stored = omitSubsonicAuthFromSong(queued) as SongResult & {
            navidromeData: SongResult & { navidromeData: { streamUrl: string; coverArtUrl: string } };
        };
        const storedStream = new URL(stored.navidromeData.navidromeData.streamUrl);
        expect(storedStream.searchParams.has('u')).toBe(false);
        expect(storedStream.searchParams.has('t')).toBe(false);
        expect(storedStream.searchParams.has('s')).toBe(false);
        expect(storedStream.searchParams.get('id')).toBe('song-1');
        expect(storedStream.searchParams.get('format')).toBe('raw');
        expect(stored.navidromeData.navidromeData.streamUrl.includes('secret')).toBe(false);

        vi.stubGlobal('localStorage', {
            getItem: (key: string) => (key === 'navidrome_config' ? JSON.stringify(config) : null),
            setItem: vi.fn(),
            removeItem: vi.fn(),
        });
        const restored = refreshNavidromeSongMediaUrls(stored) as SongResult & {
            album: { coverUrl: string };
            navidromeData: SongResult & { navidromeData: { streamUrl: string; coverArtUrl: string } };
        };
        const restoredStream = new URL(restored.navidromeData.navidromeData.streamUrl);
        const restoredCover = new URL(restored.album.coverUrl);
        expect(restoredStream.searchParams.get('u')).toBe('folio');
        expect(restoredStream.searchParams.get('t')).toBeTruthy();
        expect(restoredStream.searchParams.get('s')).toBeTruthy();
        expect(restoredStream.searchParams.get('id')).toBe('song-1');
        expect(restoredStream.searchParams.get('format')).toBe('raw');
        expect(restoredCover.searchParams.get('id')).toBe('cover-1');
        expect(restoredCover.searchParams.get('size')).toBe('600');
        expect(restoredStream.toString().includes('secret')).toBe(false);
        expect(restoredCover.searchParams.get('t')).toBeTruthy();
    });
});
