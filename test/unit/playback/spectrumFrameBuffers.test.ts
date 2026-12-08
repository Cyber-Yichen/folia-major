import { describe, expect, it } from 'vitest';
import { createSpectrumFrameReader, type SpectrumAnalyser } from '@/components/app/playback/bridges/spectrumFrameBuffers';

// test/unit/playback/spectrumFrameBuffers.test.ts
// The visualizer clock used to allocate a frequency array, and an empty one, on every frame.

const analyserOf = (binCount: number, fill: (buffer: Uint8Array) => void): SpectrumAnalyser => ({
    frequencyBinCount: binCount,
    getByteFrequencyData: fill,
});

describe('spectrum frame buffers', () => {
    it('reuses one buffer while the bin count stays the same', () => {
        const reader = createSpectrumFrameReader();
        let frame = 0;
        const analyser = analyserOf(8, (buffer) => {
            buffer[0] = frame;
            frame += 1;
        });

        const first = reader.readFrequency(analyser);
        const second = reader.readFrequency(analyser);

        expect(second).toBe(first);
        expect(first.length).toBe(8);
        expect(first[0]).toBe(1);
    });

    it('writes each frame into that same buffer', () => {
        const reader = createSpectrumFrameReader();
        const seen: Uint8Array[] = [];
        const analyser = analyserOf(4, (buffer) => {
            seen.push(buffer);
            buffer.fill(seen.length);
        });

        reader.readFrequency(analyser);
        const latest = reader.readFrequency(analyser);

        expect(seen[0]).toBe(seen[1]);
        expect(Array.from(latest)).toEqual([2, 2, 2, 2]);
    });

    it('allocates again only when the bin count changes', () => {
        const reader = createSpectrumFrameReader();
        const narrow = analyserOf(4, (buffer) => buffer.fill(1));
        const wide = analyserOf(16, (buffer) => buffer.fill(3));

        const first = reader.readFrequency(narrow);
        const second = reader.readFrequency(wide);
        const third = reader.readFrequency(wide);

        expect(second).not.toBe(first);
        expect(second.length).toBe(16);
        expect(third).toBe(second);
        expect(third[0]).toBe(3);
    });

    it('publishes one shared empty spectrum and never lets the analyser write it', () => {
        const first = createSpectrumFrameReader();
        const second = createSpectrumFrameReader();
        const live = first.readFrequency(analyserOf(4, (buffer) => buffer.fill(9)));

        expect(first.emptySpectrum()).toBe(second.emptySpectrum());
        expect(first.emptySpectrum()).not.toBe(live);
        expect(first.emptySpectrum().length).toBe(0);

        const zero = analyserOf(0, (buffer) => buffer.fill(7));
        const quiet = first.readFrequency(zero);
        expect(quiet).not.toBe(first.emptySpectrum());
        expect(Array.from(first.emptySpectrum())).toEqual([]);
    });
});
