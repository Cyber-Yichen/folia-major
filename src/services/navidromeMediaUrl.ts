import type { SongResult } from '../types';
import type { NavidromeConfig } from '../types/navidrome';
import { resolveNavidromePlaybackCarrier } from '../utils/appPlaybackGuards';
import { getNavidromeConfig, navidromeApi } from './navidromeService';

// 队列和上次播放会整首存进缓存。Subsonic 的流地址和封面地址带 u/t/s，写进去就留下口令。
// 写入时去掉这三项；恢复时按当前配置重新拼。真正开播仍由 getStreamUrl 现拼，不靠缓存里的那份地址。

const AUTH_KEYS = ['u', 't', 's'] as const;

export const stripSubsonicAuthParams = (value: string): string => {
    try {
        const url = new URL(value);
        if (!url.pathname.includes('/rest/')) return value;
        let changed = false;
        for (const key of AUTH_KEYS) {
            if (!url.searchParams.has(key)) continue;
            url.searchParams.delete(key);
            changed = true;
        }
        return changed ? url.toString() : value;
    } catch {
        return value;
    }
};

const streamFormatOf = (value: unknown): string | undefined => {
    if (typeof value !== 'string') return undefined;
    try {
        const url = new URL(value);
        if (!url.pathname.includes('/rest/stream')) return undefined;
        return url.searchParams.get('format') || undefined;
    } catch {
        return undefined;
    }
};

const coverRequestOf = (value: unknown): { id: string; size?: number } | null => {
    if (typeof value !== 'string') return null;
    try {
        const url = new URL(value);
        if (!url.pathname.includes('getCoverArt')) return null;
        const id = url.searchParams.get('id');
        if (!id) return null;
        const size = Number(url.searchParams.get('size'));
        return { id, size: Number.isFinite(size) && size > 0 ? size : undefined };
    } catch {
        return null;
    }
};

type NavidromeUrlRecord = {
    isNavidrome?: boolean;
    id?: unknown;
    streamUrl?: unknown;
    coverArtUrl?: unknown;
    album?: SongResult['album'];
    navidromeData?: unknown;
};

const stripSong = (song: SongResult): SongResult => {
    const raw = (song as SongResult & { navidromeData?: unknown }).navidromeData;
    let navidromeData: unknown = raw;
    if (raw && typeof raw === 'object') {
        const record = raw as NavidromeUrlRecord;
        if (record.isNavidrome === true) {
            navidromeData = stripSong(record as SongResult);
        } else {
            navidromeData = {
                ...record,
                ...(typeof record.streamUrl === 'string' ? { streamUrl: stripSubsonicAuthParams(record.streamUrl) } : {}),
                ...(typeof record.coverArtUrl === 'string' ? { coverArtUrl: stripSubsonicAuthParams(record.coverArtUrl) } : {}),
            };
        }
    }
    const album = song.album?.coverUrl
        ? { ...song.album, coverUrl: stripSubsonicAuthParams(song.album.coverUrl) }
        : song.album;
    return { ...song, album, navidromeData } as SongResult;
};

/** 只动 Navidrome 歌曲。别的来源原样返回。 */
export const omitSubsonicAuthFromSong = (song: SongResult): SongResult => (
    resolveNavidromePlaybackCarrier(song) ? stripSong(song) : song
);

const rebuildSong = (song: SongResult, config: NavidromeConfig): SongResult => {
    const raw = (song as SongResult & { navidromeData?: unknown }).navidromeData;
    let navidromeData: unknown = raw;
    if (raw && typeof raw === 'object') {
        const record = raw as NavidromeUrlRecord;
        if (record.isNavidrome === true) {
            navidromeData = rebuildSong(record as SongResult, config);
        } else if (typeof record.id === 'string') {
            const cover = coverRequestOf(record.coverArtUrl);
            navidromeData = {
                ...record,
                streamUrl: navidromeApi.getStreamUrl(config, record.id, streamFormatOf(record.streamUrl)),
                ...(cover ? { coverArtUrl: navidromeApi.getCoverArtUrl(config, cover.id, cover.size) } : {}),
            };
        }
    }
    const cover = coverRequestOf(song.album?.coverUrl);
    const album = cover
        ? { ...song.album, coverUrl: navidromeApi.getCoverArtUrl(config, cover.id, cover.size) }
        : song.album;
    return { ...song, album, navidromeData } as SongResult;
};

/**
 * 把缓存里去掉口令的地址按现在的服务器配置补回去，封面和转码回退才能接着用。
 * 没有配置，或服务器地址拼不成 URL 时，保持原样。
 */
export const refreshNavidromeSongMediaUrls = (song: SongResult): SongResult => {
    if (!resolveNavidromePlaybackCarrier(song)) return song;
    const config = getNavidromeConfig();
    if (!config) return song;
    try {
        return rebuildSong(song, config);
    } catch (error) {
        console.warn('[Navidrome] Could not refresh saved media URLs:', error);
        return song;
    }
};
