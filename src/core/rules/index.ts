import { AUDIO_RULES } from './audio.js';
import { FILE_RULES } from './file.js';
import { MOVIE_RULES } from './movie.js';
import { PICTURE_RULES } from './pictures.js';
import { PLAYER_RULES } from './players.js';
import type { Rule } from './rule.js';

export { FILE_RULES };

/** Rules that run on every file that could be opened, at least in part. */
export const RULES: readonly Rule[] = [...MOVIE_RULES, ...PICTURE_RULES, ...AUDIO_RULES, ...PLAYER_RULES];

export const ALL_RULES: readonly Rule[] = [...FILE_RULES, ...RULES];
