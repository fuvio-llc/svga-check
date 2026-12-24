import type { Rule } from './rule.js';

const never = (): null => null;

/** Raised while the file is opened, before there is anything to run a check on. */
export const FILE_RULES: readonly Rule[] = [
  {
    id: 'not-svga',
    level: 'error',
    title: 'This is not an SVGA file',
    why: 'SVGA 2.x is zlib data, SVGA 1.x a zip archive. This file is neither, so no player opens it.',
    ask: 'Send the file again. If it came from a server, look at what the server really answered.',
    check: never,
  },
  {
    id: 'file-damaged',
    level: 'error',
    title: 'The file is damaged',
    why: 'It was cut off or changed after the export. Players reject it, or play only a part. The rest of this report covers what could still be read.',
    ask: 'Send the file again, best inside a zip archive, and compare the file size on both sides.',
    check: never,
  },
  {
    id: 'file-too-large',
    level: 'error',
    title: 'The file unpacks to more than this tool reads',
    why: 'Either something went wrong in the export, or the file was made to exhaust the memory of the reader.',
    ask: 'Do not put this file into an app before you know why it is so large.',
    check: never,
  },
];
