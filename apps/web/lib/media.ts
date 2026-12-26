export const MAX_MEDIA_BYTES = 4 * 1024 * 1024;
export const TARGET_AUDIO_SAMPLE_RATE = 16000;
export const MAX_IMAGE_DIMENSION = 1600;
export const IMAGE_JPEG_QUALITY = 0.8;

function encodeMonoWav(samples: Float32Array, sampleRate: number): Blob {
  const numSamples = samples.length;
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // Byte rate
  view.setUint16(32, 2, true); // Block align
  view.setUint16(34, 16, true); // Bits per sample
  writeString(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(
      offset,
      clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff,
      true,
    );
    offset += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

/**
 * Decodes an audio Blob/File via AudioContext and re-encodes it as 16 kHz mono WAV.
 */
export async function transcodeAudioTo16kMonoWav(
  input: Blob,
  baseName = 'voice-note',
): Promise<File> {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext })
      .webkitAudioContext;

  if (!AudioCtx) {
    throw new Error('AudioContext is not supported in this browser.');
  }

  const arrayBuffer = await input.arrayBuffer();
  const audioCtx = new AudioCtx();
  let decoded: AudioBuffer;
  try {
    decoded = await audioCtx.decodeAudioData(arrayBuffer);
  } finally {
    await audioCtx.close().catch(() => undefined);
  }

  const targetLength = Math.max(
    1,
    Math.ceil(decoded.duration * TARGET_AUDIO_SAMPLE_RATE),
  );
  const offlineCtx = new OfflineAudioContext(
    1,
    targetLength,
    TARGET_AUDIO_SAMPLE_RATE,
  );

  // Downmix channels into mono by summing onto a single buffer source
  const monoBuffer = offlineCtx.createBuffer(
    1,
    decoded.length,
    decoded.sampleRate,
  );
  const monoData = monoBuffer.getChannelData(0);
  const channels = decoded.numberOfChannels;
  for (let c = 0; c < channels; c++) {
    const channelData = decoded.getChannelData(c);
    for (let i = 0; i < decoded.length; i++) {
      monoData[i] += channelData[i] / channels;
    }
  }

  const source = offlineCtx.createBufferSource();
  source.buffer = monoBuffer;
  source.connect(offlineCtx.destination);
  source.start(0);

  const rendered = await offlineCtx.startRendering();
  const wavBlob = encodeMonoWav(
    rendered.getChannelData(0),
    TARGET_AUDIO_SAMPLE_RATE,
  );

  if (wavBlob.size > MAX_MEDIA_BYTES) {
    throw new Error(
      `Encoded audio is ${(wavBlob.size / (1024 * 1024)).toFixed(2)} MB, exceeding the 4 MB limit.`,
    );
  }

  const cleanName = baseName.replace(/\.[^.]+$/, '') || 'voice-note';
  return new File([wavBlob], `${cleanName}.wav`, { type: 'audio/wav' });
}

/**
 * Resizes an image in the browser to max 1600 px and encodes as JPEG (quality 0.8).
 */
export async function resizeImageToJpeg(file: File): Promise<File> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode selected image.'));
      el.src = objectUrl;
    });

    const maxDim = Math.max(img.naturalWidth, img.naturalHeight);
    const scale =
      maxDim > MAX_IMAGE_DIMENSION ? MAX_IMAGE_DIMENSION / maxDim : 1;
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context unavailable.');
    }
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) =>
          b ? resolve(b) : reject(new Error('Failed to encode JPEG image.')),
        'image/jpeg',
        IMAGE_JPEG_QUALITY,
      );
    });

    if (blob.size > MAX_MEDIA_BYTES) {
      throw new Error(
        `Resized image is ${(blob.size / (1024 * 1024)).toFixed(2)} MB, exceeding the 4 MB limit.`,
      );
    }

    const cleanName = file.name.replace(/\.[^.]+$/, '') || 'image';
    return new File([blob], `${cleanName}.jpg`, { type: 'image/jpeg' });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function formatSecondsClock(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
