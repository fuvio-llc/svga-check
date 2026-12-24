import type { AssetInfo } from '../asset.js';
import { label, plural } from '../format.js';
import type { AudioTrack } from '../movie.js';
import { SOURCES } from '../sources.js';
import type { Hit, Rule, RuleContext } from './rule.js';

function reportTracks(tracks: readonly AudioTrack[], message: (count: string) => string, detail = describeRange): Hit | null {
  if (tracks.length === 0) return null;
  return { message: message(plural(tracks.length, 'sound')), items: tracks.map((track) => `"${label(track.key)}"${detail(track)}`) };
}

const describeRange = ({ startFrame, endFrame }: AudioTrack): string => ` frames ${startFrame} to ${endFrame}`;
const noDetail = (): string => '';

function infoOf({ analysis }: RuleContext, track: AudioTrack): AssetInfo | undefined {
  return analysis.assets.get(track.key);
}

const audioMissing: Rule = {
  id: 'audio-missing',
  level: 'error',
  title: 'A sound is listed, but its data is not in the file',
  why: 'It stays silent. On Android it is worse when the file has another sound that does work: the player waits until all listed sounds are loaded, so the animation never starts.',
  ask: 'Export again with the sound included, or without the sound layer.',
  players: ['Android'],
  sources: [SOURCES.androidAudioCount],
  check: (context) =>
    reportTracks(
      context.analysis.movie.audios.filter((track) => infoOf(context, track)?.kind !== 'audio'),
      (count) => `${count} without data`,
      noDetail,
    ),
};

const audioLength: Rule = {
  id: 'audio-length-zero',
  level: 'error',
  title: 'The length of a sound is written as zero',
  why: 'The Android player does not load such a sound, but still waits for it: the animation never starts.',
  ask: 'Export again with a current exporter, so that the length of the sound is written.',
  players: ['Android'],
  sources: [SOURCES.androidAudioLength, SOURCES.androidAudioCount],
  check: (context) =>
    reportTracks(
      context.analysis.movie.audios.filter((track) => track.totalTime === 0 && isLoadedByAndroid(context, track)),
      (count) => `${count} with length 0`,
      noDetail,
    ),
};

/** The Android player looks for an ID3 tag or for the exact bytes FF FB 94. */
function isLoadedByAndroid({ analysis }: RuleContext, { key }: AudioTrack): boolean {
  const start = analysis.movie.assets.get(key)?.subarray(0, 3).join();
  return start === '73,68,51' || start === '255,251,148';
}

const audioRange: Rule = {
  id: 'audio-range',
  level: 'warning',
  title: 'A sound plays outside the animation',
  why: 'A sound starts at its first frame and is stopped at its last one. Outside the animation, or with an end before the start, it is not heard or is cut off.',
  ask: 'Let the sound start and end within the length of the animation.',
  check: ({ analysis: { movie } }) =>
    reportTracks(
      movie.audios.filter(
        ({ startFrame, endFrame }) => startFrame < 0 || startFrame >= movie.frames || endFrame > movie.frames || endFrame <= startFrame,
      ),
      (count) => `${count} outside frames 0 to ${movie.frames}`,
    ),
};

const audioFormat: Rule = {
  id: 'audio-format',
  level: 'warning',
  title: 'Not every player recognises this sound',
  why: 'iOS and SVGAPlayer-Web only take a sound that starts with an ID3 tag, Android also takes one other kind of MP3. Without the tag the animation is silent there.',
  ask: 'Save the sound as MP3 with an ID3 tag (any title is enough).',
  players: ['iOS', 'Android', 'SVGAPlayer-Web'],
  sources: [SOURCES.iosAudioType, SOURCES.androidAudioType, SOURCES.webAudioType],
  check: (context) =>
    reportTracks(
      context.analysis.movie.audios.filter((track) => {
        const info = infoOf(context, track);
        return info?.kind === 'audio' && info.format !== 'mp3-id3';
      }),
      (count) => `${count} without an ID3 tag`,
      noDetail,
    ),
};

const audioWebLite: Rule = {
  id: 'audio-web-lite',
  level: 'info',
  title: 'SVGAPlayer-Web-Lite has trouble with sound',
  why: 'It never plays sound. The version on npm (svga 2.1.1) also tries to decode the sound as a picture and rejects the whole file; the later source code skips it when its name starts with "audio".',
  ask: 'If you use that player: ask for a second file without sound.',
  players: ['SVGAPlayer-Web-Lite'],
  sources: [SOURCES.webLiteAudio],
  check: ({ analysis }) => {
    const count = [...analysis.assets.values()].filter(({ kind }) => kind === 'audio').length;
    return count > 0 ? { message: `the file contains ${plural(count, 'sound')}` } : null;
  },
};

const audioUnused: Rule = {
  id: 'audio-unused',
  level: 'warning',
  title: 'A sound is in the file, but is never played',
  why: 'Without an entry that says when it starts, no player plays it. It is only downloaded.',
  ask: 'Export again with the sound on the timeline, or without it.',
  check: ({ analysis }) => {
    const played = new Set(analysis.movie.audios.map(({ key }) => key));
    const found = [...analysis.assets].filter(([key, { kind }]) => kind === 'audio' && !played.has(key));
    if (found.length === 0) return null;
    return { message: `${plural(found.length, 'sound')} never played`, items: found.map(([key]) => `"${label(key)}"`) };
  },
};

export const AUDIO_RULES: readonly Rule[] = [audioMissing, audioLength, audioRange, audioFormat, audioUnused, audioWebLite];
