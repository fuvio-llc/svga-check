/** Looks at the header of a stored picture or sound. Nothing is decoded, so a picture bomb costs nothing here. */

export type PictureFormat = 'png' | 'jpeg' | 'webp' | 'gif';

export interface PictureInfo {
  readonly kind: 'picture';
  readonly format: PictureFormat;
  readonly width: number;
  readonly height: number;
  /** The end of the picture data is missing. */
  readonly truncated: boolean;
}

export interface AudioInfo {
  readonly kind: 'audio';
  /** `mp3-id3`: starts with an ID3 tag. `mp3-raw`: starts with an MPEG frame. */
  readonly format: 'mp3-id3' | 'mp3-raw' | 'other';
}

export type AssetInfo = PictureInfo | AudioInfo | { readonly kind: 'unknown' };

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export function describeAsset(bytes: Uint8Array): AssetInfo {
  return (
    describePng(bytes) ??
    describeJpeg(bytes) ??
    describeWebp(bytes) ??
    describeGif(bytes) ??
    describeAudio(bytes) ?? { kind: 'unknown' }
  );
}

function hasText(bytes: Uint8Array, at: number, value: string): boolean {
  if (at + value.length > bytes.length) return false;
  for (let i = 0; i < value.length; i++) if (bytes[at + i] !== value.charCodeAt(i)) return false;
  return true;
}

function viewOf(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function describePng(bytes: Uint8Array): PictureInfo | undefined {
  if (bytes.length < 33 || !PNG_SIGNATURE.every((value, i) => bytes[i] === value)) return undefined;
  const view = viewOf(bytes);
  let truncated = true;
  for (let at = 8; at + 12 <= bytes.length; ) {
    if (hasText(bytes, at + 4, 'IEND')) {
      truncated = false;
      break;
    }
    at += 12 + view.getUint32(at);
  }
  return { kind: 'picture', format: 'png', width: view.getUint32(16), height: view.getUint32(20), truncated };
}

function describeJpeg(bytes: Uint8Array): PictureInfo | undefined {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return undefined;
  const view = viewOf(bytes);
  let at = 2;
  while (at + 9 < bytes.length && bytes[at] === 0xff) {
    const marker = bytes[at + 1]!;
    const isFrameHeader = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isFrameHeader) {
      const truncated = bytes.lastIndexOf(0xd9) < bytes.length - 64; // some writers pad after the end marker
      return { kind: 'picture', format: 'jpeg', width: view.getUint16(at + 7), height: view.getUint16(at + 5), truncated };
    }
    at += marker === 0xff ? 1 : 2 + view.getUint16(at + 2);
  }
  return { kind: 'picture', format: 'jpeg', width: 0, height: 0, truncated: true };
}

function describeWebp(bytes: Uint8Array): PictureInfo | undefined {
  if (bytes.length < 30 || !hasText(bytes, 0, 'RIFF') || !hasText(bytes, 8, 'WEBP')) return undefined;
  const view = viewOf(bytes);
  const truncated = view.getUint32(4, true) + 8 > bytes.length;
  const picture = (width: number, height: number): PictureInfo => ({ kind: 'picture', format: 'webp', width, height, truncated });
  if (hasText(bytes, 12, 'VP8X')) {
    return picture(1 + (view.getUint32(24, true) & 0xffffff), 1 + (view.getUint32(26, true) >>> 8));
  }
  if (hasText(bytes, 12, 'VP8L')) {
    const bits = view.getUint32(21, true);
    return picture(1 + (bits & 0x3fff), 1 + ((bits >>> 14) & 0x3fff));
  }
  return picture(view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff);
}

function describeGif(bytes: Uint8Array): PictureInfo | undefined {
  if (bytes.length < 14 || !hasText(bytes, 0, 'GIF8')) return undefined;
  const view = viewOf(bytes);
  const truncated = bytes[bytes.length - 1] !== 0x3b;
  return { kind: 'picture', format: 'gif', width: view.getUint16(6, true), height: view.getUint16(8, true), truncated };
}

function describeAudio(bytes: Uint8Array): AudioInfo | undefined {
  if (hasText(bytes, 0, 'ID3')) return { kind: 'audio', format: 'mp3-id3' };
  if (bytes.length > 3 && bytes[0] === 0xff && (bytes[1]! & 0xe0) === 0xe0) return { kind: 'audio', format: 'mp3-raw' };
  const isOther = hasText(bytes, 0, 'OggS') || hasText(bytes, 8, 'WAVE') || hasText(bytes, 4, 'ftyp');
  return isOther ? { kind: 'audio', format: 'other' } : undefined;
}
