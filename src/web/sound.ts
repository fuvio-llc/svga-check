import type { AudioTrack, Movie } from '../core/movie.js';

interface LoadedTrack {
  readonly track: AudioTrack;
  readonly sound: AudioBuffer;
  source: AudioBufferSourceNode | null;
}

/** Plays the sounds of a movie in step with its frames. Silent until the person turns the sound on. */
export class Sound {
  private context: AudioContext | null = null;
  private tracks: LoadedTrack[] = [];
  private movie: Movie | null = null;
  private loading = 0;
  isOn = false;

  load(movie: Movie): void {
    this.stop();
    this.movie = movie;
    this.tracks = [];
    this.loading++;
    if (this.isOn) void this.prepare();
  }

  async turn(on: boolean): Promise<void> {
    this.isOn = on;
    if (!on) return this.stop();
    if (this.tracks.length === 0) await this.prepare();
    await this.context?.resume();
  }

  /** Called for every frame that is shown. */
  follow(frame: number, isPlaying: boolean): void {
    for (const loaded of this.tracks) {
      const { startFrame, endFrame } = loaded.track;
      const isWanted = this.isOn && isPlaying && frame >= startFrame && frame < endFrame;
      if (isWanted && !loaded.source) this.start(loaded, frame - startFrame);
      else if (!isWanted && loaded.source) stopTrack(loaded);
    }
  }

  stop(): void {
    this.tracks.forEach(stopTrack);
  }

  private async prepare(): Promise<void> {
    const { movie } = this;
    if (!movie || movie.audios.length === 0) return;
    const turn = this.loading;
    const context = (this.context ??= new AudioContext());
    const tracks = await Promise.all(movie.audios.map((track) => decode(context, track, movie.assets.get(track.key))));
    if (turn === this.loading) this.tracks = tracks.filter((track) => track !== null);
  }

  private start(loaded: LoadedTrack, framesLate: number): void {
    const { context, movie } = this;
    if (!context || !movie || movie.fps <= 0) return;
    const offset = Math.max(0, loaded.track.startTime / 1000 + framesLate / movie.fps);
    const source = context.createBufferSource();
    source.buffer = loaded.sound;
    source.connect(context.destination);
    source.start(0, offset);
    loaded.source = source;
  }
}

function stopTrack(loaded: LoadedTrack): void {
  loaded.source?.stop();
  loaded.source = null;
}

async function decode(context: AudioContext, track: AudioTrack, bytes: Uint8Array | undefined): Promise<LoadedTrack | null> {
  if (!bytes) return null;
  try {
    return { track, sound: await context.decodeAudioData(bytes.slice().buffer), source: null };
  } catch {
    return null; // the report already says that the sound is broken
  }
}
