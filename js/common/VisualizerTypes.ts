/** Normal operation: one spark after the other. Without bursts one of the burst times is 0. */
export interface VisualizerPulses {
    bps: number;
    // In ms
    burstOn: number;
    burstOff: number;
    // 0 to 1
    level: number;
}

/**
 * What is sounding right now. Notes and pulses are told apart by their key, which starts with the source they come
 * from: the coil and every player on this PC can sound at the same time.
 */
export type VisualizerEvent =
    { type: 'noteOn', key: string, note: number, level: number } |
    { type: 'noteOff', key: string } |
    { type: 'pulses', key: string, pulses?: VisualizerPulses } |
    { type: 'silence', source: string } |
    // The power of the show, 1 is normal
    { type: 'power', power: number } |
    // What is set with the sliders, undefined without a coil
    { type: 'settings', settings?: { ontime: number, bps: number, burstOn: number, burstOff: number, volume: number } };
