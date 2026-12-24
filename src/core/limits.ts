/** Hard stops that keep a hostile or broken file from eating the machine. Real files stay far below them. */
export interface Limits {
  /** Largest file that is read at all. */
  readonly maxFileBytes: number;
  /** Most bytes the file may unpack to. */
  readonly maxInflatedBytes: number;
  /** Most sprite frames plus vector shapes that are read. An empty frame costs 2 bytes in the file, but far more here. */
  readonly maxFrameEntries: number;
  /** Most pictures, sounds, sprites or archive entries, each. */
  readonly maxItems: number;
}

const MB = 1024 * 1024;

export const DEFAULT_LIMITS: Limits = {
  maxFileBytes: 128 * MB,
  maxInflatedBytes: 256 * MB,
  maxFrameEntries: 1_000_000,
  maxItems: 20_000,
};

export class LimitError extends Error {
  constructor(readonly what: string) {
    super(`the file holds more than this tool reads: ${what}`);
  }
}

/** Counts what has been read so far and stops the read at the limit. */
export class Meter {
  private frameEntries = 0;
  private items = 0;

  constructor(private readonly limits: Limits) {}

  frameEntry(): void {
    if (++this.frameEntries > this.limits.maxFrameEntries) {
      throw new LimitError(`more than ${this.limits.maxFrameEntries} sprite frames and shapes`);
    }
  }

  item(): void {
    if (++this.items > this.limits.maxItems) throw new LimitError(`more than ${this.limits.maxItems} pictures and sprites`);
  }
}
