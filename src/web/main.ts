import type { Analysis } from '../core/analysis.js';
import { isPresetName } from '../core/budgets.js';
import { formatBytes, label } from '../core/format.js';
import { inspectDetailed, type Report } from '../core/inspect.js';
import { DEFAULT_LIMITS } from '../core/limits.js';
import { byId } from './dom.js';
import { buildFacts, buildFindings, describeVerdict, fillSprites, writeMessage, type SpriteActions } from './report-view.js';
import { decodePictures, Stage } from './stage.js';
import { drawTimeline } from './timeline.js';

/** Above this a browser tab may crash, so playing has to be asked for. */
const SAFE_MEMORY = 600 * 1024 * 1024;
const BACKGROUNDS = ['dark', 'light', 'checker'] as const;

const ui = {
  body: document.body,
  fileInput: byId('file', HTMLInputElement),
  openButtons: document.querySelectorAll<HTMLButtonElement>('.open'),
  status: byId('status', HTMLElement),
  fileName: byId('file-name', HTMLElement),
  area: byId('area', HTMLElement),
  canvas: byId('canvas', HTMLCanvasElement),
  notice: byId('notice', HTMLElement),
  playAnyway: byId('play-anyway', HTMLButtonElement),
  strip: byId('strip', HTMLCanvasElement),
  scrubber: byId('scrubber', HTMLInputElement),
  position: byId('position', HTMLElement),
  play: byId('play', HTMLButtonElement),
  back: byId('back', HTMLButtonElement),
  forward: byId('forward', HTMLButtonElement),
  sound: byId('sound', HTMLButtonElement),
  backgrounds: document.querySelectorAll<HTMLInputElement>('input[name=background]'),
  preset: byId('preset', HTMLSelectElement),
  verdict: byId('verdict', HTMLElement),
  copy: byId('copy', HTMLButtonElement),
  findings: byId('findings', HTMLElement),
  facts: byId('facts', HTMLElement),
  sprites: byId('sprites', HTMLElement),
};

interface OpenFile {
  readonly name: string;
  readonly bytes: Uint8Array;
  report: Report;
  readonly analysis: Analysis | null;
}

let current: OpenFile | null = null;
let pinned: readonly number[] = [];
let opening = 0;

const stage = new Stage(ui.canvas, ui.area, showPosition);

const actions: SpriteActions = {
  preview: (sprites) => stage.outline(sprites.length > 0 ? sprites : pinned),
  pin: ([sprite]) => {
    pinned = sprite === undefined || pinned[0] === sprite ? [] : [sprite];
    for (const button of ui.sprites.querySelectorAll<HTMLButtonElement>('button[data-sprite]')) {
      button.setAttribute('aria-pressed', String(Number(button.dataset['sprite']) === pinned[0]));
    }
    showSprite(pinned[0]);
    stage.outline(pinned);
  },
};

/** Goes to the first frame that shows the sprite, unless it is visible already. */
function showSprite(index: number | undefined): void {
  const use = index === undefined ? undefined : current?.analysis?.sprites[index];
  if (!use || use.firstVisibleFrame < 0) return;
  if (!((use.sprite.frames[stage.frame]?.alpha ?? 0) > 0)) stage.seek(use.firstVisibleFrame);
}

async function openFile(file: File): Promise<void> {
  const turn = ++opening;
  ui.status.textContent = `Reading ${file.name}`;
  const bytes = new Uint8Array(await file.slice(0, DEFAULT_LIMITS.maxFileBytes + 1).arrayBuffer());
  await new Promise((resolve) => setTimeout(resolve)); // lets the status appear before the work starts
  if (turn !== opening) return;
  const { report, analysis } = inspectDetailed(bytes, { preset: chosenPreset() });
  current = { name: file.name, bytes, report, analysis };
  pinned = [];
  stage.clear();
  ui.body.dataset['state'] = 'open';
  ui.fileName.textContent = file.name;
  document.title = `${file.name} - svga-check`;
  showReport(current);
  ui.status.textContent = `${file.name}: ${describeVerdict(report)}`;
  await showAnimation(current, turn, false);
}

async function showAnimation({ analysis }: OpenFile, turn: number, isForced: boolean): Promise<void> {
  const isTooHeavy = analysis !== null && analysis.decodedBytes > SAFE_MEMORY && !isForced;
  const isDrawable = analysis !== null && analysis.movie.width > 0 && analysis.movie.height > 0;
  ui.playAnyway.hidden = !isTooHeavy;
  ui.notice.textContent = isTooHeavy
    ? `The pictures need ${formatBytes(analysis.decodedBytes)} of memory. That can crash this tab.`
    : isDrawable ? '' : 'There is nothing to play in this file.';
  ui.area.dataset['drawable'] = String(isDrawable && !isTooHeavy);
  updateControls();
  if (!analysis || !isDrawable || isTooHeavy) return;
  const bitmaps = await decodePictures(analysis.movie, analysis.pictures.keys());
  if (turn !== opening) return bitmaps.forEach((bitmap) => bitmap.close());
  stage.show(analysis.movie, bitmaps);
  updateControls();
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) stage.play();
}

function updateControls(): void {
  const { movie } = stage;
  ui.play.disabled = !stage.canPlay;
  for (const control of [ui.back, ui.forward, ui.scrubber]) control.disabled = !movie || movie.frames < 2;
  ui.scrubber.max = String(Math.max(0, (movie?.frames ?? 1) - 1));
  ui.sound.hidden = !movie || movie.audios.length === 0;
  drawStrip();
  showPosition();
}

function drawStrip(): void {
  if (current?.analysis) drawTimeline(ui.strip, current.analysis, current.report.budgets.maxDrawnSprites);
  else ui.strip.width = 0;
}

function showPosition(): void {
  const { movie, frame, isPlaying } = stage;
  const drawn = current?.analysis?.drawnPerFrame[frame] ?? 0;
  ui.play.textContent = isPlaying ? 'Pause' : 'Play';
  ui.position.textContent = movie ? `Frame ${frame} of ${Math.max(0, movie.frames - 1)}, ${drawn} drawn` : '';
  ui.scrubber.value = String(frame);
  ui.scrubber.setAttribute('aria-valuetext', `Frame ${frame}, ${drawn} sprites drawn`);
}

function showReport({ report, analysis }: OpenFile): void {
  ui.verdict.textContent = describeVerdict(report);
  ui.verdict.dataset['verdict'] = report.verdict;
  ui.findings.replaceChildren(...buildFindings(report.findings, actions));
  ui.facts.replaceChildren(...(report.facts ? buildFacts(report.facts) : []));
  ui.copy.hidden = report.verdict === 'ok';
  if (analysis) fillSprites(ui.sprites, analysis, actions);
  else ui.sprites.replaceChildren();
  ui.body.dataset['readable'] = String(analysis !== null);
}

const chosenPreset = () => (isPresetName(ui.preset.value) ? ui.preset.value : 'default');

function checkAgain(): void {
  if (!current) return;
  current.report = inspectDetailed(current.bytes, { preset: chosenPreset() }).report;
  showReport(current);
  drawStrip();
}

async function copyMessage(): Promise<void> {
  if (!current) return;
  const text = writeMessage(label(current.name), current.report);
  const isCopied = await navigator.clipboard.writeText(text).then(() => true, () => false);
  ui.status.textContent = ui.copy.textContent = isCopied ? 'Copied' : 'The browser did not allow copying';
  setTimeout(() => (ui.copy.textContent = 'Copy for the designer'), 2000);
}

function setBackground(value: string): void {
  ui.area.dataset['background'] = value;
  for (const option of ui.backgrounds) option.checked = option.value === value;
}

async function toggleSound(): Promise<void> {
  await stage.sound.turn(!stage.sound.isOn);
  ui.sound.textContent = stage.sound.isOn ? 'Sound on' : 'Sound off';
  ui.sound.setAttribute('aria-pressed', String(stage.sound.isOn));
}

const togglePlay = (): void => (stage.isPlaying ? stage.pause() : stage.play());

const KEYS: Readonly<Record<string, () => void>> = {
  ' ': togglePlay,
  ArrowLeft: () => stage.step(-1),
  ArrowRight: () => stage.step(1),
  Home: () => stage.seek(0),
  End: () => stage.seek(Number.MAX_SAFE_INTEGER),
  b: () => setBackground(BACKGROUNDS[(BACKGROUNDS.findIndex((name) => name === ui.area.dataset['background']) + 1) % BACKGROUNDS.length]!),
  m: () => void (ui.sound.hidden || toggleSound()),
  Escape: () => actions.pin([]),
};

function onKey(event: KeyboardEvent): void {
  if (!stage.movie || event.ctrlKey || event.metaKey || event.altKey) return;
  const target = event.target as Element;
  const isScrubber = target === ui.scrubber;
  if (!isScrubber && target.closest('input, select')) return;
  if (event.key === ' ' && target.closest('button, summary, a')) return; // the space bar presses these
  const action = KEYS[event.key];
  if (!action) return;
  event.preventDefault();
  action();
}

function connect(): void {
  for (const button of ui.openButtons) button.addEventListener('click', () => ui.fileInput.click());
  ui.fileInput.addEventListener('change', () => {
    const [file] = ui.fileInput.files ?? [];
    ui.fileInput.value = '';
    if (file) void openFile(file);
  });
  addEventListener('dragover', (event) => {
    event.preventDefault();
    ui.body.dataset['dragging'] = 'true';
  });
  addEventListener('dragleave', (event) => {
    if (!event.relatedTarget) delete ui.body.dataset['dragging'];
  });
  addEventListener('drop', (event) => {
    event.preventDefault();
    delete ui.body.dataset['dragging'];
    const [file] = event.dataTransfer?.files ?? [];
    if (file) void openFile(file);
  });
  addEventListener('keydown', onKey);
  addEventListener('resize', drawStrip);
  ui.canvas.addEventListener('contextmenu', (event) => event.preventDefault()); // looking only, no saving of pictures
  ui.play.addEventListener('click', togglePlay);
  ui.back.addEventListener('click', () => stage.step(-1));
  ui.forward.addEventListener('click', () => stage.step(1));
  ui.sound.addEventListener('click', () => void toggleSound());
  ui.scrubber.addEventListener('input', () => stage.seek(Number(ui.scrubber.value)));
  ui.scrubber.addEventListener('pointerdown', () => stage.pause());
  for (const option of ui.backgrounds) option.addEventListener('change', () => setBackground(option.value));
  ui.preset.addEventListener('change', checkAgain);
  ui.copy.addEventListener('click', () => void copyMessage());
  ui.playAnyway.addEventListener('click', () => current && void showAnimation(current, opening, true));
}

connect();
