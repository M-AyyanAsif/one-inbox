import { BadRequestException } from '@nestjs/common';

export const MAX_MEDIA_BYTES = 4 * 1024 * 1024;

export interface DetectedMedia {
  channel: 'voice' | 'image';
  mimeType:
    | 'image/jpeg'
    | 'image/png'
    | 'image/webp'
    | 'audio/wav'
    | 'audio/mpeg'
    | 'audio/ogg'
    | 'audio/aac'
    | 'audio/flac';
}

/**
 * Verifies the real file type from magic bytes. Never trusts filename or Content-Type header.
 */
export function detectMediaTypeFromBytes(buffer: Buffer): DetectedMedia {
  if (!buffer || buffer.length < 12) {
    throw new BadRequestException('Uploaded file is empty or too small');
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { channel: 'image', mimeType: 'image/png' };
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { channel: 'image', mimeType: 'image/jpeg' };
  }

  // RIFF container: WEBP or WAV
  if (buffer.subarray(0, 4).toString('ascii') === 'RIFF') {
    const fourcc = buffer.subarray(8, 12).toString('ascii');
    if (fourcc === 'WEBP') {
      return { channel: 'image', mimeType: 'image/webp' };
    }
    if (fourcc === 'WAVE') {
      return { channel: 'voice', mimeType: 'audio/wav' };
    }
  }

  // OGG: OggS
  if (buffer.subarray(0, 4).toString('ascii') === 'OggS') {
    return { channel: 'voice', mimeType: 'audio/ogg' };
  }

  // FLAC: fLaC
  if (buffer.subarray(0, 4).toString('ascii') === 'fLaC') {
    return { channel: 'voice', mimeType: 'audio/flac' };
  }

  // AAC (ADTS): FF F1 or FF F9
  if (buffer[0] === 0xff && (buffer[1] === 0xf1 || buffer[1] === 0xf9)) {
    return { channel: 'voice', mimeType: 'audio/aac' };
  }

  // MP3: ID3 tag or MPEG Layer III frame sync (FF FB / FF F3 / FF F2 / FF E3 / FF E2)
  if (
    buffer.subarray(0, 3).toString('ascii') === 'ID3' ||
    (buffer[0] === 0xff &&
      (buffer[1] & 0xe0) === 0xe0 &&
      (buffer[1] & 0x06) === 0x02)
  ) {
    return { channel: 'voice', mimeType: 'audio/mpeg' };
  }

  throw new BadRequestException(
    'Unsupported file type. Allowed: wav, mp3, ogg, aac, flac, jpeg, png, webp.',
  );
}
