/** Turns the bytes of a file into a Movie, and says what is damaged. Never throws, whatever the bytes are. */
import { decodeMovie } from './decode-proto.js';
import { decodeSpec, linkArchivePictures } from './decode-legacy.js';
import { formatBytes, label } from './format.js';
import { inflateZlib, looksLikeZlib, type InflateStatus } from './inflate.js';
import { LimitError, Meter, type Limits } from './limits.js';
import { emptyMovie, type Movie } from './movie.js';
import { ProtobufError, ProtobufReader } from './protobuf.js';
import { looksLikeZip, readZip } from './zip.js';

export interface Damage {
  readonly rule: 'not-svga' | 'file-damaged' | 'file-too-large';
  readonly message: string;
}

export interface Opened {
  /** What could be read, also from a damaged file. Null when nothing could. */
  readonly movie: Movie | null;
  readonly damage: Damage | null;
}

export function openSvga(bytes: Uint8Array, limits: Limits): Opened {
  if (bytes.length === 0) return { movie: null, damage: { rule: 'not-svga', message: 'the file is empty' } };
  if (bytes.length > limits.maxFileBytes) return { movie: null, damage: tooLarge(`${formatBytes(bytes.length)} on disk`) };
  if (looksLikeZip(bytes)) return openArchive(bytes, limits);
  if (looksLikeZlib(bytes)) return openZlib(bytes, limits);
  return { movie: null, damage: { rule: 'not-svga', message: describeForeignFile(bytes) } };
}

function openZlib(bytes: Uint8Array, limits: Limits): Opened {
  const inflated = inflateZlib(bytes, limits.maxInflatedBytes);
  const movie = emptyMovie('2.x');
  const damage = guard(() => decodeMovie(new ProtobufReader(inflated.bytes), movie, new Meter(limits)));
  const isEmpty = movie.assets.size === 0 && movie.sprites.length === 0 && movie.frames === 0;
  // The reason in the compressed data comes first: the protobuf error is only its consequence.
  return { movie: isEmpty ? null : movie, damage: describeStatus(inflated.status, limits) ?? damage };
}

function openArchive(bytes: Uint8Array, limits: Limits): Opened {
  const meter = new Meter(limits);
  const movie = emptyMovie('1.x');
  let hasContent = false;
  let archiveDamage: Damage | null = null;
  const damage = guard(() => {
    const { entries, broken, status } = readZip(bytes, limits.maxInflatedBytes, meter);
    archiveDamage = describeStatus(status, limits) ?? describeBroken(broken);
    const binary = entries.get('movie.binary');
    const spec = entries.get('movie.spec');
    hasContent = (binary ?? spec) !== undefined;
    if (binary) {
      decodeMovie(new ProtobufReader(binary), movie, meter);
      linkArchivePictures(movie, entries);
    } else if (spec) {
      decodeSpec(spec, entries, movie, meter);
    }
  });
  const reason = archiveDamage ?? damage;
  if (hasContent) return { movie, damage: reason };
  return { movie: null, damage: reason ?? { rule: 'not-svga', message: 'a zip archive without movie.binary or movie.spec' } };
}

function guard(read: () => void): Damage | null {
  try {
    read();
    return null;
  } catch (error) {
    if (error instanceof LimitError) return tooLarge(error.what);
    if (error instanceof ProtobufError) {
      return damaged(error.reason === 'truncated' ? 'the data ends in the middle' : 'the data does not follow the SVGA format');
    }
    if (error instanceof SyntaxError) return damaged('movie.spec is not valid JSON');
    if (error instanceof RangeError) return damaged('the data points outside the file');
    throw error;
  }
}

function describeStatus(status: InflateStatus, limits: Limits): Damage | null {
  if (status === 'truncated') return damaged('the end of the file is missing');
  if (status === 'corrupt') return damaged('the compressed data is broken');
  if (status === 'too-large') return tooLarge(`more than ${formatBytes(limits.maxInflatedBytes)} unpacked`);
  return null;
}

function describeBroken(names: readonly string[]): Damage | null {
  return names.length > 0 ? damaged(`cannot unpack ${names.slice(0, 5).map((name) => `"${label(name)}"`).join(', ')}`) : null;
}

const damaged = (message: string): Damage => ({ rule: 'file-damaged', message });
const tooLarge = (what: string): Damage => ({ rule: 'file-too-large', message: `stopped reading: ${what}` });

/** A wrong download is the usual reason, so name what it is instead. */
function describeForeignFile(bytes: Uint8Array): string {
  const start = new TextDecoder().decode(bytes.subarray(0, 64)).trimStart().toLowerCase();
  if (start.startsWith('<svg')) return 'this is an SVG drawing, not an SVGA animation';
  if (start.startsWith('<')) return 'this is a web page or XML, perhaps an error page that was saved as .svga';
  if (start.startsWith('{') || start.startsWith('[')) return 'this is JSON, perhaps an error answer or a Lottie file';
  return 'the file does not start like an SVGA file';
}
