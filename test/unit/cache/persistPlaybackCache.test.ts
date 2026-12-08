import { beforeEach, describe, expect, it, vi } from 'vitest';
import { persistPlaybackCache } from '@/components/app/playback/persistPlaybackCache';
import { saveToCache } from '@/services/db';
import type { SongResult } from '@/types';

// test/unit/cache/persistPlaybackCache.test.ts

vi.mock('@/services/db', () => ({
    saveToCache: vi.fn(),
}));

const song = (id: number, name: string, patch: Partial<SongResult> = {}): SongResult => ({
    id,
    name,
    artists: [],
    album: { id: 1, name: 'Album' },
    durationMs: 1000,
    ...patch,
});

describe('persistPlaybackCache', () => {
    beforeEach(() => {
        vi.mocked(saveToCache).mockReset();
        vi.mocked(saveToCache).mockResolvedValue(undefined);
    });

    it('persists a mixed-source queue without discarding local or Navidrome entries', async () => {
        const netease = song(1, 'NetEase');
        const local = song(-1, 'Local', {
            isLocal: true,
            localRef: { songId: 'local-1' },
        } as Partial<SongResult>);
        const navidrome = song(-1, 'Navidrome', {
            isNavidrome: true,
            navidromeData: {
                id: 'navi-1',
                streamUrl: 'https://example.com/navi-1',
                albumId: 'album-1',
                artistId: 'artist-1',
                path: 'navi-1.flac',
                suffix: 'flac',
            },
        } as Partial<SongResult>);

        await persistPlaybackCache(local, [netease, local, navidrome]);

        expect(saveToCache).toHaveBeenCalledWith('last_queue', [
            expect.objectContaining(netease),
            expect.objectContaining({
                isLocal: true,
                localRef: { songId: 'local-1' },
            }),
            expect.objectContaining(navidrome),
        ]);
    });

    it('drops Subsonic auth query params from a saved Navidrome queue', async () => {
        const streamUrl = 'https://navidrome.test/rest/stream?u=folio&t=token&s=salt&id=song-1&format=raw';
        const coverUrl = 'https://navidrome.test/rest/getCoverArt?u=folio&t=token&s=salt&id=cover-1&size=600';
        const navidrome = song(-2, 'Navidrome', {
            isNavidrome: true,
            album: { id: 0, name: 'Album', coverUrl },
            navidromeData: {
                id: 'song-1',
                streamUrl,
                coverArtUrl: coverUrl,
                albumId: 'album-1',
                artistId: 'artist-1',
                path: 'song-1.flac',
                suffix: 'flac',
            },
        } as Partial<SongResult>);

        await persistPlaybackCache(navidrome, [navidrome]);

        const saved = vi.mocked(saveToCache).mock.calls.find(([key]) => key === 'last_queue')?.[1] as SongResult[];
        const stored = saved[0] as SongResult & { navidromeData: { streamUrl: string; coverArtUrl: string } };
        const stream = new URL(stored.navidromeData.streamUrl);
        const cover = new URL(stored.navidromeData.coverArtUrl);
        expect(stream.searchParams.has('u')).toBe(false);
        expect(stream.searchParams.has('t')).toBe(false);
        expect(stream.searchParams.has('s')).toBe(false);
        expect(stream.searchParams.get('id')).toBe('song-1');
        expect(stream.searchParams.get('format')).toBe('raw');
        expect(cover.searchParams.has('t')).toBe(false);
        expect(cover.searchParams.get('id')).toBe('cover-1');
        expect(cover.searchParams.get('size')).toBe('600');
        expect(new URL(stored.album.coverUrl || '').searchParams.has('u')).toBe(false);
    });
});
