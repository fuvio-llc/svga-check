/** Reads the plain zip archives that SVGA 1.x files are: stored or deflated entries, no encryption, no zip64. */
import { inflateRaw, type InflateStatus } from './inflate.js';
import type { Meter } from './limits.js';

export interface ZipResult {
  readonly entries: Map<string, Uint8Array>;
  /** Names of entries that could not be unpacked. */
  readonly broken: string[];
  readonly status: InflateStatus;
}

const END_RECORD = 0x06054b50;
const DIRECTORY_RECORD = 0x02014b50;
const LOCAL_RECORD = 0x04034b50;
const END_RECORD_BYTES = 22;
const DIRECTORY_RECORD_BYTES = 46;
const LOCAL_RECORD_BYTES = 30;
const MAX_COMMENT_BYTES = 0xffff;

const text = new TextDecoder();

export function looksLikeZip(bytes: Uint8Array): boolean {
  return bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3 && bytes[3] === 4;
}

export function readZip(bytes: Uint8Array, maxBytes: number, meter: Meter): ZipResult {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const entries = new Map<string, Uint8Array>();
  const broken: string[] = [];
  const end = findEndRecord(view);
  if (end < 0) return { entries, broken, status: 'truncated' };
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  let left = maxBytes;
  for (let i = 0; i < count; i++) {
    if (at + DIRECTORY_RECORD_BYTES > bytes.length || view.getUint32(at, true) !== DIRECTORY_RECORD) {
      return { entries, broken, status: 'corrupt' };
    }
    meter.item();
    const nameLength = view.getUint16(at + 28, true);
    const name = text.decode(bytes.subarray(at + DIRECTORY_RECORD_BYTES, at + DIRECTORY_RECORD_BYTES + nameLength));
    if (!name.endsWith('/')) {
      const { data, status } = readEntry(bytes, view, at, left);
      if (status === 'too-large') return { entries, broken, status };
      if (status !== 'ok') broken.push(name);
      left -= data.length;
      entries.set(name, data);
    }
    at += DIRECTORY_RECORD_BYTES + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return { entries, broken, status: 'ok' };
}

function findEndRecord(view: DataView): number {
  const last = view.byteLength - END_RECORD_BYTES;
  for (let at = last; at >= 0 && at >= last - MAX_COMMENT_BYTES; at--) {
    if (view.getUint32(at, true) === END_RECORD) return at;
  }
  return -1;
}

function readEntry(
  bytes: Uint8Array,
  view: DataView,
  directory: number,
  maxBytes: number,
): { data: Uint8Array; status: InflateStatus } {
  const nothing = new Uint8Array(0);
  const method = view.getUint16(directory + 10, true);
  const size = view.getUint32(directory + 20, true);
  const local = view.getUint32(directory + 42, true);
  if (local + LOCAL_RECORD_BYTES > bytes.length || view.getUint32(local, true) !== LOCAL_RECORD) {
    return { data: nothing, status: 'corrupt' };
  }
  const start = local + LOCAL_RECORD_BYTES + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
  if (start + size > bytes.length) return { data: nothing, status: 'truncated' };
  const packed = bytes.subarray(start, start + size);
  if (method === 0) return size > maxBytes ? { data: nothing, status: 'too-large' } : { data: packed, status: 'ok' };
  if (method !== 8) return { data: nothing, status: 'corrupt' };
  const result = inflateRaw(packed, maxBytes);
  return { data: result.bytes, status: result.status };
}
