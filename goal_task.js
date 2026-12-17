/*
 * Goal-setting fishing task (PsychoJS). Parameters: goal_task_config.js. Schedule: schedule_CURRENT/ (tools/add_designed_events.py).
 *
 *   Session  : welcome -> tutorial (instructions on the game, one at a time; ?tutorial=slides: the former slides and
 *              guided screens) -> practice (3 spots, one day each)
 *              -> comprehension quiz -> "Your fishing expedition begins!" -> main task -> end
 *   Main task: 9 fishing spots (megablocks, one background each); a spot ends after the day during which the session
 *              reaches its `ends_at_trial` (megablocks.csv). When the expedition time (session trials) is over, the game stops
 *              and the net is lost.
 *   Day      : (block) trial 1 -> goal setting (seeing trial 2) -> trials, with a "keep fishing or leave?" probe after trial 3, 5,
 *              7... -> end of the day (goal reached / left / 20-catch limit) -> end-of-day ratings.
 *   Trial    : choice screen -> catch (the net is emptied first if the creature changed) -> fish again.
 *
 * Participant id: an anonymous code drawn at random at each opening (e.g. P-7K3QX9MD), saved in the data file.
 * URL options (testing):  ?participant=XYZ  uses XYZ as the id instead;  ?auto=1  plays automatically;
 *   ?fast=1  shortens all durations;  ?speed=2  twice as fast;  ?megablock=N  skips the instructions, the practice
 *   and the quiz and starts at spot N (with &day=D: at its day D);  ?practice=1  starts at the practice;  ?quiz=1  starts at the quiz;
 *   ?envorder=3,1,2,...  imposes the order of the backgrounds.
 *
 * Each screen is an async function awaited by runSession, in the order of the task.
 */

import { core, util, visual } from './lib/psychojs-2024.1.0.js';
import { CONFIG } from './goal_task_config.js';

const { PsychoJS } = core;
const { Scheduler } = util;

const URL_PARAMS = new URLSearchParams(window.location.search);
const AUTO = URL_PARAMS.get('auto') === '1';
const SPEED_UP = Number(URL_PARAMS.get('speed')) > 0 ? Number(URL_PARAMS.get('speed')) : null;
const FAST = SPEED_UP ? false : URL_PARAMS.has('fast') ? URL_PARAMS.get('fast') === '1' : AUTO;  // auto is fast unless fast=0
const SPEED = SPEED_UP ? 1 / SPEED_UP : FAST ? 0.02 : 1;  // multiplies every duration

const expName = 'goal_task';
/** Anonymous participant code: 'P-' + 8 random characters (no 0/O, 1/I/L, to be read and copied without errors). */
function anonymousId() {
  const letters = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const random = crypto.getRandomValues(new Uint32Array(8));
  return `P-${Array.from(random, (n) => letters[n % letters.length]).join('')}`;
}
const expInfo = { participant: URL_PARAMS.get('participant') || anonymousId() };

// ======================================================================================
// PsychoJS set-up
// ======================================================================================

const psychoJS = new PsychoJS({ debug: false, saveResults: false });  // the data are saved by quitAndSave
window.psychoJS = psychoJS;  // for checking in the browser console
psychoJS.openWindow({
  fullscr: !AUTO,
  color: new util.Color([-0.24, -0.01, 0.18]),
  units: 'norm',
  waitBlanking: true,
});

const flowScheduler = new Scheduler(psychoJS);
psychoJS.schedule(flowScheduler);  // no participant dialog: the id is given automatically

// Full screen at the first click or key press (the welcome screen): browsers allow it only in reply to the
// participant's action, which the OK of the participant dialog used to provide.
function enterFullscreenOnce() {
  document.removeEventListener('pointerdown', enterFullscreenOnce, true);
  document.removeEventListener('keydown', enterFullscreenOnce, true);
  const root = document.documentElement;
  if (!document.fullscreenElement && !document.webkitFullscreenElement) {
    (root.requestFullscreen || root.webkitRequestFullscreen)?.call(root)?.catch?.(() => {});
  }
}
if (!AUTO) {
  document.addEventListener('pointerdown', enterFullscreenOnce, true);
  document.addEventListener('keydown', enterFullscreenOnce, true);
}

// The task runs in runSession; this scheduler only advances it one frame at a time.
let frameWaiters = [];
let sessionStatus = 'running';
flowScheduler.add(() => {
  expInfo.date = util.MonotonicClock.getDateStr();
  expInfo.expName = expName;
  psychoJS.experiment.dataFileName = `data/${expInfo.participant}_${expName}_${expInfo.date}`;
  runSession().then(
    () => { sessionStatus = 'finished'; },
    (error) => { console.error(error); sessionStatus = 'error'; quitAndSave(`Error: ${error}`, false); },
  );
  return Scheduler.Event.NEXT;
});
flowScheduler.add(() => {
  if (psychoJS.eventManager.getKeys({ keyList: ['escape'] }).length > 0) {
    sessionStatus = 'escaped';
    quitAndSave('The task was stopped (Escape).', false);
    return Scheduler.Event.QUIT;
  }
  const waiters = frameWaiters;
  frameWaiters = [];
  waiters.forEach((resolve) => resolve());
  return sessionStatus === 'running' ? Scheduler.Event.FLIP_REPEAT : Scheduler.Event.NEXT;
});

// ---- images (all downloaded before the task starts) ---------------------------------

const IMAGES = {
  plainSea: 'images/sea_plain.png',
  net: 'images/fishing_net_icon.png',    // small copy of fishing_net.png (a large image shown small aliases)
  bag: 'images/money_bag.png',
  merchant: 'images/merchant_boat.png',
  ripple: 'images/ripple.png',
  // tools/make_button_icons.py
  sunrise: 'images/icons/sunrise.png',
  leave: 'images/icons/leave.png',
  leaveArrow: 'images/icons/leave_arrow.png',   // the orange arrow of leave.png: leave, on the keep fishing / leave screen
  check: 'images/icons/check.png',
  pin: 'images/icons/pin.png',
  sliderMarker: 'images/icons/slider_marker.png',
  netGlow: 'images/net_glow.png',
  ...CONFIG.optionImages,
};
const backgroundFile = (environment) => `${CONFIG.environmentFolder}/${environment.background}`;
// Instruction slides, in the order they appear (images/instructions/<NN>_<key>.jpg, NN = place in SLIDES, from
// instructions.pptx; same order as ORDER in tools/slides/make_instruction_pptx.py).
const SLIDES = ['trip', 'creatures', 'bars', 'net', 'one_type', 'slight_1', 'slight_2', 'larger_1', 'larger_2',
  'switch_best', 'goal_1', 'goal_2', 'goal_3', 'goal_time', 'trip_time', 'sell', 'leave', 'day_limit', 'spot', 'feelings',
  'trend_rating', 'goal_rating', 'recap', 'practice', 'start'];
const slidePath = (key) => `images/instructions/${String(SLIDES.indexOf(key) + 1).padStart(2, '0')}_${key}.jpg`;
const PRACTICE_SPOTS = CONFIG.practiceSpots.map((name) => {
  const spot = CONFIG.environments.find((environment) => environment.name === name);
  if (!spot) throw new Error(`practice spot ${name} is not in CONFIG.environments`);
  return spot;
});
const IMAGE_FILES = [...new Set([...SLIDES.map(slidePath), ...Object.values(IMAGES), ...CONFIG.quiz.map((q) => q.image),
  ...[...CONFIG.environments, CONFIG.tutorialEnvironment].map(backgroundFile)])];
psychoJS.start({ expName, expInfo, resources: IMAGE_FILES.map((path) => ({ name: path, path })) });

// ======================================================================================
// Small helpers: waiting, drawing, clicking, data
// ======================================================================================

const now = () => performance.now() / 1000;
const nextFrame = () => new Promise((resolve) => frameWaiters.push(resolve));

async function wait(seconds) {
  const end = now() + seconds * SPEED;
  do { await nextFrame(); } while (now() < end);
}

const WHITE = new util.Color('white');
const GAIN_COLOUR = new util.Color([-0.2, 0.85, -0.2]);   // green "+ N" coins
let mouse;
let shown = [];              // stimuli on screen
let backgroundStim = null;
const backgroundStims = {};  // one background image per file, reused

function show(...stims) {
  for (const stim of stims) { stim.setAutoDraw(true); shown.push(stim); }
}

/** Removes a stimulus and frees its memory (setAutoDraw(false) first: release() alone leaves it drawn). */
function destroy(stim) {
  stim.setAutoDraw(false);
  stim.release();
}

/** Removes some stimuli from the screen (the others stay). */
function hide(stims) {
  for (const stim of stims) {
    destroy(stim);
    const i = shown.indexOf(stim);
    if (i >= 0) shown.splice(i, 1);
  }
}

function clearScreen() {
  for (const stim of shown) destroy(stim);
  shown = [];
  if (backgroundStim) backgroundStim.setAutoDraw(false);  // kept for reuse
}

/** Full-screen background image. */
function drawBackgroundImage(file) {
  // kept per window size: PsychoJS resizes only the stimuli on screen, so a background made before the window changed
  // size (e.g. the plain sea of the welcome screen, before full screen) would no longer cover the screen
  const key = `${file}@${psychoJS.window.size.join('x')}`;
  if (!backgroundStims[key]) backgroundStims[key] = makeImage(file, [0, 0], [2, 2]);
  backgroundStim = backgroundStims[key];
  backgroundStim.setAutoDraw(true);
  showPhaseLabel();
}

/** Before the game: 'Tutorial' or 'Practice' in the top left corner of every screen. */
function showPhaseLabel() {
  const label = { tutorial: 'Tutorial', practice: 'Practice' }[state.phase];
  if (label) show(makePanel([-0.86, 0.91], 0.24, 0.1, 0.45), makeText(label, [-0.86, 0.91], 0.055));
}

// Same typography as the instruction slides: white sans-serif with a soft shadow.
const TEXT_FONT = 'Helvetica Neue, Helvetica, Arial, sans-serif';
class SlideText extends visual.TextStim {
  _getTextStyle() {
    const style = super._getTextStyle();
    Object.assign(style, {
      dropShadow: true, dropShadowColor: '#000000', dropShadowAlpha: 0.45,
      dropShadowBlur: 4, dropShadowDistance: 2, dropShadowAngle: Math.PI / 3,
    });
    return style;
  }
}

function makeText(text, pos, height = 0.06, wrapWidth = 1.6, color = WHITE) {
  return new SlideText({
    win: psychoJS.window, text, font: TEXT_FONT, pos, height, wrapWidth, color, units: 'norm',
  });
}

function makeImage(image, pos, size) {
  return new visual.ImageStim({ win: psychoJS.window, image, pos, size, units: 'norm', interpolate: true });
}

/** A filled bar starting at x = `left` (bars grow to the right). */
function makeBar(left, y, length, height, fill, opacity = 1) {
  const width = Math.max(length, 0.0005);
  return new visual.Rect({
    win: psychoJS.window, units: 'norm', pos: [left + width / 2, y], width, height,
    fillColor: new util.Color(fill), lineColor: new util.Color(fill), lineWidth: 0, opacity,
  });
}

/** Dark transparent panel (coins and expedition time). */
function makePanel(pos, width, height, opacity) {
  return new visual.Rect({
    win: psychoJS.window, units: 'norm', pos, width, height,
    fillColor: new util.Color('black'), lineColor: new util.Color('black'), lineWidth: 0, opacity,
  });
}

/** Image drawn on a canvas of width x height (norm units) at screen resolution, cached by `name`. */
const canvasImages = new Map();
async function screenCanvasImage(name, width, height, draw) {
  const [w, h] = psychoJS.window.size;
  const dpr = window.devicePixelRatio || 1;
  const key = [name, width, height, w, h, dpr].join('x');
  if (!canvasImages.has(key)) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width / 2 * w * dpr));
    canvas.height = Math.max(1, Math.round(height / 2 * h * dpr));
    draw(canvas.getContext('2d'), canvas.width, canvas.height, h / 2 * dpr);   // last: pixels per norm y unit
    const image = new Image();
    image.src = canvas.toDataURL('image/png');
    await image.decode();
    canvasImages.set(key, image);
  }
  return canvasImages.get(key);
}

function roundRectPath(ctx, x, y, width, height, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r); ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r); ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

/** Rounded dark panel, as on the instruction slides (PsychoJS has no rounded rectangles). */
async function makeRoundedPanel(pos, width, height, opacity = 0.35) {
  const image = await screenCanvasImage(`panel${opacity}`, width, height, (ctx, cw, ch, unit) => {
    roundRectPath(ctx, 0, 0, cw, ch, Math.min(0.045 * unit, cw / 2, ch / 2));
    ctx.fillStyle = `rgba(0, 0, 0, ${opacity})`;
    ctx.fill();
  });
  return makeImage(image, pos, [width, height]);
}

const css = (rgb) => `rgb(${rgb.map((c) => Math.round((c + 1) * 127.5)).join(',')})`;

/** Keyboard key: light keycap with a darker side below it, and its label (fontPx: size of the label). */
function drawKeycap(ctx, x, y, width, height, label, fontPx) {
  const edge = 0.14 * height;
  roundRectPath(ctx, x, y, width, height, 0.22 * height);
  ctx.fillStyle = '#A9B1B8';
  ctx.fill();
  roundRectPath(ctx, x, y, width, height - edge, 0.22 * height);
  ctx.fillStyle = '#F7F7F7';
  ctx.fill();
  ctx.font = `${fontPx}px ${TEXT_FONT}`;
  ctx.fillStyle = '#2B2B2B';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + width / 2, y + (height - edge) / 2 + 0.04 * fontPx);
}

/** Image stimulus of a canvas drawn at screen resolution; its size on screen is the canvas size. */
async function canvasStim(canvas, pos, dpr) {
  const [w, h] = psychoJS.window.size;
  const image = new Image();
  image.src = canvas.toDataURL('image/png');
  await image.decode();
  return makeImage(image, pos, [canvas.width / (w * dpr) * 2, canvas.height / (h * dpr) * 2]);
}

/**
 * Text with keys drawn as keyboard keys: "Press [Space] to fish again." ([...]: a key). Lines are separated by \n
 * and centred, as makeText; no automatic wrapping.
 */
async function makeRichText(text, pos, height = 0.06, colour = [1, 1, 1]) {
  const [, h] = psychoJS.window.size;
  const dpr = window.devicePixelRatio || 1;
  const fontPx = height * h / 2 * dpr;
  const keyH = 1.42 * fontPx;
  const keyFont = 0.76 * fontPx;
  const lineH = 1.5 * fontPx;
  const pad = 8 * dpr;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const font = `${fontPx}px ${TEXT_FONT}`;
  const lines = text.split('\n').map((line) => line.split(/(\[[^\]]+\]|\*\*[^*]+\*\*)/).filter((part) => part !== '').map((part) => {
    const isKey = part.startsWith('[');
    const bold = part.startsWith('**');
    const label = isKey ? part.slice(1, -1) : bold ? part.slice(2, -2) : part;
    const partFont = bold ? `bold ${font}` : font;
    ctx.font = isKey ? `${keyFont}px ${TEXT_FONT}` : partFont;
    const width = isKey ? Math.max(keyH * 1.1, ctx.measureText(label).width + 0.9 * fontPx) : ctx.measureText(label).width;
    return { isKey, label, width, font: partFont };
  }));
  const lineWidth = (line) => line.reduce((sum, part) => sum + part.width, 0);
  canvas.width = Math.ceil(Math.max(...lines.map(lineWidth)) + 2 * pad);
  canvas.height = Math.ceil(lines.length * lineH + 2 * pad);
  lines.forEach((line, k) => {
    let x = (canvas.width - lineWidth(line)) / 2;
    const middle = pad + (k + 0.5) * lineH;
    for (const part of line) {
      if (part.isKey) {
        drawKeycap(ctx, x, middle - keyH / 2, part.width, keyH, part.label, keyFont);
      } else {
        ctx.save();
        ctx.font = part.font;
        ctx.fillStyle = css(colour);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
        ctx.shadowBlur = 4 * dpr;
        ctx.shadowOffsetX = dpr;
        ctx.shadowOffsetY = 1.7 * dpr;
        ctx.fillText(part.label, x, middle);
        ctx.restore();
      }
      x += part.width;
    }
  });
  return canvasStim(canvas, pos, dpr);
}

/**
 * Button pressed with Space, drawn as a keyboard key with the action on it (e.g. Next). During the tutorial, the
 * first time a button appears, the key says which key it is: "Next → Space". A click on the key works too; the
 * key goes down when pressed. The key stays on screen (moved left if it would pass x = 0.97).
 */
const spaceHintShown = new Set();
async function makeKeyButton(label, pos, height = 0.06, spaceHint = true) {
  const [w, h] = psychoJS.window.size;
  const dpr = window.devicePixelRatio || 1;
  const fontPx = height * h / 2 * dpr;
  let text = label;
  if (spaceHint && state.phase === 'tutorial' && !spaceHintShown.has(label)) {
    spaceHintShown.add(label);
    text = `${label} → Space`;
  }
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  ctx.font = `${fontPx}px ${TEXT_FONT}`;
  canvas.width = Math.ceil(ctx.measureText(text).width + 1.8 * fontPx);
  canvas.height = Math.ceil(1.75 * fontPx);
  drawKeycap(ctx, 0, 0, canvas.width, canvas.height, text, fontPx);
  const halfWidth = canvas.width / (w * dpr);
  const at = [Math.max(-0.97 + halfWidth, Math.min(pos[0], 0.97 - halfWidth)), pos[1]];
  const key = await canvasStim(canvas, at, dpr);
  const rect = new visual.Rect({
    win: psychoJS.window, units: 'norm', pos: at, width: key.size[0], height: key.size[1], fillColor: WHITE,
    lineWidth: 0, opacity: 0,
  });
  rect.press = () => animate(0.18, (e, t) => { key.pos = [at[0], at[1] - 0.007 * Math.sin(Math.PI * t)]; });
  return { rect, parts: [key] };
}

// Next of the instructions: slides: just above the right end of the net gauge (free sea on every slide); quiz: bottom
const makeNextButton = (pos = [0.88, -0.675]) => makeKeyButton('Next  \u2192', pos, 0.06, false);   // right arrow, as on the slides

/** Icon button (IMAGES[icon]) with an invisible clickable area; the icon grows a little under the mouse. */
function makeIconButton(icon, pos, side = 0.2) {
  const [w, h] = psychoJS.window.size;
  const size = [side * h / w, side];                  // square on screen
  const image = makeImage(IMAGES[icon], pos, size);
  const rect = new visual.Rect({
    win: psychoJS.window, units: 'norm', pos, width: size[0], height: size[1], fillColor: WHITE, lineWidth: 0,
    opacity: 0,
  });
  rect.hover = { image, size };
  rect.press = () => pressImage(image, size);
  return { rect, parts: [image] };
}

function showButton(button) { show(button.rect, ...button.parts); }

// ---- keyboard (the mouse works too; the goal and the rating sliders are mouse only). Space: continue / confirm /
// fish again / keep fishing; arrows: creatures (left, up, right), leave (right), slides (next / back); A, B, C: quiz
// answers.
const KEY = { space: 'space', left: 'ArrowLeft', up: 'ArrowUp', right: 'ArrowRight' };
const keyQueue = [];
window.addEventListener('keydown', (event) => {
  // some keydown events have no key (autofill, extensions)
  if (typeof event.key !== 'string' || event.key === '') return;
  const key = event.key === ' ' ? KEY.space : event.key.length === 1 ? event.key.toLowerCase() : event.key;
  if (key === KEY.space || key.startsWith('Arrow')) event.preventDefault();   // no page scrolling
  if (event.repeat) return;   // holding a key does not skip screens or answer the next question
  if (paused) return;   // keys pressed on the pause screen do not reach the task
  keyQueue.push(key);
});
/** Key presses since the last call (oldest first). */
const takeKeys = () => keyQueue.splice(0);

/** Arrow key of a creature from its position (left, top, right). */
const creatureKey = (pos) => (pos[0] < -0.3 ? KEY.left : pos[0] > 0.3 ? KEY.right : KEY.up);

/**
 * Waits for a click on one of `targets` or one of its keys (keys[i]: keys of targets[i]); returns
 * { index, rt, input }. Clicks and keys from before the screen appeared are ignored. autoChoice: index in auto mode.
 */
async function waitForClick(targets, autoChoice = () => 0, keys = []) {
  const start = now();
  if (AUTO) { await wait(FAST ? 0 : 1); return { index: autoChoice(), rt: now() - start, input: 'auto' }; }
  let wasPressed = mouse.getPressed()[0] === 1;
  takeKeys();
  while (true) {
    await nextFrame();
    for (const key of takeKeys()) {
      const index = keys.findIndex((list) => list?.includes(key));
      if (index >= 0) return pressed(targets[index], { index, rt: now() - start, input: 'keyboard' });
    }
    for (const target of targets) {
      if (target.hover) {
        const over = target.contains(mouse);
        if (over !== target.hover.over) {
          const k = over ? 1.12 : 1;
          target.hover.image.size = [target.hover.size[0] * k, target.hover.size[1] * k];
          target.hover.over = over;
        }
      }
    }
    const down = mouse.getPressed()[0] === 1;
    if (down && !wasPressed) {
      const index = targets.findIndex((target) => target.contains(mouse));
      if (index >= 0) return pressed(targets[index], { index, rt: now() - start, input: 'mouse' });
    }
    wasPressed = down;
  }
}

/** Plays the press animation of the chosen target (if any), then returns `result` (rt measured before it). */
async function pressed(target, result) {
  if (target?.press) await target.press();
  return result;
}

/** Press animation: the image shrinks quickly, then springs back. */
function pressImage(image, size) {
  return animate(0.25, (e, t) => {
    const k = t < 0.4 ? 1 - 0.2 * (t / 0.4) : 0.8 + 0.2 * Math.sin((Math.PI / 2) * (t - 0.4) / 0.6) + 0.06 * Math.sin(Math.PI * (t - 0.4) / 0.6);
    image.size = [size[0] * k, size[1] * k];
  });
}

/** Waits for a click anywhere or Space. */
async function waitForAnyClick() {
  const start = now();
  if (AUTO) { await wait(FAST ? 0 : 1); return now() - start; }
  let wasPressed = mouse.getPressed()[0] === 1;
  takeKeys();
  while (true) {
    await nextFrame();
    if (takeKeys().includes(KEY.space)) return now() - start;
    const pressed = mouse.getPressed()[0] === 1;
    if (pressed && !wasPressed) return now() - start;
    wasPressed = pressed;
  }
}

/** Text on the plain sea and one button. */
async function messageScreen(text, buttonLabel = 'Continue', size = 0.08) {
  clearScreen();
  drawBackgroundImage(IMAGES.plainSea);
  show(makeText(text, [0, 0.15], size, 1.7));
  const button = await makeKeyButton(buttonLabel, [0, -0.5]);
  showButton(button);
  await waitForClick([button.rect], undefined, [[KEY.space]]);
  clearScreen();
}

// ---- data: one row per event --------------------------------------------------------

const rows = [];
window.taskData = rows;  // for checking in the console

// Columns of the data file, in this order on every row (empty when they do not apply to the event). One row per event:
//   trial     : one catch (values, jump sizes and positions of the 3 creatures on screen, choice, net after the catch)
//   goal      : goal setting after trial 1 (creatures on screen: those of trial 2)
//   probe     : "keep fishing or leave?" (creatures: those of the last trial, seen just before)
//   day_end   : end of the day (outcome, coins);  ratings: end-of-day ratings (main task)
//   quiz      : one quiz answer;  session_end: end of the session
//   pause     : full screen left during the task (decision continue / stop, rt = duration of the pause)
// Tutorial screens are not saved. Booleans are 1 / 0; rt in seconds; time: seconds since the page was opened.
const COLUMNS = ['participant', 'event', 'phase', 'spot', 'trend', 'background', 'day', 'day_in_spot',
  'trial_in_day', 'trial_in_session', 'trials_left_day', 'trials_left_session',
  ...CONFIG.options.flatMap((name) => [`${name}_val`, `${name}_jump`, `${name}_pos`]),
  'net_creature', 'choice', 'switched', 'gained', 'net', 'goal', 'decision', 'outcome', 'coins_gained', 'coins',
  'rt', 'rt_first_click', 'excited', 'frustrated', 'satisfied', 'anxious', 'trend_direction', 'trend_low', 'trend_high',
  'trend_width', 'rt_trend', 'rt_trend_first', 'goal_difficulty', 'rt_goal_difficulty', 'question', 'answer', 'correct', 'attempt', 'time'];

function logEvent(event, fields) {
  if (state.phase === 'tutorial') return;
  const values = { participant: expInfo.participant, event, time: Number(now().toFixed(3)), ...fields };
  const unknown = Object.keys(values).filter((key) => !COLUMNS.includes(key));
  if (unknown.length) console.warn(`logEvent(${event}): not saved (unknown columns): ${unknown}`);
  const row = Object.fromEntries(COLUMNS.map((key) => [key, values[key] ?? '']));
  for (const [key, value] of Object.entries(row)) psychoJS.experiment.addData(key, value);
  psychoJS.experiment.nextEntry();
  rows.push(row);
  saveBackup();
}

// ---- saving the data when the task is stopped before the end ----------------------------------------------------
// When the task ends or is stopped, the data file is sent to Google Drive (CONFIG.dataUploadUrl); it is downloaded on
// the participant's computer only if it could not be sent (or if no dataUploadUrl is set). In full screen, the browser
// uses the first Escape to leave full screen and the page does not see it: leaving full screen therefore opens a pause
// screen (continue, or stop). The rows are also copied to the browser storage after every event; if the tab is closed
// before the end, the next opening of the task in this browser sends them to Google Drive.

const BACKUP_KEY = 'goal_task_unfinished_session';
let paused = false;

function saveBackup() {
  try {
    localStorage.setItem(BACKUP_KEY, JSON.stringify({
      file: psychoJS.experiment.dataFileName, participant: expInfo.participant, date: expInfo.date, rows,
    }));
  } catch (e) { /* storage full or blocked: the backup is only a safety net */ }
}

function clearBackup() {
  try { localStorage.removeItem(BACKUP_KEY); } catch (e) { /* see saveBackup */ }
}

/** Ends the task: the data are sent to Google Drive (if CONFIG.dataUploadUrl is set) and downloaded on the
 * participant's computer only if they could not be sent (PsychoJS itself never saves: saveResults false). Called once
 * (Escape, pause screen, error and end could otherwise overlap). */
let quitting = false;
async function quitAndSave(message, isCompleted) {
  if (quitting) return;
  quitting = true;
  if (overlay) overlay.remove();
  overlay = null;
  if (!AUTO && rows.length > 0) {
    let sent = false;
    if (CONFIG.dataUploadUrl) {
      showOverlay('Saving your data, please wait...', []);
      sent = await uploadData();
      overlay.remove();
      overlay = null;
    }
    if (!sent) {
      downloadCsv(rows, psychoJS.experiment.dataFileName, expInfo.date);
      if (CONFIG.dataUploadUrl) {
        message += '\n\nThe data could not be sent online: please send the downloaded file to the experimenter.';
      }
    }
  }
  clearBackup();
  return psychoJS.quit({ message, isCompleted });
}

/** Sends the data file to the Google Apps Script web app CONFIG.dataUploadUrl (tools/save_to_drive.gs), which saves
 * it in a Google Drive folder. text/plain avoids the CORS preflight that Apps Script does not answer. */
async function uploadData(rowsToSend = rows, file = psychoJS.experiment.dataFileName, date = expInfo.date) {
  const text = sessionCsv(rowsToSend, date);
  try {
    const response = await fetch(CONFIG.dataUploadUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({ filename: `${file.replace(/^data\//, '')}.csv`, data: text }),
      signal: AbortSignal.timeout(30000),
    });
    const answer = await response.text();
    if (answer !== 'ok') console.error('Data upload:', response.status, answer);
    return answer === 'ok';
  } catch (error) {
    console.error('Data upload:', error);
    return false;
  }
}

/** Data file: the COLUMNS of every row, then the session date and the task name. */
function sessionCsv(rowsToSave, date) {
  const columns = [...COLUMNS, 'date', 'expName'];
  const cell = (value) => (/[",\n]/.test(String(value)) ? `"${String(value).replace(/"/g, '""')}"` : String(value));
  const line = (row) => columns.map((key) => cell({ ...row, date, expName }[key] ?? '')).join(',');
  return [columns.join(','), ...rowsToSave.map(line)].join('\n');
}

/** Downloads rows (objects with the COLUMNS keys) as a CSV file. */
function downloadCsv(rowsToSave, fileName, date) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([sessionCsv(rowsToSave, date)], { type: 'text/csv' }));
  link.download = `${fileName.replace(/^data\//, '')}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

let overlay = null;

/** HTML panel over the task, with a message and buttons ([label, onClick] pairs). */
function showOverlay(message, buttons) {
  if (overlay) overlay.remove();
  overlay = document.createElement('div');
  overlay.style.cssText = 'position:fixed;inset:0;z-index:10000;display:flex;flex-direction:column;align-items:center;'
    + 'justify-content:center;gap:28px;background:rgba(10,30,50,0.92);color:white;font:22px Arial,sans-serif;'
    + 'text-align:center;padding:24px;';
  const text = document.createElement('div');
  text.style.whiteSpace = 'pre-line';
  text.textContent = message;
  const row = document.createElement('div');
  row.style.cssText = 'display:flex;gap:20px;flex-wrap:wrap;justify-content:center;';
  for (const [label, onClick] of buttons) {
    const button = document.createElement('button');
    button.textContent = label;
    button.style.cssText = 'font:20px Arial,sans-serif;padding:12px 24px;border-radius:8px;border:2px solid white;'
      + 'background:rgba(255,255,255,0.15);color:white;cursor:pointer;';
    button.addEventListener('click', onClick);
    row.appendChild(button);
  }
  overlay.append(text, row);
  document.body.appendChild(overlay);
}

/** Leaving full screen (Escape) during the task: pause screen. */
function onFullscreenChange() {
  const fullscreen = document.fullscreenElement || document.webkitFullscreenElement;
  if (fullscreen || AUTO || paused || sessionStatus !== 'running' || !expInfo.date) return;
  paused = true;
  const start = now();
  const resume = (decision) => {
    paused = false;
    overlay.remove();
    overlay = null;
    logEvent('pause', { phase: state.phase, decision, rt: round3(now() - start), trial_in_session: state.trialsDone });
  };
  showOverlay('The game is paused (you left full screen).', [
    ['Continue the game', () => {
      resume('continue');
      const root = document.documentElement;
      (root.requestFullscreen || root.webkitRequestFullscreen)?.call(root)?.catch?.(() => {});
    }],
    ['Stop the game', () => {
      resume('stop');
      sessionStatus = 'escaped';
      quitAndSave('The task was stopped.', false);
    }],
  ]);
}
document.addEventListener('fullscreenchange', onFullscreenChange);
document.addEventListener('webkitfullscreenchange', onFullscreenChange);

/** At page opening: data of an unfinished session in this browser are sent to Google Drive, without asking the
 * participant. They are first moved to a list of unsent sessions (the new session uses BACKUP_KEY for its own
 * backup) and stay there until they are sent: a failed upload is tried again at the next opening. Without
 * dataUploadUrl, they are offered for download. */
const UNSENT_KEY = 'goal_task_unsent_sessions';

async function offerUnfinishedSession() {
  let backup = null;
  try { backup = JSON.parse(localStorage.getItem(BACKUP_KEY)); } catch (e) { return; }
  if (CONFIG.dataUploadUrl) {
    if (AUTO) return;
    let unsent = [];
    try {
      unsent = JSON.parse(localStorage.getItem(UNSENT_KEY)) || [];
      if (backup?.rows?.length) {
        unsent.push(backup);
        localStorage.setItem(UNSENT_KEY, JSON.stringify(unsent));
        clearBackup();
      }
    } catch (e) { return; }
    const failed = [];
    for (const session of unsent) {
      const file = `${session.file || 'data/unfinished_session'}_unfinished`;
      if (!(await uploadData(session.rows, file, session.date))) failed.push(session);
    }
    try {
      if (failed.length) localStorage.setItem(UNSENT_KEY, JSON.stringify(failed));
      else localStorage.removeItem(UNSENT_KEY);
    } catch (e) { /* see saveBackup */ }
    return;
  }
  if (!backup?.rows?.length) return;
  const who = backup.participant ? ` (participant ${backup.participant}, ${backup.date})` : '';
  showOverlay(`A previous session${who} was stopped before the end.\nIts data were kept in this browser.`, [
    ['Download its data', () => { downloadCsv(backup.rows, backup.file || 'unfinished_session', backup.date); clearBackup(); overlay.remove(); overlay = null; }],
    ['Discard them', () => { clearBackup(); overlay.remove(); overlay = null; }],
  ]);
}
offerUnfinishedSession();

const round3 = (x) => (x === null || x === undefined ? '' : Number(x.toFixed(3)));
const screenSide = (x) => (x < -0.3 ? 'left' : x > 0.3 ? 'right' : 'top');

/**
 * Jumps of the schedule: a value changes by trend + noise (sd 2) + sometimes a jump (45 to 78 points in
 * schedules_fmri_p20_seed311); changes further than 10 points from the trend are the jumps (noise never goes past 8).
 * Adds <name>_jump to every trial row: the size of the jump in points (change minus trend: positive up, negative
 * down; it includes the noise of that trial), 0 when there is none (and on trial 1).
 */
function addJumps(trials, trend) {
  trials.forEach((row, k) => {
    for (const name of CONFIG.options) {
      const change = k === 0 ? 0 : row[`${name}_val`] - trials[k - 1][`${name}_val`] - trend;
      row[`${name}_jump`] = Math.abs(change) > 10 ? Number(change.toFixed(2)) : 0;
    }
  });
}

// ======================================================================================
// Schedule
// ======================================================================================

/** Fetches a text file, with a few retries. */
async function fetchText(path, attempts = 4) {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(path, { cache: 'no-cache' });   // always the current version of the schedule files
      if (!response.ok) throw new Error(`cannot load ${path} (${response.status})`);
      return await response.text();
    } catch (error) {
      if (attempt >= attempts) throw new Error(`cannot load ${path}: ${error.message}`);
      await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
    }
  }
}

/** Runs `task` on every item, at most `limit` at a time; results in the order of `items`. */
async function mapLimited(items, limit, task) {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => { while (next < items.length) { const i = next++; results[i] = await task(items[i]); } };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

async function loadCsv(path) {
  const [header, ...lines] = (await fetchText(path)).trim().split(/\r?\n/);
  const keys = header.split(',');
  return lines.map((line) => {
    const cells = line.split(',');
    const row = {};
    keys.forEach((key, i) => { const n = Number(cells[i]); row[key] = cells[i] !== '' && !Number.isNaN(n) ? n : cells[i]; });
    return row;
  });
}

/** Returns the megablocks in order, each with its blocks in order and each block with its trial rows. */
async function loadSchedule() {
  const dir = CONFIG.scheduleDir;
  const megablocks = await loadCsv(`${dir}/megablocks.csv`);
  const index = await loadCsv(`${dir}/block_index.csv`);
  const trials = await mapLimited(index, 8, (entry) => loadCsv(`${dir}/${entry.block_file}`));
  index.forEach((entry, i) => { entry.trials = trials[i]; addJumps(entry.trials, entry.trend); });
  return megablocks.map((mb) => ({
    ...mb,
    blocks: index.filter((b) => b.megablock === mb.megablock).sort((a, b) => a.block_in_megablock - b.block_in_megablock),
  }));
}

/** Integer drawn from the participant id (the same id always gives the same number). */
function participantHash() {
  let hash = 0;
  for (const ch of String(expInfo.participant)) hash = (Math.imul(hash, 31) + ch.charCodeAt(0)) >>> 0;
  return hash;
}

/**
 * Gives each megablock its background (environmentConfig): random order seeded by the participant id
 * (CONFIG.randomEnvironmentOrder, CONFIG.oneOfEachGroupPerRun), or ?envorder=3,1,2,... The order is saved.
 */
function assignBackgrounds(schedule) {
  const n = CONFIG.environments.length;
  let order = Array.from({ length: n }, (_, i) => i + 1);
  const imposed = URL_PARAMS.get('envorder');
  if (imposed) {
    order = imposed.split(',').map(Number);
  } else if (CONFIG.randomEnvironmentOrder) {
    let seed = participantHash();                   // seeded generator (mulberry32) from the participant id
    const random = () => {
      seed = (seed + 0x6D2B79F5) >>> 0;
      let t = seed;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const shuffle = (list) => {                     // Fisher-Yates shuffle
      for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [list[i], list[j]] = [list[j], list[i]];
      }
      return list;
    };
    if (CONFIG.oneOfEachGroupPerRun) {
      const groups = [...new Set(CONFIG.environments.map((environment) => environment.group))];
      const runs = [...new Set(schedule.map((megablock) => megablock.run))];
      const pools = groups.map((group) => shuffle(CONFIG.environments
        .map((environment, k) => (environment.group === group ? k + 1 : null)).filter((k) => k !== null)));
      runs.forEach((run, r) => {
        const megablocks = schedule.filter((megablock) => megablock.run === run);
        if (megablocks.length !== groups.length || pools.some((pool) => pool.length !== runs.length)) {
          throw new Error('oneOfEachGroupPerRun needs as many groups as megablocks per run, and as many backgrounds per group as runs');
        }
        shuffle([...groups.keys()]).forEach((g, i) => { order[megablocks[i].environment - 1] = pools[g][r]; });
      });
    } else {
      shuffle(order);
    }
  }
  if (order.length !== n || new Set(order).size !== n || order.some((k) => !(k >= 1 && k <= n))) {
    throw new Error(`invalid environment order: ${order}`);
  }
  for (const megablock of schedule) megablock.environmentConfig = CONFIG.environments[order[megablock.environment - 1] - 1];
}

/** Waits until PsychoJS has downloaded the images. */
async function imagesDownloaded() {
  const ready = (path) => { try { psychoJS.serverManager.getResource(path, true); return true; } catch (e) { return false; } };
  while (!IMAGE_FILES.every(ready)) await nextFrame();
}

// ======================================================================================
// SESSION
// ======================================================================================

const state = {
  phase: 'main',   // 'tutorial', 'practice' or 'main'
  trialsDone: 0,   // trials played in the session (expedition time)
  coins: 0,
  blockCount: 0,   // days started in the session
};
const remainingTrials = () => CONFIG.totalTrials - state.trialsDone;

async function runSession() {
  mouse = new core.Mouse({ win: psychoJS.window });
  show(makeText('Loading...', [0, 0]));
  // images first, then the schedule files: loaded together, the many requests overflowed the small local web server
  // (run_local.bat), which then refused some image downloads
  await imagesDownloaded();
  const schedule = await loadSchedule();
  const practiceDays = await Promise.all(CONFIG.practiceDays.map((file) => loadCsv(`${CONFIG.scheduleDir}/${file}`)));
  practiceDays.forEach((trials) => addJumps(trials, trials[0].trend ?? 0));
  assignBackgrounds(schedule);
  await prepareRingImages();
  clearScreen();

  await welcomeScreen();
  if (!URL_PARAMS.has('megablock')) {
    const skipTo = URL_PARAMS.has('quiz') ? 'quiz' : URL_PARAMS.has('practice') ? 'practice' : null;
    const recapShown = !skipTo && await runTutorial();
    if (skipTo !== 'quiz') {
      if (!recapShown) await slidesScreen(['recap', 'practice']);
      await runPractice(practiceDays);
    }
    await runQuiz();
    await slideScreen('start');
  }

  const outcome = await runMainTask(schedule);
  await endScreen(outcome);
}

/** Welcome screen. */
async function welcomeScreen() {
  clearScreen();
  drawBackgroundImage(IMAGES.plainSea);
  show(makeText('Welcome to the study', [0, 0.2], 0.12),
    await makeRichText('Press [Space] to start the fishing game', [0, -0.1], 0.07));
  await waitForAnyClick();
  clearScreen();
}

/** Instruction slide with a Next button. */
/** Instruction slides in a row: → to go on, ← to go back to the previous slide of the row. */
async function slidesScreen(keys) {
  let k = 0;
  while (k < keys.length) {
    clearScreen();
    show(makeImage(slidePath(keys[k]), [0, 0], [2, 2]));
    showPhaseLabel();
    const next = await makeKeyButton('Next  →', [0.88, -0.675], 0.06, false);
    showButton(next);
    const targets = [next.rect];
    const keyLists = [[KEY.right]];
    if (k > 0) {
      const back = await makeKeyButton('←  Back', [-0.88, -0.675], 0.06, false);
      showButton(back);
      targets.push(back.rect);
      keyLists.push([KEY.left]);
    }
    const { index } = await waitForClick(targets, undefined, keyLists);
    k += index === 0 ? 1 : -1;
  }
  clearScreen();
}

const slideScreen = (key) => slidesScreen([key]);

// ======================================================================================
// TUTORIAL: instructions on the game, one at a time (white: explanation; yellow: what to do, only that action possible),
// or (?tutorial=slides) slides alternating with guided screens. Its expedition time and
// coins are restored afterwards; data rows have phase = 'tutorial'.
// ======================================================================================

const TIP_RGB = [1, 0.85, 0.3];   // yellow: only for what to do with the keyboard

/** Tutorial trials: `values` (default CONFIG.tutorialValues) with small changes, fixed positions. */
function tutorialTrials(n = 20, values = CONFIG.tutorialValues) {
  return Array.from({ length: n }, (_, k) => {
    const row = { test_trial_no: k + 1 };
    CONFIG.options.forEach((name, i) => {
      row[`${name}_val`] = values[name] + Math.round(CONFIG.tutorialWiggle * Math.sin(1.7 * k + 2.1 * i));
      [row[`${name}_choice_width`], row[`${name}_choice_height`]] = CONFIG.tutorialPositions[name];
    });
    return row;
  });
}

/** Tutorial: integrated in the game (default), or ?tutorial=slides: the slides alternating with guided screens. */
async function runTutorial() {
  if (URL_PARAMS.get('tutorial') === 'slides') return runSlideTutorial();
  return runIntegratedTutorial();   // true: the recap slides were shown
}

// ---- integrated tutorial: the instructions appear on the game itself, one at a time, each followed by the action it
// explains (or Next when there is nothing to do): catching (no goal), a first day with a goal until it is reached,
// a second day with poor fishing, left. Then the slides of the day limit, spots and end-of-day questions.

const TUTORIAL_TEXT = { explain: [0, 0.1], action: [0, -0.05] };   // in the middle, between the creatures, above the mast
const GOAL_TIP_POS = { explain: [0, 0.21], action: [0, 0.12] };   // above the green check (y -0.11 to 0.07)
const ARROW_SYMBOL = { [KEY.left]: '\u2190', [KEY.up]: '\u2191', [KEY.right]: '\u2192' };
const LOW_TUTORIAL_VALUES = { octopus: 45, fish: 70, stingray: 35 };   // second day: poor fishing

/** Curved arrow (white, soft shadow, as on the instruction slides) from points[0] to points[2], bending towards
 * points[1] (quadratic curve, norm units). Drawn on a canvas at screen resolution (smooth, not pixelated); head: size of
 * the head, as a fraction of the window height. Returns an image stimulus. */
async function makeArrow(points, colour = '#FFFFFF', head = 0.028) {
  const [w, h] = psychoJS.window.size;
  const dpr = window.devicePixelRatio || 1;
  const marginY = head + 0.03;
  const marginX = marginY * h / w;
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const [left, right] = [Math.min(...xs) - marginX, Math.max(...xs) + marginX];
  const [bottom, top] = [Math.min(...ys) - marginY, Math.max(...ys) + marginY];
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round((right - left) / 2 * w * dpr));
  canvas.height = Math.max(1, Math.round((top - bottom) / 2 * h * dpr));
  const ctx = canvas.getContext('2d');
  const toPx = ([x, y]) => [(x - left) / (right - left) * canvas.width, (top - y) / (top - bottom) * canvas.height];
  const [a, b, c] = points.map(toPx);
  // head along the end of the curve (its tangent there: from the control point to the end)
  let [dx, dy] = [c[0] - b[0], c[1] - b[1]];
  if (Math.hypot(dx, dy) < 1e-6) [dx, dy] = [c[0] - a[0], c[1] - a[1]];
  const length = Math.hypot(dx, dy) || 1;
  [dx, dy] = [dx / length, dy / length];
  const headPx = head * h / 2 * dpr * 2;   // head * window height, in canvas pixels
  const back = [c[0] - dx * headPx, c[1] - dy * headPx];
  const side = [-dy * headPx * 0.45, dx * headPx * 0.45];
  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
  ctx.shadowBlur = 4 * dpr;
  ctx.shadowOffsetX = 1 * dpr;
  ctx.shadowOffsetY = 1.5 * dpr;
  ctx.strokeStyle = colour;
  ctx.fillStyle = colour;
  ctx.lineWidth = Math.max(1.5 * dpr, 0.13 * headPx);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(...a);
  ctx.quadraticCurveTo(b[0], b[1], back[0], back[1]);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(...c);
  ctx.lineTo(back[0] + side[0], back[1] + side[1]);
  ctx.lineTo(back[0] - side[0], back[1] - side[1]);
  ctx.closePath();
  ctx.fill();
  return canvasStim(canvas, [(left + right) / 2, (top + bottom) / 2], dpr);
}

/** Changes of the amounts since `row` (the last catch), as on the instruction slides: an arrow below each bar, from
 * the old amount in the direction of the change; a jump (more than 15) to the scale of the bar (it ends at the new
 * amount), a small change (invisible at that scale) as a short arrow. */
async function changeArrows(zone, row) {
  const { row: now, positionRow } = zone.shown;
  return Promise.all(CONFIG.options.filter((name) => row[`${name}_val`] !== zone.shown.row[`${name}_val`]).map((name) => {
    const pos = [positionRow[`${name}_choice_width`], positionRow[`${name}_choice_height`]];
    const left = pos[0] - netToLength(CONFIG.valueMax) / 2;
    const [before, after] = [row[`${name}_val`], now[`${name}_val`]];
    const oldX = left + netToLength(Math.min(before, CONFIG.valueMax));
    const endX = Math.abs(after - before) > 15 ? left + netToLength(Math.min(after, CONFIG.valueMax))
      : oldX + Math.sign(after - before) * 0.03;
    const y = pos[1] + 0.05 + CONFIG.creatureYOffset - 0.07;
    return makeArrow([[oldX, y], [(oldX + endX) / 2, y], [endX, y]], '#FFFFFF', 0.016);
  }));
}

/** The game screen (net; creatures of the last catch unless creatures = false) with a white explanation, arrows, and
 * Next (right arrow or click). */
async function tutorialNote(zone, text, { arrows = [], pos = TUTORIAL_TEXT.explain, creatures = true } = {}) {
  drawScene(zone);
  if (creatures && zone.shown) drawShownCreatures(zone);
  show(await makeRichText(text, pos, 0.065), ...await Promise.all(arrows.map((points) => makeArrow(points))));
  const next = await makeKeyButton('Next  \u2192', [0.88, -0.675], 0.06, false);
  showButton(next);
  await waitForClick([next.rect], undefined, [[KEY.right]]);
  clearScreen();
}

/** Arrow key of a creature on the tutorial screens, as text: '[←]'. */
const keyOf = (name) => `[${ARROW_SYMBOL[creatureKey(CONFIG.tutorialPositions[name])]}]`;

async function runIntegratedTutorial() {
  const saved = { ...state };
  state.phase = 'tutorial';
  currentEnvironment = CONFIG.tutorialEnvironment;
  const spot = { megablock: 0, environment: 0, trend: 0, environmentConfig: CONFIG.tutorialEnvironment };
  let day = 0;
  const block = (name, trials) => ({ block_in_megablock: ++day, block_file: `tutorial_${name}`, trials });
  const catchTip = `Catch a creature, ${keyOf('octopus')} ${keyOf('fish')} or ${keyOf('stingray')}`;

  await slideScreen('trip');

  // 1. catching, without a goal: the amounts change a little (all up), then one a lot (octopus -60)
  const base = tutorialTrials(1)[0];
  const step = (row, change) => ({ ...row, ...Object.fromEntries(CONFIG.options.map((name) => [`${name}_val`, row[`${name}_val`] + (change[name] ?? 15)])) });
  const rows = [base];
  rows.push(step(rows[0], {}));
  rows.push(step(rows[1], { octopus: -60 }));
  rows.push(step(rows[2], {}));
  const lesson = block('catch', rows);
  const zone = newZone(spot, lesson);
  const trial = (k, guide) => playTrial(zone, rows[k], rows[k], guide);
  await trial(0, { explain: 'There are **three types of creature**.',
    text: `Press the arrow key pointing to one to **catch** it, ${keyOf('octopus')} ${keyOf('fish')} or ${keyOf('stingray')}` });
  await tutorialNote(zone, 'This is your **net**.\nEach catch is added to it.',
    { pos: [-0.5, -0.52], arrows: [[[-0.6, -0.62], [-0.64, -0.7], [-0.66, -0.79]]] });
  await fishAgainButton(zone, 'The **green bar** shows how much you would catch.\nIt **changes** from one catch to the next.',
    // text a little lower (room for the arrow to the top bar). Curved arrows from the text to the bars: from the two
    // ends of the first line, leaving sideways then turning down to the side bars (inside of the side creatures); from
    // above its right part, curving up and left to the end of the top bar
    [[[-0.48, 0.11], [-0.57, 0.01], [-0.6, -0.28]], [[0.48, 0.11], [0.57, 0.01], [0.6, -0.28]], [[0.25, 0.16], [0.24, 0.26], [0.15, 0.31]]],
    { explain: [0, 0.06], action: [0, -0.08] });
  let name = zone.option;
  await trial(1, { explain: 'From one catch to the next, the amounts usually\n**change a little**, all in the **same direction**.',
    text: `Catch the ${name} again, ${keyOf(name)}`, allowed: [name], changes: rows[0] });
  await fishAgainButton(zone);
  await trial(2, { explain: 'Sometimes, an amount **changes a lot** at once, up or down.',
    text: `Catch the ${name} again, ${keyOf(name)}`, allowed: [name], changes: rows[1] });
  await tutorialNote(zone, 'Your net holds only **one type of creature** at a time,\ncatching a **different** one **empties it** first.',
    { arrows: [[[-0.3, 0.0], [-0.45, -0.6], [-0.86, -0.77]]] });
  await fishAgainButton(zone);
  await trial(3, { text: 'Now catch a **different** creature.', allowed: CONFIG.options.filter((other) => other !== name) });
  await tutorialNote(zone, 'Your net was emptied first, so it now holds only this catch.\n'
    + 'Sometimes, switching is still the **best choice**,\nbecause another creature can fill your net faster.');

  // 2. a first day with a goal, until it is reached
  const trials1 = tutorialTrials();
  const day1 = newZone(spot, block('goal', trials1));
  const row1 = (k) => trials1[k % trials1.length];
  await tutorialNote(day1, 'Now you know how to fish. Let\'s play a whole **day**!\n'
    + 'Every day starts with an **empty net**, and you set a **goal** for it.', { creatures: false });
  await dayStartScreen(day1);
  await playTrial(day1, row1(0), row1(0), { text: catchTip });
  await goalSettingScreen(day1, row1(1), {
    explain: 'After the first catch of the day, **set your goal**.',
    action: 'Click or drag in the glowing band with the mouse or touchpad.',
    chosenExplain: 'You see the **coins you will earn** if you reach this goal.',
    chosenAction: 'Change it if you like, then press [Space] or click the check.' });
  await tutorialNote(day1, 'A bigger goal earns **more coins**, but takes **more catches**.\nOnce set, your goal **stays the same** for the whole day.');
  await tutorialNote(day1, '**Each catch** fills the **expedition time** ring a little.\n'
    + 'It counts the time of the **whole game**,\nand when it is full, the game is over.',
  { arrows: [[[0.55, 0.2], [0.66, 0.19], [0.7, 0.26]]] });   // from the end of the first line, a gentle curve up to the ring
  while (true) {
    await playTrial(day1, row1(day1.trial), row1(day1.trial), { text: catchTip });
    if (day1.net >= day1.goal) break;
    await fishAgainButton(day1, 'Keep fishing until your net **reaches your goal**.');
  }
  await endOfBlockScreen(day1, 'goal_reached');
  await tutorialNote({ ...day1, net: 0, option: null, goal: null }, 'You earn the **coins shown when you set your goal**.\n'
    + 'The number of coins you earn determines your **bonus payment**.',
  { creatures: false, arrows: [[[0.35, 0.3], [0.55, 0.42], [0.64, 0.52]]] });

  // 3. a second day: poor fishing, the goal far away; leaving
  const trials2 = tutorialTrials(20, LOW_TUTORIAL_VALUES);
  const day2 = newZone(spot, block('leave', trials2));
  await dayStartScreen(day2);
  await playTrial(day2, trials2[0], trials2[0], { text: catchTip });
  await goalSettingScreen(day2, trials2[1], { action: 'Set your goal, then press [Space] or click the check.' });
  await playTrial(day2, trials2[1], trials2[1], { text: catchTip });
  await tutorialNote(day2, 'Today the fishing is **poor**, and your goal is far.\n'
    + 'During the day, you will sometimes see the question **Keep fishing or leave?**\n'
    + 'If you **leave**, your **net is lost** and a **new day** begins with an empty net.');
  await probeScreen(day2, true);
  await endOfBlockScreen(day2, 'abandoned');

  // 4. day limit, spots, end-of-day questions and the recap (slides only, in one row: Back works from 'recap')
  await slidesScreen(['day_limit', 'spot', 'feelings', 'trend_rating', 'goal_rating', 'recap', 'practice']);
  Object.assign(state, saved);
  return true;   // recap shown
}

/** Slide tutorial (?tutorial=slides): slides alternate with guided screens. */
async function runSlideTutorial() {
  const saved = { ...state };
  state.phase = 'tutorial';
  currentEnvironment = CONFIG.tutorialEnvironment;
  const spot = { megablock: 0, environment: 0, trend: 0, environmentConfig: CONFIG.tutorialEnvironment };
  const trials = tutorialTrials();
  let day = 0;
  const block = (name) => ({ block_in_megablock: ++day, block_file: `tutorial_${name}`, trials });
  const firstCatch = (zone) => (zone.trial === 0 ? { text: CATCH_TIP } : null);

  // 1. catching: catch, catch the same creature again, then switch
  await slidesScreen(['trip', 'creatures', 'bars', 'net', 'one_type', 'slight_1', 'slight_2', 'larger_1', 'larger_2',
    'switch_best']);
  await runCatchTutorial(spot, block('catch'));
  // 2. a day with a goal, until it is reached (no "keep fishing or leave?" question)
  await slidesScreen(['goal_1', 'goal_2', 'goal_3', 'goal_time', 'trip_time', 'sell']);
  await runBlock(spot, block('goal'), { guide: firstCatch, goalTip: true, noProbe: true, untilGoal: true });
  // 3. leaving: the question after the second catch, only "Leave" possible
  await slideScreen('leave');
  await runBlock(spot, block('leave'), { guide: firstCatch, goalTip: true, forceLeave: true });
  // 4. day limit, spots and end-of-day questions (slides only)
  await slidesScreen(['day_limit', 'spot', 'feelings', 'trend_rating', 'goal_rating']);
  Object.assign(state, saved);
}

const CATCH_TIP = 'To catch a creature, press the arrow key pointing to it, [\u2190] [\u2191] or [\u2192]';

/** Guided catches without a goal: catch, catch the same creature again, then switch to another one. */
async function runCatchTutorial(spot, block) {
  const zone = newZone(spot, block);
  const next = (text, allowed = null) => playTrial(zone, block.trials[zone.trial], block.trials[zone.trial], { text, allowed });
  await next(CATCH_TIP);
  await sceneMessage(zone, 'Well done! Your catch is now in your net.');
  await next(`Catch the ${zone.option} again.`, [zone.option]);
  await sceneMessage(zone, 'Your net grows with each catch of the same creature.');
  await next('Now catch a different creature.', CONFIG.options.filter((name) => name !== zone.option));
  await sceneMessage(zone, 'Your net was emptied first,\nso it now holds only your new catch.');
}

/** The scene with a message and a Continue button. */
async function sceneMessage(zone, text) {
  drawScene(zone);
  show(makeText(text, [0, 0.15], 0.075, 1.4));
  const button = await makeKeyButton('Continue', [0, -0.3]);
  showButton(button);
  await waitForClick([button.rect], undefined, [[KEY.space]]);
  clearScreen();
}

/**
 * Practice: one day at each CONFIG.practiceSpots with CONFIG.practiceDays, like the main task without the ratings.
 * Its expedition time and coins are restored afterwards; data rows have phase = 'practice'.
 */
async function runPractice(days) {
  const saved = { ...state };
  state.phase = 'practice';
  for (const [k, trials] of days.entries()) {
    const spot = { megablock: k + 1, trend: trials[0].trend ?? 0, environmentConfig: PRACTICE_SPOTS[k] };
    await newEnvironmentScreen(spot);
    await runBlock(spot, { block_in_megablock: k + 1, block_file: CONFIG.practiceDays[k], trials });
  }
  Object.assign(state, saved);
  await messageScreen('End of the practice.\n\nThe coins of the practice do not count,\nyour real fishing expedition starts with 0 coins.');
}

// ======================================================================================
// COMPREHENSION QUIZ: illustration, question and answers A, B, C; restarts if any answer is wrong
// (at most CONFIG.quizMaxAttempts attempts).
// ======================================================================================

async function runQuiz() {
  await messageScreen('Before starting your fishing expedition,\nplease answer a few questions about the game.', 'Start');
  for (let attempt = 1; attempt <= CONFIG.quizMaxAttempts; attempt++) {
    let allCorrect = true;
    for (const question of CONFIG.quiz) allCorrect = (await quizQuestion(question, attempt)) && allCorrect;
    if (allCorrect) {
      await messageScreen('Well done, all your answers are correct!');
      return;
    }
    if (attempt < CONFIG.quizMaxAttempts) {
      await messageScreen('Sorry, you did not answer all the questions correctly.\nPlease read them carefully and try again.');
    }
  }
}

/** One quiz question; returns true if the answer is correct. */
async function quizQuestion(question, attempt) {
  clearScreen();
  drawBackgroundImage(IMAGES.plainSea);
  show(new visual.Rect({   // white frame around the illustration
    win: psychoJS.window, units: 'norm', pos: [0.45, 0.45], width: 1.02, height: 1.02,
    fillColor: WHITE, lineColor: WHITE, lineWidth: 0,
  }), makeImage(question.image, [0.45, 0.45], [1, 1]),
  makeText(question.question, [-0.55, 0.45], 0.08, 0.85),
  await makeRichText('Press [A], [B] or [C] to answer.', [-0.55, 0.03], 0.07, TIP_RGB));
  // answer boxes; the chosen one outlined in green. They are made again at each choice (changing the outline of a
  // box did not always show: the previous answer looked still chosen)
  const answerStims = (chosenIndex) => question.answers.map((answer, k) => {
    const pos = [0, -0.26 - 0.235 * k];
    return [new visual.Rect({
      win: psychoJS.window, units: 'norm', pos, width: 1.84, height: 0.205, fillColor: new util.Color('black'),
      lineColor: k === chosenIndex ? GAIN_COLOUR : WHITE, lineWidth: k === chosenIndex ? 5 : 2, opacity: 0.4,
    }), makeText(`${'ABC'[k]}. ${answer}`, pos, 0.07, 1.76)];
  });
  let answers = answerStims(null);
  answers.forEach((stims) => show(...stims));
  let boxes = answers.map(([box]) => box);
  const start = now();
  let chosen = null;
  let next = null;
  while (true) {
    const targets = next ? [...boxes, next.rect] : boxes;
    // right arrow (Next) only once an answer is chosen
    const keys = next ? [['a'], ['b'], ['c'], [KEY.right]] : [['a'], ['b'], ['c']];
    const { index } = await waitForClick(targets, () => (chosen === null ? question.correct : boxes.length), keys);
    if (index === boxes.length) break;   // Next
    chosen = index;
    hide(answers.flat());
    answers = answerStims(chosen);
    answers.forEach((stims) => show(...stims));
    boxes = answers.map(([box]) => box);
    if (!next) {
      next = await makeNextButton([0.86, -0.89]);
      showButton(next);
    }
  }
  const correct = chosen === question.correct;
  logEvent('quiz', { phase: 'quiz', attempt, question: question.id, answer: 'ABC'[chosen], correct: correct ? 1 : 0,
    rt: round3(now() - start) });
  clearScreen();
  return correct;
}

async function runMainTask(schedule) {
  // testing: ?megablock=N starts at megablock N; ?day=D starts that megablock at its day D
  const first = Math.max(1, Number(URL_PARAMS.get('megablock')) || 1) - 1;
  const firstDay = Math.max(1, Number(URL_PARAMS.get('day')) || 1) - 1;
  if (first > 0) state.trialsDone = schedule[first - 1].ends_at_trial;
  for (let m = first; m < schedule.length; m++) {
    const megablock = schedule[m];
    const isLast = m === schedule.length - 1;
    await newEnvironmentScreen(megablock);

    for (let b = m === first ? firstDay : 0; ; b++) {
      const block = megablock.blocks[b];
      if (!block) throw new Error(`megablock ${megablock.megablock} has no block ${b + 1} left in the schedule`);
      const outcome = await runBlock(megablock, block);
      if (outcome === 'no_trials_remaining' || remainingTrials() <= 0) return outcome;
      if (!isLast && state.trialsDone >= megablock.ends_at_trial) break;  // next megablock
    }
  }
  return 'completed';
}

// ======================================================================================
// MEGABLOCK: new fishing spot
// ======================================================================================

let currentEnvironment = null;  // entry of CONFIG.environments shown now

async function newEnvironmentScreen(megablock) {
  currentEnvironment = megablock.environmentConfig;
  clearScreen();
  drawBackground();
  show(makeText('A new fishing spot!', [0, 0.1], 0.12));   // practice: 'Practice' in the top left corner (showPhaseLabel)
  // a map pin drops above the title and bounces
  const [w, h] = psychoJS.window.size;
  const pin = makeImage(IMAGES.pin, [0, 0.86], [0.22 * h / w, 0.22]);
  show(pin);
  const drop = 0.6;
  await animate(drop, (e, t) => {
    const y = t < 0.7 ? 0.86 - 0.5 * (t / 0.7) ** 2 : 0.36 + 0.04 * Math.sin(Math.PI * (t - 0.7) / 0.3);
    pin.pos = [0, y];
  });
  await wait(Math.max(0, CONFIG.newEnvironmentDuration - drop));
  clearScreen();
}

// ======================================================================================
// BLOCK: one day of fishing
// ======================================================================================

/** Data fields of a row during the day: the day, the trial counts, and the creatures on screen (zone.shown). */
function dayFields(zone) {
  const { row, positionRow } = zone.shown;
  return {
    ...zone.info, trial_in_day: zone.trial, trial_in_session: state.trialsDone,
    trials_left_day: zone.limit - zone.trial, trials_left_session: remainingTrials(),
    ...Object.fromEntries(CONFIG.options.flatMap((name) => [[`${name}_val`, row[`${name}_val`]],
      [`${name}_jump`, row[`${name}_jump`] ?? 0], [`${name}_pos`, screenSide(positionRow[`${name}_choice_width`])]])),
  };
}

/** State of a day; `info` is copied into every data row of the day. */
function newZone(megablock, block) {
  state.blockCount++;
  return {
    net: 0,
    goal: null,
    option: null,      // creature in the net
    trial: 0,          // trials played in this block
    limit: block.trials.length,
    info: {            // the day: copied into every data row of the day
      phase: state.phase, spot: megablock.megablock, trend: megablock.trend,
      background: megablock.environmentConfig.name, day: state.blockCount, day_in_spot: block.block_in_megablock,
    },
  };
}

let previousLayout = null;   // places of the creatures on the previous day (JSON), so that the next day differs

/**
 * Places of the creatures for a new day: a random arrangement of CONFIG.creatureSlots, different from the previous
 * day's. Returned as a position row ({ <name>_choice_width, <name>_choice_height }) used for every trial of the day.
 */
function newDayLayout() {
  let layout;
  do {
    const slots = [...CONFIG.creatureSlots];
    for (let i = slots.length - 1; i > 0; i--) {   // Fisher-Yates shuffle
      const j = Math.floor(Math.random() * (i + 1));
      [slots[i], slots[j]] = [slots[j], slots[i]];
    }
    layout = Object.fromEntries(CONFIG.options.flatMap((name, i) => [
      [`${name}_choice_width`, slots[i][0]], [`${name}_choice_height`, slots[i][1]]]));
  } while (JSON.stringify(layout) === previousLayout);
  previousLayout = JSON.stringify(layout);
  return layout;
}

/**
 * One day of fishing. The creatures stay at the same places during the day (zone.layout, new places each day; the
 * tutorial keeps its fixed positions). Tutorial options: guide(zone): instruction of the next catch; goalTip: instruction for the
 * goal; noProbe: no "keep fishing or leave?"; forceLeave: the question after catch 2, only "Leave"; untilGoal: the
 * day ends only when the goal is reached (no catch or expedition time limit).
 */
async function runBlock(megablock, block,
  { guide = () => null, goalTip = false, noProbe = false, forceLeave = false, untilGoal = false } = {}) {
  const zone = newZone(megablock, block);
  zone.layout = state.phase === 'tutorial' ? null : newDayLayout();

  await dayStartScreen(zone);

  let outcome;
  while (true) {
    const row = (k) => block.trials[k % block.trials.length];
    await playTrial(zone, row(zone.trial), zone.layout ?? row(zone.trial), guide(zone));

    if (zone.goal !== null && zone.net >= zone.goal) { outcome = 'goal_reached'; break; }
    if (!untilGoal && remainingTrials() <= 0) { outcome = 'no_trials_remaining'; break; }
    if (!untilGoal && zone.trial >= zone.limit) { outcome = 'block_limit'; break; }

    if (zone.trial === 1) {   // goal after the first catch, seeing the creatures of trial 2 (a first idea of the trend)
      await goalSettingScreen(zone, row(1), goalTip);
    } else if (forceLeave ? zone.trial === 2 : !noProbe && isProbeTrial(zone)) {
      if (await probeScreen(zone, forceLeave) === 'leave') { outcome = 'abandoned'; break; }
    } else {
      await fishAgainButton(zone);
    }
  }

  await endOfBlockScreen(zone, outcome);
  if (outcome !== 'no_trials_remaining' && state.phase === 'main') await endOfBlockRatings(zone);
  return outcome;
}

/** New day: rising sun button (Space or click). */
async function dayStartScreen(zone) {
  drawScene(zone);
  if (state.phase === 'tutorial') show(await makeRichText('A new day begins: press [Space] to start it.', [0, 0.3], 0.065, TIP_RGB));
  const go = makeIconButton('sunrise', [0, 0.04], 0.3);   // above the mast (top at y = -0.16)
  showButton(go);
  await waitForClick([go.rect], undefined, [[KEY.space]]);
}

function isProbeTrial(zone) {
  if (CONFIG.noProbeInFirstBlock && state.blockCount === 1) return false;
  return zone.trial >= CONFIG.firstProbeTrial && (zone.trial - CONFIG.firstProbeTrial) % CONFIG.probeInterval === 0;
}

// ======================================================================================
// SCENE: background, coins and expedition time ring (top right), net gauge (bottom)
// ======================================================================================

const VALUE_COLOUR = [-0.04, 0.9, 0.08];  // green value bars
const RING_COLOUR = [1, 0.49, -0.8];  // amber
// Expedition time ring: fills clockwise with the trials played. Drawn on canvases before the task (PsychoJS shapes are not
// antialiased): ringImages[k] is the ring after k catches. Sizes in norm y units.
const RING = { pos: [0.7, 0.36], radius: 0.085, thickness: 0.03, margin: 0.02 };
const RING_IMAGE_PX = 256;
const ringImages = [];

/** Image drawn on a RING_IMAGE_PX canvas by draw(ctx, centre, pixels per norm y unit, mid radius, thickness). */
async function canvasImage(draw) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = RING_IMAGE_PX;
  const ctx = canvas.getContext('2d');
  const { radius, thickness, margin } = RING;
  const scale = RING_IMAGE_PX / (2 * (radius + margin));
  draw(ctx, RING_IMAGE_PX / 2, scale, (radius - thickness / 2) * scale, thickness * scale);
  const image = new Image();
  image.src = canvas.toDataURL('image/png');
  await image.decode();
  return image;
}

async function prepareRingImages() {
  const amber = `rgb(${RING_COLOUR.map((c) => Math.round((c + 1) * 127.5)).join(',')})`;
  const top = -Math.PI / 2;
  for (let k = 0; k <= CONFIG.totalTrials; k++) {
    ringImages[k] = await canvasImage((ctx, c, scale, r, width) => {
      ctx.lineWidth = width;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.4)';   // whole expedition
      ctx.beginPath(); ctx.arc(c, c, r, 0, 2 * Math.PI); ctx.stroke();
      if (k > 0) {                              // part already gone
        ctx.strokeStyle = amber;
        ctx.beginPath(); ctx.arc(c, c, r, top, top + 2 * Math.PI * k / CONFIG.totalTrials); ctx.stroke();
      }
    });
  }
}

/** Image stimulus of the expedition time ring. */
function makeRingImage(image) {
  const [w, h] = psychoJS.window.size;
  const side = 2 * (RING.radius + RING.margin);
  return new visual.ImageStim({
    win: psychoJS.window, image, pos: RING.pos, size: [side * h / w, side], units: 'norm', interpolate: true,
  });
}

const GAUGE = { left: -0.85, y: -0.85, height: 0.06, goalHeight: 0.07 };
const NET_ICON = { x: -0.925, size: [0.12, 0.14] };
const netToLength = (net) => Math.min(net, CONFIG.netGaugeMax) / CONFIG.netGaugeMax * CONFIG.netGaugeLength;
const lengthToNet = (length) => length / CONFIG.netGaugeLength * CONFIG.netGaugeMax;

/** Background of the fishing spot, with the coins and expedition time panel unless withPanel = false. */
function drawBackground(withPanel = true) {
  drawBackgroundImage(backgroundFile(currentEnvironment));
  if (!withPanel) return;
  show(makePanel([0.79, 0.435], 0.36, 0.34, 0.3),
    makeImage(IMAGES.bag, [0.7, 0.53], [0.07, 0.13]),
    makeText(String(state.coins), [0.8, 0.53], 0.09),
    makeRingImage(ringImages[Math.min(state.trialsDone, CONFIG.totalTrials)]),
    makeText('Expedition\ntime', [0.855, 0.36], 0.05));
}

/** Goal box of the net gauge. */
function makeGoalBox(goal, opacity = 0.6) {
  return new visual.Rect({
    win: psychoJS.window, units: 'norm', pos: [GAUGE.left + netToLength(goal) / 2, GAUGE.y],
    width: netToLength(goal), height: GAUGE.goalHeight,
    fillColor: new util.Color([-0.7, -0.7, -0.7]), lineColor: WHITE, lineWidth: 3, opacity,
  });
}

/** Net gauge: background, goal box, fill, net icon with its creature; `increment`: green segment (catch). */
function drawNetGauge(zone, { net = zone.net, increment = 0, goal = zone.goal } = {}) {
  const stims = [makeBar(GAUGE.left, GAUGE.y, CONFIG.netGaugeLength, GAUGE.height, 'black', 0.2)];
  if (goal !== null) stims.push(makeGoalBox(goal));
  // the fill stops at the goal
  const capped = (x) => (goal !== null ? Math.min(x, goal) : x);
  const shownNet = capped(net);
  const shownTotal = capped(net + increment);
  if (shownNet > 0 && zone.option !== null) {
    stims.push(makeBar(GAUGE.left, GAUGE.y, netToLength(shownNet), GAUGE.height, CONFIG.optionColours[zone.option]));
  }
  if (shownTotal > shownNet) {
    stims.push(makeBar(GAUGE.left + netToLength(shownNet), GAUGE.y, netToLength(shownTotal) - netToLength(shownNet), GAUGE.height, VALUE_COLOUR));
  }
  if (zone.option !== null) stims.push(makeImage(IMAGES[zone.option], [NET_ICON.x, GAUGE.y], [CREATURE_SIZE[0] * 0.7, CREATURE_SIZE[1] * 0.7]));
  stims.push(makeImage(IMAGES.net, [NET_ICON.x, GAUGE.y], NET_ICON.size));
  show(...stims);
  return stims;
}

/** A creature with its value bar (opacity < 1: faded, as on the keep fishing / leave screen). */
function drawCreature(name, pos, value, opacity = 1) {
  const icon = makeImage(IMAGES[name], [pos[0], pos[1] + 0.225 + CONFIG.creatureYOffset], CREATURE_SIZE);
  icon.opacity = opacity;
  const barLeft = pos[0] - netToLength(CONFIG.valueMax) / 2;  // bar centred under the creature
  const barY = pos[1] + 0.05 + CONFIG.creatureYOffset;
  show(icon,
    // same scale as the net gauge
    makeBar(barLeft, barY, netToLength(CONFIG.valueMax), 0.06, 'black', 0.2 * opacity),
    makeBar(barLeft, barY, netToLength(Math.min(value, CONFIG.valueMax)), 0.06, VALUE_COLOUR, opacity));
  return icon;
}

const CREATURE_SIZE = [0.155, 0.2];

/** Calls update(e, t) every frame for `duration` s: t from 0 to 1, e = t eased. */
async function animate(duration, update) {
  const start = now();
  const total = duration * SPEED;
  while (true) {
    const t = total > 0 ? Math.min(1, (now() - start) / total) : 1;
    update(t * t * (3 - 2 * t), t);
    if (t >= 1) return;
    await nextFrame();
  }
}

/** Moves a stimulus from `from` to `to` in `duration` s. */
async function glide(stim, from, to, duration) {
  await animate(duration, (e) => { stim.pos = [from[0] + (to[0] - from[0]) * e, from[1] + (to[1] - from[1]) * e]; });
}

/** Background and net gauge. */
function drawScene(zone) {
  clearScreen();
  drawBackground();
  drawNetGauge(zone);
}

// ======================================================================================
// TRIAL
// ======================================================================================

/** One trial: values from `row`, positions from `positionRow`. guide (tutorial) = { text: yellow instruction, allowed:
 * creatures that can be caught, explain: white explanation above it, changes: row of the last catch (arrows of change) }. */
async function playTrial(zone, row, positionRow = row, guide = null) {
  zone.trial++;

  drawScene(zone);
  zone.shown = { row, positionRow };   // shown again between catches and during goal setting
  const creatures = drawShownCreatures(zone);

  if (guide?.explain) show(await makeRichText(guide.explain, TUTORIAL_TEXT.explain, 0.065));
  if (guide?.text) show(await makeRichText(guide.text, guide.explain ? TUTORIAL_TEXT.action : [0, 0.12], 0.065, TIP_RGB));
  if (guide?.changes) show(...await changeArrows(zone, guide.changes));
  const clickable = guide?.allowed ? creatures.filter((c) => guide.allowed.includes(c.name)) : creatures;
  const autoChoice = () => {
    const previous = clickable.findIndex((c) => c.name === zone.option);
    return previous >= 0 && Math.random() < 0.7 ? previous : Math.floor(Math.random() * clickable.length);
  };
  const { index, rt } = await waitWithReminder('Press [←], [↑] or [→] to catch a creature.', [0, 0.12],
    clickable.map((c) => c.icon), () => {}, autoChoice, clickable.map((c) => [creatureKey(c.pos)]));
  const chosen = clickable[index];
  state.trialsDone++;

  // switching to another creature empties the net first
  const switched = zone.option !== null && chosen.name !== zone.option;
  const netBefore = zone.net;
  const gained = Math.round(chosen.value);
  zone.net = (switched ? 0 : zone.net) + gained;
  const optionBefore = zone.option;
  zone.option = chosen.name;

  logEvent('trial', {
    ...dayFields(zone), net_creature: optionBefore, choice: chosen.name, switched: switched ? 1 : 0, gained,
    net: zone.net, goal: zone.goal, rt: round3(rt),
  });

  // catch animation: a net drops on the creature and ripples spread; first half: green segment (or emptied net),
  // second half: new net content
  clearScreen();
  drawBackground();
  const target = [chosen.pos[0], chosen.pos[1] + 0.225 + CONFIG.creatureYOffset];
  const ripples = [0, 1, 2].map(() => makeImage(IMAGES.ripple, [target[0], target[1] - 0.08], [0, 0]));
  const net = makeImage(IMAGES.net, [target[0], target[1] + 0.2], [0.2, 0.2]);
  for (const stim of [...ripples, net]) stim.opacity = 0;
  show(...ripples, makeImage(IMAGES[chosen.name], target, CREATURE_SIZE), net);
  const firstHalf = switched
    ? drawNetGauge({ ...zone, option: optionBefore }, { net: 0 })
    : drawNetGauge({ ...zone, option: optionBefore ?? chosen.name }, { net: netBefore, increment: gained });
  const drop = Math.min(0.3, CONFIG.catchDuration / 4);
  await animate(drop, (e, t) => {   // the net falls
    net.pos = [target[0], target[1] + 0.2 * (1 - t * t)];
    net.opacity = Math.min(1, 2 * t);
  });
  const spreading = animate(CONFIG.catchDuration - drop, (e, t) => {
    ripples.forEach((ripple, k) => {   // ripple k starts at t = 0.2 k
      const u = Math.min(1, Math.max(0, (t - 0.2 * k) / 0.6));
      ripple.size = [0.08 + 0.34 * u, 0.025 + 0.1 * u];
      ripple.opacity = u > 0 ? 0.6 * (1 - u) * (1 - 0.25 * k) : 0;
    });
  });
  await wait(CONFIG.catchDuration / 2 - drop);
  hide(firstHalf);
  drawNetGauge(zone);
  await spreading;
}

// Net of the boat in the backgrounds (px of the 2048 x 1152 images, in norm units) and its glow image.
const BOAT_NET = { pos: [849 / 1024 - 1, 1 - 821 / 576], size: [84 / 1024, 204 / 576] };
const NET_GLOW = { pos: [849 / 1024 - 1, 1 - 826 / 576], size: [160 / 1024, 260 / 576] };

/** The net of the boat as a button: a glow and an invisible clickable area. Returns { target, pulse, still }. */
function makeNetButton() {
  const glow = makeImage(IMAGES.netGlow, NET_GLOW.pos, NET_GLOW.size);
  const target = new visual.Rect({
    win: psychoJS.window, units: 'norm', pos: BOAT_NET.pos, width: BOAT_NET.size[0] + 0.03,
    height: BOAT_NET.size[1] + 0.03, fillColor: WHITE, lineWidth: 0, opacity: 0,
  });
  show(glow, target);
  target.press = () => { glow.opacity = 1; return pressImage(glow, NET_GLOW.size); };
  return {
    target,
    pulse: (start) => { glow.opacity = 0.6 + 0.4 * Math.sin(2 * Math.PI * (now() - start) / 1.2); },
    still: () => { glow.opacity = 0.8; },
  };
}

/** waitForClick, with `onFrame` called every frame. */
async function waitForClickAnimated(targets, onFrame, autoChoice, keys) {
  const clicked = waitForClick(targets, autoChoice, keys);
  let result = null;
  clicked.then((r) => { result = r; });
  while (result === null) {
    onFrame();
    await nextFrame();
  }
  return result;
}

// Practice: after REMINDER_DELAY seconds without an answer, the keys of the screen are shown again (the participant
// may have forgotten them). Not in the main task, where it would change the response times.
const REMINDER_DELAY = 5;

/** waitForClickAnimated with the reminder `text` (yellow, at `pos`) after REMINDER_DELAY: in the practice only, or
 * in every phase if `always`. */
async function waitWithReminder(text, pos, targets, onFrame, autoChoice, keys, always = false) {
  const reminder = always || state.phase === 'practice' ? await makeRichText(text, pos, 0.065, TIP_RGB) : null;
  const start = now();
  let reminded = false;
  return waitForClickAnimated(targets, () => {
    onFrame();
    if (reminder && !reminded && now() - start > REMINDER_DELAY * SPEED) {
      show(reminder);
      reminded = true;
    }
  }, autoChoice, keys);
}

/** The creatures and amounts of the last trial (zone.shown); returns { name, pos, value, icon } of each. */
function drawShownCreatures(zone, opacity = 1) {
  const { row, positionRow } = zone.shown;
  return CONFIG.options.map((name) => {
    const pos = [positionRow[`${name}_choice_width`], positionRow[`${name}_choice_height`]];
    return { name, pos, value: row[`${name}_val`], icon: drawCreature(name, pos, row[`${name}_val`], opacity) };
  });
}

/** Between two catches: the creatures of the last trial stay on screen; the net of the boat glows (Space: fish again). */
async function fishAgainButton(zone, explain = null, arrows = [], textPos = TUTORIAL_TEXT) {
  drawScene(zone);
  drawShownCreatures(zone);
  if (explain) show(await makeRichText(explain, textPos.explain, 0.065), ...await Promise.all(arrows.map((points) => makeArrow(points))));
  await wait(CONFIG.fishAgainDelay);
  if (state.phase === 'tutorial') {
    show(await makeRichText('Press [Space] to fish again.', explain ? textPos.action : [0, 0.15], 0.075, TIP_RGB));
  }
  const net = makeNetButton();
  const start = now();
  await waitWithReminder('Press [Space] to fish again.', [0, 0.15], [net.target], () => net.pulse(start), undefined,
    [[KEY.space]]);
}

// ======================================================================================
// GOAL SETTING (after trial 1): click / drag on the gauge (mouse or touchpad); the creatures of trial 2 are shown
// ======================================================================================

/** Coins earned for reaching a goal. */
const coinsForGoal = (goal) => Math.round(goal / CONFIG.pointsPerCoin);

async function goalSettingScreen(zone, nextRow, tip = false) {
  drawScene(zone);
  zone.shown = { row: nextRow, positionRow: zone.layout ?? nextRow };   // the creatures of the next trial
  drawShownCreatures(zone);
  // tip: true (slide tutorial): one yellow instruction; or { explain, action, chosenExplain, chosenAction } (integrated
  // tutorial): white explanation and yellow action, replaced by the chosen* ones once a goal is chosen
  let tipChosen = [];
  let tipFirst = [];
  if (tip === true) {
    show(await makeRichText('Click or drag in the glowing band to set your goal.\nLook at the coins you would earn, then press [Space] to confirm.',
      [0, 0.2], 0.06, TIP_RGB));
  } else if (tip) {
    const lines = async (explain, action) => [
      ...(explain ? [await makeRichText(explain, GOAL_TIP_POS.explain, 0.065)] : []),
      ...(action ? [await makeRichText(action, GOAL_TIP_POS.action, 0.065, TIP_RGB)] : [])];
    tipFirst = await lines(tip.explain, tip.action);
    tipChosen = await lines(tip.chosenExplain, tip.chosenAction);
    show(...tipFirst);
  }
  const minLength = netToLength(CONFIG.goalMin);
  const maxLength = netToLength(CONFIG.goalMax);
  // band of the possible goals, pulsing until the first choice. It is made again (not changed) when it stops:
  // PsychoJS redraws a changed stimulus on top, which would put the band over the goal
  const makeBand = (opacity) => [
    makeBar(GAUGE.left + minLength, GAUGE.y, maxLength - minLength, 0.13, 'white', opacity),
    new visual.Rect({
      win: psychoJS.window, units: 'norm', pos: [GAUGE.left + (minLength + maxLength) / 2, GAUGE.y],
      width: maxLength - minLength, height: 0.13, fillColor: undefined, lineColor: WHITE, lineWidth: 3, opacity: 0.9,
    })];
  let bandStims = makeBand(0.25);
  const band = bandStims[0];
  show(...bandStims);
  const pulse = () => { band.opacity = 0.32 + 0.18 * Math.sin(2 * Math.PI * (now() - start) / 1.2); };

  const snap = (net) => {
    const stepped = CONFIG.goalMin + Math.round((net - CONFIG.goalMin) / CONFIG.goalStep) * CONFIG.goalStep;
    return Math.min(CONFIG.goalMax, Math.max(CONFIG.goalMin, stepped));
  };
  const start = now();
  let goal = null;
  let goalStims = [];
  let button = null;
  let firstChoiceRt = null;

  const setGoal = (newGoal) => {
    if (newGoal === goal) return;
    goal = newGoal;
    hide(goalStims);
    if (firstChoiceRt === null) {
      firstChoiceRt = now() - start;
      hide(tipFirst);
      show(...tipChosen);
      hide(bandStims);
      bandStims = makeBand(0.25);
      show(...bandStims);
    }
    // goal box (opaque, over the band) and coins earned if it is reached
    const labelX = Math.min(GAUGE.left + netToLength(goal), 0.86);
    goalStims = [makeGoalBox(goal, 1),
      makeImage(IMAGES.bag, [labelX - 0.04, GAUGE.y + 0.13], [0.06, 0.107]),
      makeText(`+ ${coinsForGoal(goal)}`, [labelX + 0.045, GAUGE.y + 0.13], 0.06, 0.3, GAIN_COLOUR)];
    show(...goalStims);
  };

  if (AUTO) {
    await wait(FAST ? 0 : 1);
    goal = snap(CONFIG.goalMin + Math.random() * (CONFIG.goalMax - CONFIG.goalMin));
  } else {
    takeKeys();
    let wasPressed = mouse.getPressed()[0] === 1;
    confirm: while (true) {
      await nextFrame();
      if (goal === null) pulse();
      // Space or a click on the green check confirms, once a goal is chosen (the goal itself: mouse or touchpad only)
      if (takeKeys().includes(KEY.space) && goal !== null) break confirm;
      const pressed = mouse.getPressed()[0] === 1;
      const newPress = pressed && !wasPressed;   // a new click (not a drag on the gauge going on)
      wasPressed = pressed;
      if (newPress && button !== null && button.rect.contains(mouse)) break confirm;
      if (pressed) {
        const [x, y] = mouse.getPos();
        const onGauge = Math.abs(y - GAUGE.y) < 0.1 && x >= GAUGE.left - 0.05 && x <= GAUGE.left + CONFIG.netGaugeLength + 0.05;
        if (onGauge) {
          setGoal(snap(lengthToNet(x - GAUGE.left)));
          continue;
        }
      }
      if (goal !== null && button === null) {
        // green check: Space or a click on it confirms
        button = makeIconButton('check', [0, -0.02], 0.18);
        showButton(button);
      }
    }
  }
  const rt = now() - start;
  if (button !== null) await button.rect.press();
  zone.goal = goal;
  logEvent('goal', {
    ...dayFields(zone), net_creature: zone.option, net: zone.net, goal: zone.goal, rt: round3(rt),
    rt_first_click: round3(firstChoiceRt),
  });
  clearScreen();
}

// ======================================================================================
// PROBE (continue / leave)
// ======================================================================================

/** "Keep fishing or leave?" forceLeave (tutorial): only "Leave" possible. */
const PROBE = {
  fade: 0.65,                                    // opacity of the creatures of the last catch
  panel: { pos: [0, 0.12], size: [0.72, 0.2] },  // the question, between the creatures (above the mast)
  arrow: { pos: [0.3, -0.48], side: 0.3 },       // leave: right of the boat
  reminderPos: [0, -0.06],                       // keys, below the panel
};
const PROBE_DELAY = 0.5;   // s before the answer to "keep fishing or leave?" is taken

async function probeScreen(zone, forceLeave = false) {
  // the creatures of the last catch stay on screen, faded (the next catch can be compared with them, while the screen
  // still looks different from a catch); the question in a panel in the free sea between them
  drawScene(zone);
  drawShownCreatures(zone, PROBE.fade);
  show(new visual.Rect({
    win: psychoJS.window, units: 'norm', pos: PROBE.panel.pos, width: PROBE.panel.size[0], height: PROBE.panel.size[1],
    fillColor: new util.Color('#0a1e37'), lineColor: WHITE, lineWidth: 2, opacity: 0.6,
  }), makeText('Keep fishing or leave?', PROBE.panel.pos, 0.07));
  if (forceLeave) show(await makeRichText('This time, press [\u2192] to leave and see what happens.', PROBE.reminderPos, 0.065, TIP_RGB));
  // keep fishing: the net of the boat (steady glow, so it does not draw the eye more than leave); leave: an orange
  // arrow to the right of the boat
  const net = makeNetButton();
  net.still();
  const leave = makeIconButton('leaveArrow', PROBE.arrow.pos, PROBE.arrow.side);
  showButton(leave);
  // keyboard: Space = keep fishing (as fish again), right arrow = leave (not left / right for keep / leave: the
  // arrows also choose the creatures, and two meanings for the left arrow were confusing). Answers are taken PROBE_DELAY s after
  // the question appears (keys pressed before are ignored); rt is counted from then. The keys are shown again after
  // REMINDER_DELAY s without an answer, in every phase.
  await wait(PROBE_DELAY);
  const { index, rt } = forceLeave
    ? { ...(await waitForClick([leave.rect], undefined, [[KEY.right]])), index: 1 }
    : await waitWithReminder('Press [Space] to keep fishing, or [\u2192] to leave.', PROBE.reminderPos, [net.target, leave.rect],
      () => {}, () => (Math.random() < 0.15 ? 1 : 0), [[KEY.space], [KEY.right]], true);
  const decision = index === 0 ? 'continue' : 'leave';
  logEvent('probe', { ...dayFields(zone), net_creature: zone.option, net: zone.net, goal: zone.goal, decision, rt: round3(rt) });
  // the screen is not cleared here: the next screen (next catch or end of the day) clears it just before drawing, in
  // the same frame. Clearing here left a frame with an empty screen now and then (a brief flash).
  return decision;
}

// ======================================================================================
// END OF THE DAY: outcome, then ratings
// ======================================================================================

// Merchant boat, waterline on the fishing boat's (sizes in px of the 2048 x 1152 backgrounds).
const MERCHANT = { size: [650 / 1024, 325 / 576], y: -0.6 + (262.5 - 162.5) / 576, x: 0.52, offScreenX: 1.35 };

/** End of the day: outcome panel; when the goal is reached, a merchant boat buys the catch. */
async function endOfBlockScreen(zone, outcome) {
  const sold = outcome === 'goal_reached';
  const coins = sold ? coinsForGoal(zone.goal) : 0;
  state.coins += coins;
  logEvent('day_end', {
    ...zone.info, trial_in_day: zone.trial, trial_in_session: state.trialsDone, net_creature: zone.option,
    net: zone.net, goal: zone.goal, outcome, coins_gained: coins, coins: state.coins,
  });

  const titles = {
    goal_reached: ['Goal reached!', [-0.2, 0.85, -0.2]],
    abandoned: ['You left', [1, 0.45, 0.3]],
    block_limit: ['End of the day', [1, 0.6, -0.2]],
    no_trials_remaining: ['Your expedition is over', [1, 0.45, 0.3]],
  };
  const [title, colour] = titles[outcome];

  clearScreen();
  drawBackground(false);
  const gauge = drawNetGauge(zone);
  show(await makeRoundedPanel([0, 0.15], 0.8, 0.85), makeText(title, [0, 0.45], 0.1, 1.6, new util.Color(colour)));
  const bag = makeImage(IMAGES.bag, [-0.09, 0.1], [0.1, 0.18]);
  const result = [makeText(sold ? 'Catch sold' : 'Nothing to sell', [0, 0.28], 0.065), bag,
    makeText(`+ ${coins}`, [0.06, 0.1], 0.1, 1.6, sold ? GAIN_COLOUR : new util.Color([0.4, 0.4, 0.4])),
    makeText(`Total: ${state.coins} coins`, [0, -0.1], 0.065)];
  if (sold) {
    const ship = makeImage(IMAGES.merchant, [MERCHANT.offScreenX, MERCHANT.y], MERCHANT.size);
    show(ship);
    await glide(ship, [MERCHANT.offScreenX, MERCHANT.y], [MERCHANT.x, MERCHANT.y], CONFIG.merchantDuration);
    hide(gauge);
    drawNetGauge({ ...zone, option: null }, { net: 0 });
    show(...result);
    await wait(CONFIG.merchantStay);
    ship.flipHoriz = true;
    await glide(ship, [MERCHANT.x, MERCHANT.y], [MERCHANT.offScreenX, MERCHANT.y], CONFIG.merchantDuration);
  } else {
    bag.opacity = 0.4;
    show(...result);
    await wait(CONFIG.outcomeMinDuration);
  }
  const button = await makeKeyButton('Continue', [0, -0.5]);
  showButton(button);
  await waitForClick([button.rect], undefined, [[KEY.space]]);
  clearScreen();
}

/** Rating sliders; Confirm works once every slider is answered. Returns { ratings, rt }. */
async function sliderScreen(title, items, autoValue) {
  clearScreen();
  drawBackgroundImage(IMAGES.plainSea);
  show(title.includes('**') ? await makeRichText(title, [0, 0.8], 0.065) : makeText(title, [0, 0.82], 0.065));
  const sliders = items.map((item) => {
    show(makeText(item.question, [0, item.y + 0.12], 0.055));
    const slider = new visual.Slider({
      win: psychoJS.window, pos: [0, item.y], size: [1.0, 0.05], units: 'norm', labels: item.labels, ticks: item.ticks,
      granularity: 0, style: ['RATING'], fontFamily: TEXT_FONT, fontSize: 0.045,
      color: WHITE, lineColor: WHITE, markerColor: new util.Color([1, -0.24, -0.18]),
    });
    show(slider);
    return slider;
  });
  // smooth disc images replace the pixelated PsychoJS markers
  const [w, h] = psychoJS.window.size;
  const markerSide = 0.055;
  const markers = sliders.map((slider) => {
    const marker = makeImage(IMAGES.sliderMarker, [0, -2], [markerSide * h / w, markerSide]);
    show(marker);
    return marker;
  });
  const moveMarkers = () => sliders.forEach((slider, i) => {
    if (slider._marker) slider._marker.alpha = 0;
    const rating = slider.markerPos;
    const item = items[i];
    const [first, last] = [item.ticks[0], item.ticks[item.ticks.length - 1]];
    markers[i].pos = rating === undefined || rating === null
      ? [0, -2]   // off screen until used
      : [((rating - first) / (last - first) - 0.5) * 1.0, item.y];
    // redrawn every frame so the disc stays above the slider (PsychoJS redraws a changed slider on top)
    markers[i]._needUpdate = true;
  });
  const button = await makeKeyButton('Confirm', [0, -0.82]);
  showButton(button);
  const start = now();
  if (AUTO) {
    await wait(FAST ? 0 : 1);
    clearScreen();
    return { ratings: items.map((item) => autoValue(item)), rt: now() - start };
  }
  while (true) {
    await waitForClickAnimated([button.rect], moveMarkers, undefined, [[KEY.space]]);
    const ratings = sliders.map((slider) => slider.getRating());
    if (ratings.every((r) => r !== undefined)) { clearScreen(); return { ratings, rt: now() - start }; }
  }
}

// Trend rating: a best guess and a zone where the trend could also be (its width: the uncertainty), on a -1..1 line.
const INTERVAL = { y: 0.05, length: 1.0, startHalfWidth: 0.2, handleGrab: 0.035 };
const ZONE_HEX = '#F5B82E';   // yellow edges and zone, as on the instruction slide
const GUESS_HEX = '#FF6169';  // colour of the disc (images/icons/slider_marker.png): the best guess and its caption

/** Trend rating: click on the line for the best guess (disc); a zone appears around it, always symmetric and inside
 * the line: dragging either yellow edge widens or narrows it on both sides (narrow: sure, wide: unsure). Dragging
 * elsewhere on the line moves the guess with its zone; near an end of the line the zone shrinks (both sides) so that
 * it stays inside, and grows back to the chosen width when the guess moves away. Confirm (click or Space) once a guess
 * is made. Returns { best, half, low, high, rt, rtFirst } (-1..1; half: half-width of the zone shown). */
async function intervalRatingScreen(title, labels) {
  clearScreen();
  drawBackgroundImage(IMAGES.plainSea);
  const { y, length } = INTERVAL;
  const xOf = (r) => r * length / 2;
  const rOf = (x) => Math.max(-1, Math.min(1, x / (length / 2)));
  show(await makeRichText(title, [0, 0.6], 0.065),
    makeBar(-length / 2, y, length, 0.006, 'white', 1),
    ...[-1, 0, 1].map((r) => makeBar(xOf(r) - 0.002, y, 0.004, 0.05, 'white', 1)),
    ...labels.map((label, k) => makeText(label, [xOf(k - 1), y - 0.09], 0.045)),
    await makeRichText('Click on the line for your **best guess**, then drag the **yellow edges**,\n'
      + 'a narrow zone if you are sure, a wide zone if you are not.', [0, -0.42], 0.05));
  const bestLabel = makeText('Your best guess', [0, -2], 0.045, 1.6, new util.Color(GUESS_HEX));
  const zoneLabel = makeText('Where it could also be', [0, -2], 0.045, 1.6, new util.Color(ZONE_HEX));
  show(bestLabel, zoneLabel);
  const button = await makeKeyButton('Confirm', [0, -0.7]);
  const [w, h] = psychoJS.window.size;
  let best = null;
  let half = INTERVAL.startHalfWidth;
  let dynamic = [];
  const shown = () => Math.min(half, 1 - Math.abs(best));   // half-width shown: the zone stays inside the line
  const edges = () => [best - shown(), best + shown()];
  const redraw = () => {   // the zone, its edges and the disc, made again (a changed stimulus would be drawn on top)
    hide(dynamic);
    const [low, high] = edges();
    const [left, right] = [xOf(low), xOf(high)];
    dynamic = [
      new visual.Rect({ win: psychoJS.window, units: 'norm', pos: [(left + right) / 2, y], width: Math.max(right - left, 0.002),
        height: 0.09, fillColor: new util.Color(ZONE_HEX), lineColor: new util.Color(ZONE_HEX), lineWidth: 0, opacity: 0.3 }),
      makeBar(left - 0.007, y, 0.014, 0.12, ZONE_HEX, 1),
      makeBar(right - 0.007, y, 0.014, 0.12, ZONE_HEX, 1),
      makeImage(IMAGES.sliderMarker, [xOf(best), y], [0.055 * h / w, 0.055]),
    ];
    show(...dynamic);
    bestLabel.pos = [xOf(best), y + 0.1];
    zoneLabel.pos = [xOf((low + high) / 2), y - 0.17];
  };

  const start = now();
  if (AUTO) {
    await wait(FAST ? 0 : 1);
    best = -1 + 2 * Math.random();
    half = Math.min(0.05 + 0.5 * Math.random(), 1 - Math.abs(best));
    clearScreen();
    return { best, half, low: best - half, high: best + half, rt: now() - start, rtFirst: 0 };
  }
  let rtFirst = null;
  let drag = null;
  let wasPressed = mouse.getPressed()[0] === 1;
  takeKeys();
  while (true) {
    await nextFrame();
    if (takeKeys().includes(KEY.space) && best !== null) break;
    const pressed = mouse.getPressed()[0] === 1;
    const [mx, my] = mouse.getPos();
    if (pressed && !wasPressed) {
      if (best !== null && button.rect.contains(mouse)) {
        if (button.rect.press) await button.rect.press();
        break;
      }
      if (Math.abs(my - y) < 0.09 && Math.abs(mx) <= length / 2 + 0.05) {
        const onEdge = best !== null && edges().some((edge) => Math.abs(mx - xOf(edge)) < INTERVAL.handleGrab);
        drag = onEdge ? 'edge' : 'best';
      }
    }
    if (!pressed) drag = null;
    if (pressed && drag) {
      const r = rOf(mx);
      const before = [best, shown()].join();
      if (best === null) {
        rtFirst = now() - start;
        best = r;
        showButton(button);
      } else if (drag === 'best') {
        best = r;
      } else {
        half = Math.min(Math.abs(r - best), 1 - Math.abs(best));   // symmetric: both edges move, up to the line's ends
      }
      if ([best, shown()].join() !== before) redraw();
    }
    wasPressed = pressed;
  }
  const [low, high] = edges();
  const result = { best, half: shown(), low, high, rt: now() - start, rtFirst };
  clearScreen();
  return result;
}

async function endOfBlockRatings(zone) {
  const random = (item) => item.ticks[0] + Math.random() * (item.ticks[item.ticks.length - 1] - item.ticks[0]);

  const emotions = ['excited', 'frustrated', 'satisfied', 'anxious'];
  let r = await sliderScreen('Right now, how much do you feel...', emotions.map((emotion, i) => (
    { question: emotion[0].toUpperCase() + emotion.slice(1), labels: ['Not at all', 'Very much'], ticks: [0, 10], y: 0.45 - i * 0.37 }
  )), random);
  const feelings = { ...Object.fromEntries(emotions.map((e, i) => [e, round3(r.ratings[i])])), rt: round3(r.rt) };

  // trend: best guess (trend_direction, -1..1) and the symmetric zone where it could also be (always inside the line:
  // narrower near its ends): trend_low..trend_high, trend_width = its width (the uncertainty)
  const t = await intervalRatingScreen('Overall, in this fishing spot, **from one catch to the next**,\nthe amounts of the creatures...',
    ['Strongly decrease', 'Stay stable', 'Strongly increase']);
  const trend = { trend_direction: round3(t.best), trend_low: round3(t.low), trend_high: round3(t.high),
    trend_width: round3(2 * t.half), rt_trend: round3(t.rt), rt_trend_first: round3(t.rtFirst) };

  // perceived difficulty of the goal of the day: -1 too easy, 0 about right, 1 too ambitious
  r = await sliderScreen('Looking back, your **goal** for this day was...', [
    { question: 'Your goal', labels: ['Too easy', 'About right', 'Too ambitious'], ticks: [-1, 0, 1], y: 0.05 },
  ], random);
  logEvent('ratings', { ...zone.info, ...feelings, ...trend, goal_difficulty: round3(r.ratings[0]),
    rt_goal_difficulty: round3(r.rt) });
}

// ======================================================================================
// END
// ======================================================================================

async function endScreen(outcome) {
  logEvent('session_end', { phase: 'main', outcome, trial_in_session: state.trialsDone, coins: state.coins });
  if (AUTO) printAutoSummary();
  await messageScreen(`Thank you for playing!\n\nDuring your fishing expedition, you earned ${state.coins} coins.\n\n`
    + 'You will receive a bonus payment based on the coins you earned.', 'Finish');
  sessionStatus = 'finished';
  await quitAndSave('Your data have been saved.', true);
}

/** Auto mode: summary of the session in the console and the page title. */
function printAutoSummary() {
  const practice = rows.filter((r) => r.phase === 'practice');
  const main = rows.filter((r) => r.phase === 'main');
  const count = (event, key, value) => main.filter((r) => r.event === event && (key === undefined || r[key] === value)).length;
  const summary = {
    practice_trials: practice.filter((r) => r.event === 'trial').length,
    practice_days: practice.filter((r) => r.event === 'day_end').length,
    trials: count('trial'),
    days: count('day_end'),
    goal_reached: count('day_end', 'outcome', 'goal_reached'),
    abandoned: count('day_end', 'outcome', 'abandoned'),
    block_limit: count('day_end', 'outcome', 'block_limit'),
    no_trials_remaining: count('day_end', 'outcome', 'no_trials_remaining'),
    probes: count('probe'),
    coins: state.coins,
    trials_per_spot: Object.fromEntries([...new Set(main.map((r) => r.spot).filter(Boolean))]
      .map((m) => [m, main.filter((r) => r.event === 'trial' && r.spot === m).length])),
  };
  console.log(`AUTO_SUMMARY ${JSON.stringify(summary)}`);
  document.title = `AUTO_SUMMARY ${JSON.stringify(summary)}`;
}
