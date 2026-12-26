const TARGET_SAMPLE_RATE = 16000;
const SILENCE_THRESHOLD = 0.008;
const EDGE_PAD_SAMPLES = 2400; // 150ms natural speech padding at 16 kHz

function mixToMono(audioBuffer: AudioBuffer): Float32Array {
  const { numberOfChannels, length } = audioBuffer;
  if (numberOfChannels === 1) {
    return audioBuffer.getChannelData(0);
  }
  const mono = new Float32Array(length);
  const invChannels = 1 / numberOfChannels;
  for (let ch = 0; ch < numberOfChannels; ch += 1) {
    const channelData = audioBuffer.getChannelData(ch);
    for (let i = 0; i < length; i += 1) {
      mono[i] += channelData[i] * invChannels;
    }
  }
  return mono;
}

/**
 * Fast synchronous linear resampler to 16 kHz mono (~3–6 ms for 15s clip,
 * avoiding OfflineAudioContext spin-up latency).
 */
function resampleLinearFast(
  samples: Float32Array,
  sourceRate: number,
  targetRate: number
): Float32Array {
  if (sourceRate === targetRate) {
    return samples;
  }
  const ratio = sourceRate / targetRate;
  const targetLength = Math.max(1, Math.round(samples.length / ratio));
  const output = new Float32Array(targetLength);
  const lastIndex = samples.length - 1;

  for (let i = 0; i < targetLength; i += 1) {
    const srcIndex = i * ratio;
    const low = srcIndex | 0;
    const high = low < lastIndex ? low + 1 : lastIndex;
    const frac = srcIndex - low;
    output[i] = samples[low] + (samples[high] - samples[low]) * frac;
  }
  return output;
}

/**
 * Trims leading and trailing dead silence while preserving 150ms of natural
 * breath padding so STT uploads are smaller and transcribe noticeably faster.
 */
function trimEdgeSilence(samples: Float32Array): Float32Array {
  if (samples.length <= TARGET_SAMPLE_RATE) {
    return samples;
  }
  let start = 0;
  let end = samples.length - 1;

  while (start < samples.length && Math.abs(samples[start]) < SILENCE_THRESHOLD) {
    start += 1;
  }
  if (start >= samples.length) {
    // Pure silence — keep first 0.5s so backend cleanly detects empty speech
    return samples.subarray(0, Math.min(samples.length, TARGET_SAMPLE_RATE / 2));
  }
  while (end > start && Math.abs(samples[end]) < SILENCE_THRESHOLD) {
    end -= 1;
  }

  const paddedStart = Math.max(0, start - EDGE_PAD_SAMPLES);
  const paddedEnd = Math.min(samples.length, end + EDGE_PAD_SAMPLES);
  return samples.subarray(paddedStart, paddedEnd);
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i += 1) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

function encodePcm16Wav(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const numChannels = 1;
  const bitsPerSample = 16;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const byteRate = sampleRate * blockAlign;
  const dataSize = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(view, 8, "WAVE");
  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(view, 36, "data");
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i += 1) {
    const clamped = samples[i] < -1 ? -1 : samples[i] > 1 ? 1 : samples[i];
    const int16 = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    view.setInt16(offset, Math.round(int16), true);
    offset += 2;
  }

  return buffer;
}

let sharedAudioCtx: AudioContext | null = null;

function getSharedDecodeContext(): AudioContext {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) {
    throw new Error("Browser Web Audio API is unavailable for WAV encoding.");
  }
  if (!sharedAudioCtx || sharedAudioCtx.state === "closed") {
    sharedAudioCtx = new AudioCtx();
  }
  return sharedAudioCtx;
}

/**
 * Decodes any browser MediaRecorder Blob and encodes a compact, silence-trimmed
 * 16 kHz mono 16-bit PCM WAV file (`recording.wav`) in a few milliseconds.
 */
export async function encodeBlobToWav16kMono(blob: Blob): Promise<{
  file: File;
  durationSeconds: number;
}> {
  const audioCtx = getSharedDecodeContext();
  const rawBuffer = await blob.arrayBuffer();
  const decoded = await audioCtx.decodeAudioData(rawBuffer.slice(0));
  const mono = mixToMono(decoded);
  const pcm16k = resampleLinearFast(mono, decoded.sampleRate, TARGET_SAMPLE_RATE);
  const trimmed = trimEdgeSilence(pcm16k);
  const wavBuffer = encodePcm16Wav(trimmed, TARGET_SAMPLE_RATE);
  const file = new File([wavBuffer], "recording.wav", { type: "audio/wav" });
  return {
    file,
    durationSeconds: trimmed.length / TARGET_SAMPLE_RATE,
  };
}
