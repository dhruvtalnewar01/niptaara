const TARGET_SAMPLE_RATE = 16000;

function mixToMono(audioBuffer: AudioBuffer): Float32Array {
  const { numberOfChannels, length } = audioBuffer;
  if (numberOfChannels === 1) {
    return audioBuffer.getChannelData(0);
  }
  const mono = new Float32Array(length);
  for (let ch = 0; ch < numberOfChannels; ch += 1) {
    const channelData = audioBuffer.getChannelData(ch);
    for (let i = 0; i < length; i += 1) {
      mono[i] += channelData[i] / numberOfChannels;
    }
  }
  return mono;
}

function resampleLinear(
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

  for (let i = 0; i < targetLength; i += 1) {
    const srcIndex = i * ratio;
    const low = Math.floor(srcIndex);
    const high = Math.min(samples.length - 1, low + 1);
    const frac = srcIndex - low;
    output[i] = samples[low] * (1 - frac) + samples[high] * frac;
  }
  return output;
}

async function resampleTo16kMono(audioBuffer: AudioBuffer): Promise<Float32Array> {
  if (
    audioBuffer.sampleRate === TARGET_SAMPLE_RATE &&
    audioBuffer.numberOfChannels === 1
  ) {
    return audioBuffer.getChannelData(0);
  }

  const OfflineCtx =
    window.OfflineAudioContext ||
    (window as unknown as {
      webkitOfflineAudioContext?: typeof OfflineAudioContext;
    }).webkitOfflineAudioContext;

  if (OfflineCtx) {
    try {
      const targetFrames = Math.max(
        1,
        Math.ceil(audioBuffer.duration * TARGET_SAMPLE_RATE)
      );
      const offline = new OfflineCtx(1, targetFrames, TARGET_SAMPLE_RATE);
      const source = offline.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(offline.destination);
      source.start(0);
      const rendered = await offline.startRendering();
      return rendered.getChannelData(0);
    } catch {
      // Fall back to deterministic linear resampling below
    }
  }

  const mono = mixToMono(audioBuffer);
  return resampleLinear(mono, audioBuffer.sampleRate, TARGET_SAMPLE_RATE);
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
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM linear quantization
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(view, 36, "data");
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    const int16 = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    view.setInt16(offset, Math.round(int16), true);
    offset += 2;
  }

  return buffer;
}

/**
 * Decodes any browser MediaRecorder Blob and encodes a clean 16 kHz mono
 * 16-bit PCM WAV file named `recording.wav` (`audio/wav`).
 */
export async function encodeBlobToWav16kMono(blob: Blob): Promise<{
  file: File;
  durationSeconds: number;
}> {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;

  if (!AudioCtx) {
    throw new Error("Browser Web Audio API is unavailable for WAV encoding.");
  }

  const audioCtx = new AudioCtx();
  try {
    const rawBuffer = await blob.arrayBuffer();
    const decoded = await audioCtx.decodeAudioData(rawBuffer.slice(0));
    const pcm16k = await resampleTo16kMono(decoded);
    const wavBuffer = encodePcm16Wav(pcm16k, TARGET_SAMPLE_RATE);
    const file = new File([wavBuffer], "recording.wav", { type: "audio/wav" });
    return {
      file,
      durationSeconds: decoded.duration,
    };
  } finally {
    await audioCtx.close().catch(() => {});
  }
}
