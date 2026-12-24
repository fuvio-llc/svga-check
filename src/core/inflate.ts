/**
 * A small DEFLATE (RFC 1951) and zlib (RFC 1950) decoder.
 *
 * Why not node:zlib or DecompressionStream: a checker has to say *what* is wrong with a broken file. This decoder
 * works the same in Node and in the browser, never writes more than `maxBytes`, and on damage returns everything it
 * could read together with the reason, instead of one general error.
 */

export type InflateStatus = 'ok' | 'truncated' | 'corrupt' | 'too-large';

export interface InflateResult {
  readonly bytes: Uint8Array;
  readonly status: InflateStatus;
  /** Bytes of input that were consumed. */
  readonly consumed: number;
}

const MAX_CODE_BITS = 15;
const END_OF_BLOCK = 256;
const LENGTH_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LENGTH_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DISTANCE_BASE = [
  1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145,
  8193, 12289, 16385, 24577,
];
const DISTANCE_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const CODE_LENGTH_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

/** Thrown inside this module only; `inflateRaw` turns it into a status. */
class Stop extends Error {
  constructor(readonly status: Exclude<InflateStatus, 'ok'>) {
    super(status);
  }
}

/** Direct lookup: index = next `bits` input bits, value = symbol << 4 | code length (0 = no such code). */
interface CodeTable {
  readonly entries: Uint16Array;
  readonly bits: number;
}

function buildTable(lengths: Uint8Array): CodeTable {
  const counts = new Uint16Array(MAX_CODE_BITS + 1);
  let bits = 0;
  for (const length of lengths) {
    if (length > 0) counts[length]!++;
    if (length > bits) bits = length;
  }
  const nextCode = new Uint16Array(MAX_CODE_BITS + 2);
  let code = 0;
  for (let length = 1; length <= bits; length++) {
    nextCode[length] = code;
    code = (code + counts[length]!) << 1;
    if (code > 2 << length) throw new Stop('corrupt'); // more codes than the bits can hold
  }
  const entries = new Uint16Array(1 << bits);
  lengths.forEach((length, symbol) => {
    if (length === 0) return;
    const start = reverseBits(nextCode[length]!++, length);
    for (let i = start; i < entries.length; i += 1 << length) entries[i] = (symbol << 4) | length;
  });
  return { entries, bits };
}

function reverseBits(value: number, count: number): number {
  let out = 0;
  for (let i = 0; i < count; i++) out |= ((value >> i) & 1) << (count - 1 - i);
  return out;
}

let fixedTables: { literals: CodeTable; distances: CodeTable } | undefined;

function getFixedTables(): { literals: CodeTable; distances: CodeTable } {
  if (!fixedTables) {
    const literals = new Uint8Array(288).fill(8, 0, 144).fill(9, 144, 256).fill(7, 256, 280).fill(8, 280);
    fixedTables = { literals: buildTable(literals), distances: buildTable(new Uint8Array(30).fill(5)) };
  }
  return fixedTables;
}

class Inflater {
  private position = 0;
  private bitBuffer = 0;
  private bitCount = 0;
  private output: Uint8Array;
  private length = 0;

  constructor(
    private readonly input: Uint8Array,
    private readonly maxBytes: number,
  ) {
    this.output = new Uint8Array(Math.min(maxBytes, Math.max(1024, input.length * 2)));
  }

  run(): InflateResult {
    let status: InflateStatus = 'ok';
    try {
      while (!this.block());
    } catch (error) {
      if (!(error instanceof Stop)) throw error;
      status = error.status;
    }
    const consumed = this.position - (this.bitCount >> 3);
    return { bytes: this.output.subarray(0, this.length), status, consumed };
  }

  /** Decodes one block; true when it was the last one. */
  private block(): boolean {
    const isLast = this.take(1) === 1;
    const type = this.take(2);
    if (type === 0) this.stored();
    else if (type === 1) this.compressed(getFixedTables());
    else if (type === 2) this.compressed(this.dynamicTables());
    else throw new Stop('corrupt');
    return isLast;
  }

  private stored(): void {
    this.position -= this.bitCount >> 3; // give whole unread bytes back
    this.bitBuffer = this.bitCount = 0;
    const { input } = this;
    if (this.position + 4 > input.length) throw new Stop('truncated');
    const size = input[this.position]! | (input[this.position + 1]! << 8);
    const check = input[this.position + 2]! | (input[this.position + 3]! << 8);
    if ((size ^ check) !== 0xffff) throw new Stop('corrupt');
    this.position += 4;
    const available = Math.min(size, input.length - this.position);
    this.reserve(available);
    this.output.set(input.subarray(this.position, this.position + available), this.length);
    this.length += available;
    this.position += available;
    if (available < size) throw new Stop('truncated');
  }

  private dynamicTables(): { literals: CodeTable; distances: CodeTable } {
    const literalCount = this.take(5) + 257;
    const distanceCount = this.take(5) + 1;
    const codeLengthCount = this.take(4) + 4;
    const codeLengths = new Uint8Array(19);
    for (let i = 0; i < codeLengthCount; i++) codeLengths[CODE_LENGTH_ORDER[i]!] = this.take(3);
    const lengths = this.readLengths(buildTable(codeLengths), literalCount + distanceCount);
    return {
      literals: buildTable(lengths.subarray(0, literalCount)),
      distances: buildTable(lengths.subarray(literalCount)),
    };
  }

  private readLengths(table: CodeTable, count: number): Uint8Array {
    const lengths = new Uint8Array(count);
    let at = 0;
    while (at < count) {
      const symbol = this.symbol(table);
      if (symbol < 16) {
        lengths[at++] = symbol;
        continue;
      }
      if (symbol === 16 && at === 0) throw new Stop('corrupt');
      const value = symbol === 16 ? lengths[at - 1]! : 0;
      const repeat = symbol === 16 ? 3 + this.take(2) : symbol === 17 ? 3 + this.take(3) : 11 + this.take(7);
      if (at + repeat > count) throw new Stop('corrupt');
      lengths.fill(value, at, at + repeat);
      at += repeat;
    }
    return lengths;
  }

  private compressed(tables: { literals: CodeTable; distances: CodeTable }): void {
    for (;;) {
      const symbol = this.symbol(tables.literals);
      if (symbol === END_OF_BLOCK) return;
      if (symbol < END_OF_BLOCK) {
        if (this.length === this.output.length) this.reserve(1);
        this.output[this.length++] = symbol;
        continue;
      }
      const lengthBase = LENGTH_BASE[symbol - 257];
      if (lengthBase === undefined) throw new Stop('corrupt');
      const length = lengthBase + this.take(LENGTH_EXTRA[symbol - 257]!);
      const distanceSymbol = this.symbol(tables.distances);
      const distanceBase = DISTANCE_BASE[distanceSymbol];
      if (distanceBase === undefined) throw new Stop('corrupt');
      this.copy(length, distanceBase + this.take(DISTANCE_EXTRA[distanceSymbol]!));
    }
  }

  private copy(length: number, distance: number): void {
    if (distance > this.length) throw new Stop('corrupt');
    this.reserve(length);
    const { output } = this;
    let to = this.length;
    let from = to - distance;
    for (const end = to + length; to < end; ) output[to++] = output[from++]!;
    this.length = to;
  }

  private symbol(table: CodeTable): number {
    this.fill();
    const entry = table.entries[this.bitBuffer & (table.entries.length - 1)]!;
    const length = entry & 15;
    if (length === 0) throw new Stop(this.bitCount < table.bits ? 'truncated' : 'corrupt');
    if (length > this.bitCount) throw new Stop('truncated');
    this.bitBuffer >>>= length;
    this.bitCount -= length;
    return entry >> 4;
  }

  private take(count: number): number {
    if (count === 0) return 0;
    this.fill();
    if (count > this.bitCount) throw new Stop('truncated');
    const value = this.bitBuffer & ((1 << count) - 1);
    this.bitBuffer >>>= count;
    this.bitCount -= count;
    return value;
  }

  private fill(): void {
    while (this.bitCount < MAX_CODE_BITS && this.position < this.input.length) {
      this.bitBuffer |= this.input[this.position++]! << this.bitCount;
      this.bitCount += 8;
    }
  }

  private reserve(extra: number): void {
    const needed = this.length + extra;
    if (needed > this.maxBytes) throw new Stop('too-large');
    if (needed <= this.output.length) return;
    const grown = new Uint8Array(Math.min(this.maxBytes, Math.max(needed, this.output.length * 2)));
    grown.set(this.output.subarray(0, this.length));
    this.output = grown;
  }
}

export function inflateRaw(input: Uint8Array, maxBytes: number): InflateResult {
  return new Inflater(input, maxBytes).run();
}

export function looksLikeZlib(input: Uint8Array): boolean {
  if (input.length < 2) return false;
  const method = input[0]!;
  const flags = input[1]!;
  return (method & 15) === 8 && method >> 4 <= 7 && ((method << 8) | flags) % 31 === 0 && (flags & 32) === 0;
}

const ZLIB_HEADER_BYTES = 2;
const ZLIB_CHECKSUM_BYTES = 4;

/** Decodes a zlib stream, checksum included. The caller has already looked at `looksLikeZlib`. */
export function inflateZlib(input: Uint8Array, maxBytes: number): InflateResult {
  const raw = inflateRaw(input.subarray(ZLIB_HEADER_BYTES), maxBytes);
  const end = ZLIB_HEADER_BYTES + raw.consumed;
  if (raw.status !== 'ok') return { ...raw, consumed: end };
  if (end + ZLIB_CHECKSUM_BYTES > input.length) return { ...raw, status: 'truncated', consumed: input.length };
  const expected = new DataView(input.buffer, input.byteOffset + end, ZLIB_CHECKSUM_BYTES).getUint32(0);
  const status = adler32(raw.bytes) === expected ? 'ok' : 'corrupt';
  return { bytes: raw.bytes, status, consumed: end + ZLIB_CHECKSUM_BYTES };
}

function adler32(bytes: Uint8Array): number {
  const chunk = 3800; // the most bytes that can be summed before the 32-bit sums need the modulo
  let a = 1;
  let b = 0;
  for (let start = 0; start < bytes.length; start += chunk) {
    const end = Math.min(bytes.length, start + chunk);
    for (let i = start; i < end; i++) {
      a += bytes[i]!;
      b += a;
    }
    a %= 65521;
    b %= 65521;
  }
  return ((b << 16) | a) >>> 0;
}
