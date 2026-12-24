/** The part of the protobuf wire format that SVGA needs: varints, 32-bit floats and length-delimited fields. */

export type DamageReason = 'truncated' | 'malformed';

export class ProtobufError extends Error {
  constructor(readonly reason: DamageReason) {
    super(`protobuf data is ${reason}`);
  }
}

const WIRE_VARINT = 0;
const WIRE_FIXED64 = 1;
const WIRE_LENGTH = 2;
const WIRE_FIXED32 = 5;
const MAX_VARINT_BYTES = 10;

const text = new TextDecoder();

export class ProtobufReader {
  /** Number of the field that `next()` has just found. */
  field = 0;
  private wire = 0;
  private position = 0;
  private readonly view: DataView;

  constructor(private readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  /** Moves to the next field; false at the end of the message. */
  next(): boolean {
    if (this.position >= this.bytes.length) return false;
    const key = this.varint();
    this.field = Math.floor(key / 8);
    this.wire = key % 8;
    if (this.field === 0) throw new ProtobufError('malformed');
    return true;
  }

  skip(): void {
    if (this.wire === WIRE_VARINT) this.varint();
    else if (this.wire === WIRE_FIXED64) this.advance(8);
    else if (this.wire === WIRE_LENGTH) this.advance(this.varint());
    else if (this.wire === WIRE_FIXED32) this.advance(4);
    else throw new ProtobufError('malformed');
  }

  /** int32 / enum value. A field of another wire type is skipped and reads as 0, as an unknown field would. */
  int32(): number {
    if (this.wire !== WIRE_VARINT) return this.skipTo(0);
    let low = 0;
    for (let i = 0; i < MAX_VARINT_BYTES; i++) {
      const byte = this.byte();
      if (i < 5) low |= (byte & 0x7f) << (7 * i);
      if (byte < 0x80) return low | 0;
    }
    throw new ProtobufError('malformed');
  }

  float(): number {
    if (this.wire !== WIRE_FIXED32) return this.skipTo(0);
    const at = this.position;
    this.advance(4);
    return this.view.getFloat32(at, true);
  }

  /** A view into the source, not a copy. */
  data(): Uint8Array {
    if (this.wire !== WIRE_LENGTH) return this.skipTo(new Uint8Array(0));
    const size = this.varint();
    const start = this.position;
    this.advance(size);
    return this.bytes.subarray(start, start + size);
  }

  string(): string {
    return text.decode(this.data());
  }

  message(): ProtobufReader {
    return new ProtobufReader(this.data());
  }

  private skipTo<T>(value: T): T {
    this.skip();
    return value;
  }

  private varint(): number {
    let value = 0;
    let scale = 1;
    for (let i = 0; i < MAX_VARINT_BYTES; i++) {
      const byte = this.byte();
      value += (byte & 0x7f) * scale;
      if (byte < 0x80) return value;
      scale *= 128;
    }
    throw new ProtobufError('malformed');
  }

  private byte(): number {
    const byte = this.bytes[this.position];
    if (byte === undefined) throw new ProtobufError('truncated');
    this.position++;
    return byte;
  }

  private advance(count: number): void {
    if (this.position + count > this.bytes.length) throw new ProtobufError('truncated');
    this.position += count;
  }
}
