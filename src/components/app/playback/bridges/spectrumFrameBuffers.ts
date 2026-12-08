// src/components/app/playback/bridges/spectrumFrameBuffers.ts
// The visualizer clock's analyser buffer. One array is reused across frames; the idle spectrum is a
// shared empty array so a paused clock does not allocate.

/** The slice of AnalyserNode this clock writes into. */
export interface SpectrumAnalyser {
    readonly frequencyBinCount: number;
    getByteFrequencyData(array: Uint8Array<ArrayBuffer>): void;
}

export interface SpectrumFrameReader {
    /** Fills a buffer of `frequencyBinCount` and returns it. The same array until the count changes. */
    readFrequency(analyser: SpectrumAnalyser): Uint8Array<ArrayBuffer>;
    /** The idle spectrum. One array for every reader, so paused frames do not allocate. */
    emptySpectrum(): Uint8Array<ArrayBuffer>;
}

const EMPTY_SPECTRUM = new Uint8Array(0);

// One reader per clock. The live buffer stays private so the idle array is never handed to the analyser.
export const createSpectrumFrameReader = (): SpectrumFrameReader => {
    let frequency: Uint8Array<ArrayBuffer> | null = null;
    return {
        readFrequency(analyser) {
            const length = analyser.frequencyBinCount;
            if (!frequency || frequency.length !== length) {
                frequency = new Uint8Array(length);
            }
            analyser.getByteFrequencyData(frequency);
            return frequency;
        },
        emptySpectrum: () => EMPTY_SPECTRUM,
    };
};
