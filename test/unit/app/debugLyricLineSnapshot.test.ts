import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PlayerState, type DualTheme, type Line, type LyricData } from '@/types';
import {
    applyDebugLyricLineSnapshot,
    buildDebugLyricLineSnapshot,
    buildDebugSnapshot,
} from '@/components/app/presentation/buildDebugSnapshot';

// test/unit/app/debugLyricLineSnapshot.test.ts
// Line fields used to be read inside App, so every lyric line re-rendered the root. The overlay
// now owns that read; these tests pin the line snapshot and that App no longer subscribes.

const ROOT = path.resolve(__dirname, '../../..');

const stripComments = (source: string) => source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');

const line = (text: string, startTime: number, endTime: number): Line => ({
    fullText: text,
    startTime,
    endTime,
    translation: `${text} tr`,
    words: [{ text, startTime, endTime }],
});

const lyrics: LyricData = {
    lines: [line('one', 0, 1), line('two', 2, 3)],
};

describe('debug lyric line snapshot', () => {
    it('names the active line and the line after it', () => {
        const view = buildDebugLyricLineSnapshot({ lyrics, currentLineIndex: 0, currentTimeValue: 0.4 });

        expect(view.currentLineIndex).toBe(0);
        expect(view.activeLine).toMatchObject({ text: 'one', translation: 'one tr', wordCount: 1, startTime: 0, endTime: 1 });
        expect(view.nextLine?.text).toBe('two');
        expect(view.rawActiveLine?.words).toEqual([{ text: 'one', startTime: 0, endTime: 1 }]);
        expect(view.rawNextLine?.fullText).toBe('two');
    });

    it('keeps a gap at -1 and chooses the next line by start time', () => {
        const between = buildDebugLyricLineSnapshot({ lyrics, currentLineIndex: -1, currentTimeValue: 1.5 });
        const before = buildDebugLyricLineSnapshot({ lyrics, currentLineIndex: -1, currentTimeValue: -0.2 });

        expect(between.activeLine).toBeNull();
        expect(between.rawActiveLine).toBeNull();
        expect(between.nextLine?.text).toBe('two');
        expect(before.nextLine?.text).toBe('one');
    });

    it('does not invent a line for a missing index or missing lyrics', () => {
        const missing = buildDebugLyricLineSnapshot({ lyrics, currentLineIndex: 5, currentTimeValue: 9 });
        const none = buildDebugLyricLineSnapshot({ lyrics: null, currentLineIndex: 2, currentTimeValue: 0 });

        expect(missing.activeLine).toBeNull();
        expect(missing.nextLine).toBeNull();
        expect(none.currentLineIndex).toBe(2);
        expect(none.activeLine).toBeNull();
        expect(none.nextLine).toBeNull();
    });

    it('replaces only the line fields of a snapshot built without a live index', () => {
        const applied = applyDebugLyricLineSnapshot(
            { songName: 'Song', totalLines: 2, currentLineIndex: -1 as number },
            { lyrics, currentLineIndex: 1, currentTimeValue: 2.2 },
        );

        expect(applied.songName).toBe('Song');
        expect(applied.totalLines).toBe(2);
        expect(applied.currentLineIndex).toBe(1);
        expect(applied.activeLine?.text).toBe('two');
        expect(applied.nextLine).toBeNull();
    });

    it('buildDebugSnapshot uses the same line fields', () => {
        const input = { lyrics, currentLineIndex: 0, currentTimeValue: 0.4 };
        const full = buildDebugSnapshot({
            shortcutLabel: 'Alt+Shift+D',
            currentSong: null,
            currentView: 'player',
            playerState: PlayerState.PLAYING,
            visualizerMode: 'classic',
            audioSrc: null,
            coverUrl: null,
            nowPlayingDebug: null,
            themeMode: 'default',
            activeDualTheme: {} as DualTheme,
            ...input,
        });

        expect(full.activeLine).toEqual(buildDebugLyricLineSnapshot(input).activeLine);
        expect(full.nextLine).toEqual(buildDebugLyricLineSnapshot(input).nextLine);
        expect(full.currentLineIndex).toBe(0);
        expect(full.totalLines).toBe(2);
        expect(full.totalWords).toBe(2);
    });
});

describe('lyric line subscription stays off App', () => {
    it('App does not subscribe to currentLineIndex', () => {
        const app = stripComments(readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf8'));

        expect(app).not.toContain('state.currentLineIndex');
        expect(app).toContain('currentLineIndex: -1');
    });

    it('the debug overlay subscribes to the lyric line itself', () => {
        const overlay = readFileSync(path.join(ROOT, 'src/components/DevDebugOverlay.tsx'), 'utf8');

        expect(overlay).toContain('state.currentLineIndex');
        expect(overlay).toContain('applyDebugLyricLineSnapshot');
    });

    it('the visualizer clock does not allocate a spectrum array per frame', () => {
        const bridge = readFileSync(
            path.join(ROOT, 'src/components/app/playback/bridges/usePlaybackVisualizerBridge.ts'),
            'utf8',
        );

        expect(stripComments(bridge)).not.toContain('new Uint8Array');
        expect(bridge).toContain('spectrumFrames.readFrequency');
        expect(bridge).toContain('spectrumFrames.emptySpectrum()');
    });
});
