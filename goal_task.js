/*
 * Goal-setting fishing task (PsychoJS). Parameters: goal_task_config.js. Schedule: schedules_fmri/ (Simulation/schedule.py).
 *
 *   Session  : welcome -> step-by-step tutorial (slides and guided screens) -> practice (3 spots, one day each)
 *              -> comprehension quiz -> "Your fishing trip begins!" -> main task -> end
 *   Main task: 9 fishing spots (megablocks, one background each); a spot ends after the day during which the session
 *              reaches its `ends_at_trial` (megablocks.csv). When the trip time (session trials) is over, the game stops
 *              and the net is lost.
 *   Day      : (block) trial 1 (free choice) -> goal setting -> trials, with a "keep fishing or leave?" probe after
 *              trial 3, 5, 7... -> end of the day (goal reached / left / 20-catch limit) -> end-of-day ratings.
 *   Trial    : choice screen -> catch (the net grows; it is emptied first if the creature changed) -> click on the
 *              net of the boat to fish again.
 *
 * URL options (testing):  ?participant=XYZ  skips the participant dialog;  ?auto=1  plays automatically;
 *   ?fast=1  shortens all durations;  ?speed=2  twice as fast;  ?megablock=N  skips the instructions, the practice
 *   and the quiz and starts at spot N;  ?practice=1  starts at the practice;  ?quiz=1  starts at the quiz;
 *   ?envorder=3,1,2,...  imposes the order of the backgrounds.
 *
 * Each screen is an async function that the session `await`s, so the order of the functions is the order of the task.
 */

import { core, util, visual } from './lib/psychojs-2024.1.0.js';
import { CONFIG } from './goal_task_config.js';

const { PsychoJS } = core;
const { Scheduler } = util;

const URL_PARAMS = new URLSearchParams(window.location.search);
const AUTO = URL_PARAMS.get('auto') === '1';
const SPEED_UP = Number(URL_PARAMS.get('speed')) > 0 ? Number(URL_PARAMS.get('speed')) : null;  // ?speed=2: twice as fast
const FAST = SPEED_UP ? false : URL_PARAMS.has('fast') ? URL_PARAMS.get('fast') === '1' : AUTO;  // auto mode is fast unless fast=0
const SPEED = SPEED_UP ? 1 / SPEED_UP : FAST ? 0.02 : 1;  // multiplies every duration (and the 1 s per auto decision)

const expName = 'goal_task';
const expInfo = { participant: URL_PARAMS.get('participant') || '' };

// ======================================================================================
// PsychoJS set-up
// ======================================================================================

const psychoJS = new PsychoJS({ debug: false });
window.psychoJS = psychoJS;  // for checking in the browser console
psychoJS.openWindow({
  fullscr: !AUTO,
  color: new util.Color([-0.24, -0.01, 0.18]),
  units: 'norm',
  waitBlanking: true,
});

const flowScheduler = new Scheduler(psychoJS);
const cancelScheduler = new Scheduler(psychoJS);
if (expInfo.participant) {
  psychoJS.schedule(flowScheduler);
} else {
  psychoJS.schedule(psychoJS.gui.DlgFromDict({ dictionary: expInfo, title: 'Fishing game' }));
  psychoJS.scheduleCondition(() => psychoJS.gui.dialogComponent.button === 'OK', flowScheduler, cancelScheduler);
}

// The whole task runs in `runSession`; this scheduler task only advances it one screen refresh at a time.
let frameWaiters = [];
let sessionStatus = 'running';
flowScheduler.add(() => {
  expInfo.date = util.MonotonicClock.getDateStr();
  expInfo.expName = expName;
  psychoJS.experiment.dataFileName = `data/${expInfo.participant}_${expName}_${expInfo.date}`;
  runSession().then(
    () => { sessionStatus = 'finished'; },
    (error) => { console.error(error); sessionStatus = 'error'; psychoJS.quit({ message: `Error: ${error}`, isCompleted: false }); },
  );
  return Scheduler.Event.NEXT;
});
flowScheduler.add(() => {
  if (psychoJS.eventManager.getKeys({ keyList: ['escape'] }).length > 0) {
    sessionStatus = 'escaped';
    psychoJS.quit({ message: 'The task was stopped (Escape).', isCompleted: false });
    return Scheduler.Event.QUIT;
  }
  const waiters = frameWaiters;
  frameWaiters = [];
  waiters.forEach((resolve) => resolve());
  return sessionStatus === 'running' ? Scheduler.Event.FLIP_REPEAT : Scheduler.Event.NEXT;
});
cancelScheduler.add(() => { psychoJS.quit({ message: 'Cancelled.', isCompleted: false }); return Scheduler.Event.QUIT; });

// ---- images (all downloaded before the task starts) ---------------------------------

const IMAGES = {
  plainSea: 'images/sea_plain.png',   // welcome, text and rating screens
  net: 'images/fishing_net.png',
  bag: 'images/money_bag.png',
  merchant: 'images/merchant_boat.png',   // buys the catch when a goal is reached (tools/make_merchant_boat.py)
  ripple: 'images/ripple.png',        // soft ring on the water where the net lands (tools/make_ripple.py)
  // icons of the action buttons (tools/make_button_icons.py)
  sunrise: 'images/icons/sunrise.png',   // Go (new day)
  leave: 'images/icons/leave.png',       // Leave
  check: 'images/icons/check.png',       // Confirm (goal)
  pin: 'images/icons/pin.png',           // new fishing spot
  sliderMarker: 'images/icons/slider_marker.png',   // smooth round cursor of the rating sliders
  netGlow: 'images/net_glow.png',        // glow on the net of the fishing boat (fish again / keep fishing)
  ...CONFIG.optionImages,
};
const backgroundFile = (environment) => `${CONFIG.environmentFolder}/${environment.background}`;
// Instruction slides (exported from images/instructions/instructions.pptx), by key, in their order of appearance.
const SLIDES = ['trip', 'creatures', 'bars', 'net', 'one_type', 'slight_1', 'slight_2', 'larger_1', 'larger_2',
  'switch_best', 'goal_1', 'goal_2', 'goal_3', 'goal_time', 'trip_time', 'sell', 'leave', 'day_limit', 'spot', 'feelings',
  'trend_rating', 'recap', 'practice', 'start'];
const slidePath = (key) => `images/instructions/${key}.jpg`;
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
let shown = [];  // stimuli currently on screen
let backgroundStim = null;  // background image on screen
const backgroundStims = {};  // one background image per file, created once and reused

function show(...stims) {
  for (const stim of stims) { stim.setAutoDraw(true); shown.push(stim); }
}

/**
 * Removes a stimulus from the screen and frees its memory (thousands are created in a session).
 * setAutoDraw(false) must come first: release() alone leaves the stimulus in the window's draw list.
 */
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
  if (backgroundStim) backgroundStim.setAutoDraw(false);  // the large background images are kept and reused
}

/** Full-screen background image (drawn first, so that everything else is on top). */
function drawBackgroundImage(file) {
  if (!backgroundStims[file]) backgroundStims[file] = makeImage(file, [0, 0], [2, 2]);
  backgroundStim = backgroundStims[file];
  backgroundStim.setAutoDraw(true);
}

// Typography of the instruction slides: white sans-serif (Helvetica / Arial) with a soft dark drop shadow.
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

/** Dark transparent panel (coins and trip time, end of the day). */
function makePanel(pos, width, height, opacity) {
  return new visual.Rect({
    win: psychoJS.window, units: 'norm', pos, width, height,
    fillColor: new util.Color('black'), lineColor: new util.Color('black'), lineWidth: 0, opacity,
  });
}

/** Button of the task: white rectangle with a black label. */
function makeWhiteButton(label, pos, width = 0.45, height = 0.1) {
  return {
    rect: new visual.Rect({
      win: psychoJS.window, units: 'norm', pos, width, height, fillColor: WHITE,
      lineColor: new util.Color('black'), lineWidth: 1, opacity: 0.85,
    }),
    text: makeText(label, pos, 0.06, 1, new util.Color('black')),
  };
}

/**
 * Action button: an icon alone (IMAGES[icon]), directly on the scene, with an invisible clickable area around it. The
 * icon grows a little while the mouse is over it (waitForClick), so that it looks clickable.
 */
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

/**
 * Label of a button that Space also presses: "(Space)" is added only the first time this button appears (it is then
 * known), e.g. "Next (Space)" on the first slide, then "Next".
 */
const spaceHintShown = new Set();
function spaceLabel(label) {
  if (spaceHintShown.has(label)) return label;
  spaceHintShown.add(label);
  return `${label} (Space)`;
}

/** Next button of the instructions (bottom right of the slides): solid white, black "Next" with an arrow. */
function makeNextButton() {
  const pos = [0.8, -0.93];
  const rect = new visual.Rect({
    win: psychoJS.window, units: 'norm', pos, width: 0.26, height: 0.1, fillColor: WHITE,
    lineColor: new util.Color('black'), lineWidth: 2, opacity: 1,
  });
  return { rect, parts: [makeText(spaceLabel('Next'), pos, 0.055, 1, new util.Color('black'))] };
}

function showButton(button) { show(button.rect, ...(button.parts ?? [button.text])); }

// ---- keyboard: everything can be done with the keyboard (the mouse works too), except the rating sliders.
// Space: continue / confirm / fish again / keep fishing; arrow keys: choices (left, up, right: the creature at that
// position; right: leave; left / right: move the goal); A, B, C: answers of the quiz.
const KEY = { space: 'space', left: 'ArrowLeft', up: 'ArrowUp', right: 'ArrowRight' };
const keyQueue = [];
window.addEventListener('keydown', (event) => {
  // some keydown events have no key (browser autofill, password managers, extensions): ignored
  if (typeof event.key !== 'string' || event.key === '') return;
  const key = event.key === ' ' ? KEY.space : event.key.length === 1 ? event.key.toLowerCase() : event.key;
  if (key === KEY.space || key.startsWith('Arrow')) event.preventDefault();   // no scrolling of the page
  if (event.repeat && !key.startsWith('Arrow')) return;   // holding Space does not skip screens (arrows repeat: goal)
  keyQueue.push(key);
});
/** Key presses since the last call (oldest first). */
const takeKeys = () => keyQueue.splice(0);

/** Arrow key of a creature, from its screen position (the three positions: left, top, right). */
const creatureKey = (pos) => (pos[0] < -0.3 ? KEY.left : pos[0] > 0.3 ? KEY.right : KEY.up);

/**
 * Waits until one of `targets` (rectangles) is clicked, or one of its keys is pressed (keys[i]: the keys of
 * targets[i]); returns { index, rt, input: 'mouse' | 'keyboard' }. A click counts when the button goes down, so a
 * button already held when the screen appears is ignored, and keys pressed before the screen appears are ignored.
 * `autoChoice` gives the index chosen in auto mode.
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
      if (target.hover) {                // icon buttons grow a little under the mouse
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

/**
 * Press animation of the chosen target, when it has one (target.press: icon buttons and the net), like a button being
 * pushed; then returns `result` (its rt is the time of the choice, before the animation).
 */
async function pressed(target, result) {
  if (target?.press) await target.press();
  return result;
}

/** Press animation of an image: it shrinks quickly, then springs back to its size (about 0.25 s). */
function pressImage(image, size) {
  return animate(0.25, (e, t) => {
    const k = t < 0.4 ? 1 - 0.2 * (t / 0.4) : 0.8 + 0.2 * Math.sin((Math.PI / 2) * (t - 0.4) / 0.6) + 0.06 * Math.sin(Math.PI * (t - 0.4) / 0.6);
    image.size = [size[0] * k, size[1] * k];
  });
}

/** Waits for a click anywhere on the screen or Space (a button already held when the screen appears is ignored). */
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
async function messageScreen(text, buttonLabel = spaceLabel('Continue'), size = 0.08) {
  clearScreen();
  drawBackgroundImage(IMAGES.plainSea);
  show(makeText(text, [0, 0.15], size, 1.7));
  const button = makeWhiteButton(buttonLabel, [0, -0.5], 0.45);
  showButton(button);
  await waitForClick([button.rect], undefined, [[KEY.space]]);
  clearScreen();
}

// ---- data: one row per event (trial, goal, probe, day end, ratings) --------------------

const rows = [];
window.taskData = rows;  // visible in the browser console for checking

function logEvent(event, fields) {
  const row = { participant: expInfo.participant, event, time: Number(now().toFixed(3)), ...fields };
  for (const [key, value] of Object.entries(row)) psychoJS.experiment.addData(key, value);
  psychoJS.experiment.nextEntry();
  rows.push(row);
}

// ======================================================================================
// Schedule
// ======================================================================================

/** Fetches a text file, trying again a few times (a network hiccup must not stop the whole session). */
async function fetchText(path, attempts = 4) {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(path);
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
  index.forEach((entry, i) => { entry.trials = trials[i]; });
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
 * Chooses which background (CONFIG.environments) each megablock shows, so that the backgrounds are not tied to
 * the trends of the schedule (fMRI: images differ in contrast and detail). With CONFIG.randomEnvironmentOrder, the
 * order is a random permutation drawn from the participant id (the same id always gives the same order, e.g. after
 * a restart); otherwise the schedule order is used. With CONFIG.oneOfEachGroupPerRun, each run shows one background
 * of each `group` (similar backgrounds never in the same run). Testing: ?envorder=3,1,2,... imposes an order.
 * Each megablock gets its `environmentConfig` (entry of CONFIG.environments); the order is saved in the data.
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
      // each run shows one background of each group (similar landscapes never in the same run), in random order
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
  logEvent('environment_order', {
    environment_order: order.join(' '),
    backgrounds: order.map((k) => CONFIG.environments[k - 1].name).join(' | '),
  });
}

/** Waits until PsychoJS has downloaded the images (it downloads them in the background). */
async function imagesDownloaded() {
  const ready = (path) => { try { psychoJS.serverManager.getResource(path, true); return true; } catch (e) { return false; } };
  while (!IMAGE_FILES.every(ready)) await nextFrame();
}

// ======================================================================================
// SESSION
// ======================================================================================

const state = {
  phase: 'main',   // 'practice' or 'main' (saved in every data row of a day)
  trialsDone: 0,   // trials played in the session (the trip time ring shows the part already played)
  coins: 0,
  blockCount: 0,   // days started in the session
};
const remainingTrials = () => CONFIG.totalTrials - state.trialsDone;

async function runSession() {
  mouse = new core.Mouse({ win: psychoJS.window });
  show(makeText('Loading...', [0, 0]));
  const schedule = await loadSchedule();
  const practiceDays = await Promise.all(CONFIG.practiceDays.map((file) => loadCsv(`${CONFIG.scheduleDir}/${file}`)));
  assignBackgrounds(schedule);
  await prepareYearImages();
  await imagesDownloaded();
  clearScreen();

  await welcomeScreen();
  if (!URL_PARAMS.has('megablock')) {   // testing: ?megablock=N skips the instructions, the practice and the quiz
    const skipTo = URL_PARAMS.has('quiz') ? 'quiz' : URL_PARAMS.has('practice') ? 'practice' : null;   // testing
    if (!skipTo) await runTutorial();
    if (skipTo !== 'quiz') {
      for (const key of ['recap', 'practice']) await slideScreen(key);
      await runPractice(practiceDays);
    }
    await runQuiz();
    await slideScreen('start');
  }

  const outcome = await runMainTask(schedule);
  await endScreen(outcome);
}

/** First screen: the plain sea and a welcome message; Space (or a click anywhere) starts the game. */
async function welcomeScreen() {
  clearScreen();
  drawBackgroundImage(IMAGES.plainSea);
  show(makeText('Welcome to the study', [0, 0.2], 0.12),
    makeText('Press Space to start the fishing game', [0, -0.1], 0.07));
  const rt = await waitForAnyClick();
  logEvent('welcome', { rt: Number(rt.toFixed(3)) });
  clearScreen();
}

/** Instruction slide (full-screen image) with a Next button at the bottom right (the slides leave this corner free). */
async function slideScreen(key) {
  clearScreen();
  show(makeImage(slidePath(key), [0, 0], [2, 2]));
  const next = makeNextButton();
  showButton(next);
  const { rt } = await waitForClick([next.rect], undefined, [[KEY.space]]);
  logEvent('instruction_slide', { phase: state.phase, slide: key, rt: Number(rt.toFixed(3)) });
  clearScreen();
}

// ======================================================================================
// TUTORIAL: slides alternate with guided screens of the game at the tutorial spot (fixed amounts). During a guided
// screen, an instruction in yellow tells what to do, and only that action is possible. Like the practice, it has its
// own trip time and coins (restored afterwards); its data rows have phase = 'tutorial'.
// ======================================================================================

const TIP_COLOUR = new util.Color([1, 0.85, 0.3]);   // light yellow: only for what to do with the keyboard

/** Trials of the tutorial: CONFIG.tutorialValues changing a little from one catch to the next, fixed positions. */
function tutorialTrials(n = 20) {
  return Array.from({ length: n }, (_, k) => {
    const row = { test_trial_no: k + 1 };
    CONFIG.options.forEach((name, i) => {
      row[`${name}_val`] = CONFIG.tutorialValues[name] + Math.round(CONFIG.tutorialWiggle * Math.sin(1.7 * k + 2.1 * i));
      [row[`${name}_choice_width`], row[`${name}_choice_height`]] = CONFIG.tutorialPositions[name];
    });
    return row;
  });
}

async function runTutorial() {
  const saved = { ...state };
  state.phase = 'tutorial';
  currentEnvironment = CONFIG.tutorialEnvironment;
  const spot = { megablock: 0, environment: 0, trend: 0, environmentConfig: CONFIG.tutorialEnvironment };
  const trials = tutorialTrials();
  let day = 0;
  const block = (name) => ({ block_in_megablock: ++day, block_file: `tutorial_${name}`, trials });
  const firstCatch = (zone) => (zone.trial === 0 ? { text: CATCH_TIP } : null);

  await slideScreen('trip');
  // 1. catching creatures: the participant catches, catches the same creature again, then switches
  // (the amounts change from one catch to the next, and switching can be worth it, before trying)
  for (const key of ['creatures', 'bars', 'net', 'one_type', 'slight_1', 'slight_2', 'larger_1', 'larger_2', 'switch_best']) {
    await slideScreen(key);
  }
  await runCatchTutorial(spot, block('catch'));
  // 2. a whole day with a goal, up to the sale (no "keep fishing or leave?" question yet); the trip time (ring) comes
  // right after "each catch takes time", so that the cost of a bigger goal is clear before the guided day
  for (const key of ['goal_1', 'goal_2', 'goal_3', 'goal_time', 'trip_time', 'sell']) await slideScreen(key);
  await runBlock(spot, block('goal'), { guide: firstCatch, goalTip: true, noProbe: true });
  // 3. leaving: the question comes after the second catch, and only "Leave" can be clicked
  await slideScreen('leave');
  await runBlock(spot, block('leave'), { guide: firstCatch, goalTip: true, forceLeave: true });
  await slideScreen('day_limit');
  // 4. fishing spots and their trends, end-of-day questions (slides only)
  for (const key of ['spot', 'feelings', 'trend_rating']) await slideScreen(key);
  Object.assign(state, saved);
  logEvent('tutorial_end', {});
}

const CATCH_TIP = 'Press the arrow key pointing to a creature (\u2190 \u2191 \u2192) to catch it.';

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

/** The scene (background and net gauge) with a message (white: information) and a Continue button. */
async function sceneMessage(zone, text) {
  drawScene(zone);
  show(makeText(text, [0, 0.15], 0.075, 1.4));
  const button = makeWhiteButton(spaceLabel('Continue'), [0, -0.3], 0.45);
  showButton(button);
  await waitForClick([button.rect], undefined, [[KEY.space]]);
  clearScreen();
}

/**
 * Practice: one day at each of the CONFIG.practiceSpots (backgrounds of the main task), with the amounts of
 * CONFIG.practiceDays (one increasing, one decreasing and one stable day; the `trend` column of each file is saved in
 * the data), played like the main task (goal setting, probes) but without the end-of-day ratings. The practice has its
 * own trip time and coins: the main task starts at the beginning of the trip, with 0 coins. Data rows have phase = 'practice'.
 */
async function runPractice(days) {
  const saved = { ...state };
  state.phase = 'practice';
  for (const [k, trials] of days.entries()) {
    const spot = { megablock: 0, environment: 0, trend: trials[0].trend ?? 0, environmentConfig: PRACTICE_SPOTS[k] };
    await newEnvironmentScreen(spot);
    await runBlock(spot, { block_in_megablock: k + 1, block_file: CONFIG.practiceDays[k], trials });
  }
  Object.assign(state, saved);
  logEvent('practice_end', {});
  await messageScreen('End of the practice.\n\nThe coins of the practice do not count:\nyour real fishing trip starts with 0 coins.');
}

// ======================================================================================
// COMPREHENSION QUIZ (after the practice), built like the quiz of the previous task: each question shows an
// illustration (top right), the question (left) and three answers (A, B, C); a Next button appears once an answer is
// chosen. If any answer is wrong, the quiz starts again (at most CONFIG.quizMaxAttempts attempts).
// ======================================================================================

async function runQuiz() {
  await messageScreen('Before starting your fishing trip,\nplease answer a few questions about the game.', 'Start');
  for (let attempt = 1; attempt <= CONFIG.quizMaxAttempts; attempt++) {
    let allCorrect = true;
    for (const question of CONFIG.quiz) allCorrect = (await quizQuestion(question, attempt)) && allCorrect;
    logEvent('quiz_result', { attempt, passed: allCorrect });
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
  makeText('Press A, B or C to answer.', [-0.55, 0.03], 0.075, 0.85, TIP_COLOUR));
  const boxes = question.answers.map((answer, k) => {
    const pos = [0, -0.26 - 0.235 * k];
    const box = new visual.Rect({
      win: psychoJS.window, units: 'norm', pos, width: 1.84, height: 0.205,
      fillColor: new util.Color('black'), lineColor: WHITE, lineWidth: 2, opacity: 0.4,
    });
    show(box, makeText(`${'ABC'[k]}. ${answer}`, pos, 0.07, 1.76));
    return box;
  });
  const start = now();
  let chosen = null;
  let next = null;
  while (true) {
    const targets = next ? [...boxes, next.rect] : boxes;
    const { index } = await waitForClick(targets, () => (chosen === null ? question.correct : boxes.length),
      [['a'], ['b'], ['c'], [KEY.space]]);
    if (index === boxes.length) break;   // Next
    chosen = index;
    boxes.forEach((box, k) => {          // the chosen answer is outlined in green
      box.lineColor = k === chosen ? GAIN_COLOUR : WHITE;
      box.lineWidth = k === chosen ? 5 : 2;
    });
    if (!next) {
      next = makeNextButton();
      showButton(next);
    }
  }
  const correct = chosen === question.correct;
  logEvent('quiz', { attempt, question: question.id, answer: 'ABC'[chosen], correct, rt: Number((now() - start).toFixed(3)) });
  clearScreen();
  return correct;
}

async function runMainTask(schedule) {
  // testing only: ?megablock=N starts directly at megablock N (as if the previous ones had been played)
  const first = Math.max(1, Number(URL_PARAMS.get('megablock')) || 1) - 1;
  if (first > 0) state.trialsDone = schedule[first - 1].ends_at_trial;
  for (let m = first; m < schedule.length; m++) {
    const megablock = schedule[m];
    const isLast = m === schedule.length - 1;
    await newEnvironmentScreen(megablock);

    for (let b = 0; ; b++) {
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

let currentEnvironment = null;  // entry of CONFIG.environments (or the practice spot) shown now

async function newEnvironmentScreen(megablock) {
  currentEnvironment = megablock.environmentConfig;
  logEvent('new_environment', { phase: state.phase, megablock: megablock.megablock, environment: megablock.environment,
    trend: megablock.trend, background: currentEnvironment.name });
  clearScreen();
  drawBackground();
  show(makeText('A new fishing spot!', [0, 0.1], 0.12));
  if (state.phase === 'practice') show(makeText('(practice)', [0, -0.08], 0.07));
  // a map pin drops above the title (lands at y = 0.36 and bounces a little)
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

/** State of a day: net, goal, creature in the net, trials played; `info` is copied into every data row of the day. */
function newZone(megablock, block) {
  state.blockCount++;
  return {
    net: 0,
    goal: null,
    option: null,      // option chosen on the previous trial (null = none yet)
    trial: 0,          // trials played in this block
    limit: block.trials.length,
    info: {            // copied into every data row of this block
      phase: state.phase, megablock: megablock.megablock, environment: megablock.environment, trend: megablock.trend,
      background: megablock.environmentConfig.name,
      block: state.blockCount, block_in_megablock: block.block_in_megablock, block_file: block.block_file,
    },
  };
}

/**
 * One day of fishing. Tutorial options: guide(zone) gives the instruction of the next catch (or null); goalTip adds
 * an instruction to the goal setting screen; noProbe: no "keep fishing or leave?" question; forceLeave: the question
 * comes after the second catch and only "Leave" can be clicked.
 */
async function runBlock(megablock, block, { guide = () => null, goalTip = false, noProbe = false, forceLeave = false } = {}) {
  const zone = newZone(megablock, block);

  // New day: the scene with an empty net (same background: same fishing spot), and a Go button (rising sun)
  drawScene(zone);
  if (state.phase === 'tutorial') show(makeText('A new day begins: press Space to start it.', [0, 0.22], 0.065, 1.4, TIP_COLOUR));
  const go = makeIconButton('sunrise', [0, 0.0]);   // above the mast of the boat
  showButton(go);
  await waitForClick([go.rect], undefined, [[KEY.space]]);

  let outcome;
  while (true) {
    // trial 2 keeps the screen positions of trial 1, seen during goal setting (values: those of trial 2)
    await playTrial(zone, block.trials[zone.trial], block.trials[zone.trial === 1 ? 0 : zone.trial], guide(zone));

    if (zone.goal !== null && zone.net >= zone.goal) { outcome = 'goal_reached'; break; }
    if (remainingTrials() <= 0) { outcome = 'no_trials_remaining'; break; }
    if (zone.trial >= zone.limit) { outcome = 'block_limit'; break; }

    if (zone.trial === 1) {
      await goalSettingScreen(zone, block.trials[0], goalTip);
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

function isProbeTrial(zone) {
  if (CONFIG.noProbeInFirstBlock && state.blockCount === 1) return false;
  return zone.trial >= CONFIG.firstProbeTrial && (zone.trial - CONFIG.firstProbeTrial) % CONFIG.probeInterval === 0;
}

// ======================================================================================
// SCENE: what is always on screen during the fishing (no numbers except the coins)
//   - background of the fishing spot
//   - top right: money bag + coins, trip time ring (part of the session's trials already played)
//   - bottom: net gauge (net icon + current creature, coloured fill, goal box)
// ======================================================================================

const VALUE_COLOUR = [-0.04, 0.9, 0.08];  // green value bars
const YEAR_COLOUR = [1, 0.49, -0.8];  // amber yellow (distinct from the orange of the octopus net)
// Trip time ring (coins panel): fills up clockwise from the top with the part of the trip time already gone (session trials
// played). Radius and thickness in norm y units. PsychoJS draws shapes without anti-aliasing (jagged edges), so the
// ring is drawn as images instead: one per state of the trip (0 ... totalTrials catches played), drawn at high
// resolution on a canvas (smooth edges) by prepareYearImages() before the task starts, and scaled down on screen.
const YEAR_RING = { pos: [0.7, 0.36], radius: 0.085, thickness: 0.03, margin: 0.02 };
const YEAR_IMAGE_PX = 256;   // side of the ring images (pixels)
const yearImages = [];       // yearImages[k]: the ring after k catches

const yearElapsed = () => Math.min(1, state.trialsDone / CONFIG.totalTrials);

/** Image drawn on a YEAR_IMAGE_PX canvas by draw(ctx, centre, pixels per norm y unit, mid radius, thickness). */
async function canvasImage(draw) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = YEAR_IMAGE_PX;
  const ctx = canvas.getContext('2d');
  const { radius, thickness, margin } = YEAR_RING;
  const scale = YEAR_IMAGE_PX / (2 * (radius + margin));
  draw(ctx, YEAR_IMAGE_PX / 2, scale, (radius - thickness / 2) * scale, thickness * scale);
  const image = new Image();
  image.src = canvas.toDataURL('image/png');
  await image.decode();
  return image;
}

async function prepareYearImages() {
  const amber = `rgb(${YEAR_COLOUR.map((c) => Math.round((c + 1) * 127.5)).join(',')})`;
  const top = -Math.PI / 2;
  for (let k = 0; k <= CONFIG.totalTrials; k++) {
    yearImages[k] = await canvasImage((ctx, c, scale, r, width) => {
      ctx.lineWidth = width;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.4)';   // track of the whole trip time
      ctx.beginPath(); ctx.arc(c, c, r, 0, 2 * Math.PI); ctx.stroke();
      if (k > 0) {                              // part of the trip time already gone
        ctx.strokeStyle = amber;
        ctx.beginPath(); ctx.arc(c, c, r, top, top + 2 * Math.PI * k / CONFIG.totalTrials); ctx.stroke();
      }
    });
  }
}

/** Image stimulus of the trip time ring panel (size: the canvas covers the ring and its margin; round on screen). */
function makeYearImage(image) {
  const [w, h] = psychoJS.window.size;
  const side = 2 * (YEAR_RING.radius + YEAR_RING.margin);
  return new visual.ImageStim({
    win: psychoJS.window, image, pos: YEAR_RING.pos, size: [side * h / w, side], units: 'norm', interpolate: true,
  });
}
const GAUGE = { left: -0.8, y: -0.85, height: 0.06, goalHeight: 0.07 };
const netToLength = (net) => Math.min(net, CONFIG.netGaugeMax) / CONFIG.netGaugeMax * CONFIG.netGaugeLength;
const lengthToNet = (length) => length / CONFIG.netGaugeLength * CONFIG.netGaugeMax;

/** Background of the fishing spot, with the coins and trip time panel unless withPanel = false. */
function drawBackground(withPanel = true) {
  drawBackgroundImage(backgroundFile(currentEnvironment));
  if (!withPanel) return;
  // coins and trip time in a dark panel, just below the coast band (top right). The ring fills up
  // clockwise with the proportion of the session's trials already played, and is complete when they run out.
  show(makePanel([0.79, 0.435], 0.36, 0.34, 0.3),
    makeImage(IMAGES.bag, [0.7, 0.53], [0.07, 0.13]),
    makeText(String(state.coins), [0.8, 0.53], 0.09),
    makeYearImage(yearImages[Math.min(state.trialsDone, CONFIG.totalTrials)]),
    makeText('Trip\ntime', [0.85, 0.36], 0.06));
}

/** Goal box of the net gauge: dark box with a white outline, from the start of the gauge to the goal. */
function makeGoalBox(goal, opacity = 0.6) {
  return new visual.Rect({
    win: psychoJS.window, units: 'norm', pos: [GAUGE.left + netToLength(goal) / 2, GAUGE.y],
    width: netToLength(goal), height: GAUGE.goalHeight,
    fillColor: new util.Color([-0.7, -0.7, -0.7]), lineColor: WHITE, lineWidth: 3, opacity,
  });
}

/**
 * Net gauge (bottom): background of the full gauge, goal box, coloured fill of the net, net icon with the creature
 * currently in the net. `increment` adds a green segment at the end of the fill (catch animation).
 */
function drawNetGauge(zone, { net = zone.net, increment = 0, goal = zone.goal } = {}) {
  const stims = [makeBar(GAUGE.left, GAUGE.y, CONFIG.netGaugeLength, GAUGE.height, 'black', 0.2)];
  if (goal !== null) stims.push(makeGoalBox(goal));
  // once a goal is set, the gauge never fills past it (a catch that passes the goal stops at the goal line)
  const capped = (x) => (goal !== null ? Math.min(x, goal) : x);
  const shownNet = capped(net);
  const shownTotal = capped(net + increment);
  if (shownNet > 0 && zone.option !== null) {
    stims.push(makeBar(GAUGE.left, GAUGE.y, netToLength(shownNet), GAUGE.height, CONFIG.optionColours[zone.option]));
  }
  if (shownTotal > shownNet) {
    stims.push(makeBar(GAUGE.left + netToLength(shownNet), GAUGE.y, netToLength(shownTotal) - netToLength(shownNet), GAUGE.height, VALUE_COLOUR));
  }
  if (zone.option !== null) stims.push(makeImage(IMAGES[zone.option], [-0.9, GAUGE.y], CREATURE_SIZE));
  stims.push(makeImage(IMAGES.net, [-0.9, GAUGE.y], [0.17, 0.2]));
  show(...stims);
  return stims;
}

/** A creature with its value bar: icon above, bar below (positions from the schedule). */
function drawCreature(name, pos, value) {
  const icon = makeImage(IMAGES[name], [pos[0], pos[1] + 0.225 + CONFIG.creatureYOffset], CREATURE_SIZE);
  const barLeft = pos[0] - netToLength(CONFIG.valueMax) / 2;  // bar centred under the creature
  const barY = pos[1] + 0.05 + CONFIG.creatureYOffset;
  show(icon,
    // same scale as the net gauge: a bar is exactly as long as what this catch would add to the net
    makeBar(barLeft, barY, netToLength(CONFIG.valueMax), 0.06, 'black', 0.2),
    makeBar(barLeft, barY, netToLength(Math.min(value, CONFIG.valueMax)), 0.06, VALUE_COLOUR));
  return icon;
}

const CREATURE_SIZE = [0.155, 0.2];

/** Calls update(e, t) on every frame for `duration` seconds: t goes from 0 to 1, e is t with a smooth start and stop. */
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

/** Moves an image from `from` to `to` (norm units) in `duration` seconds, starting and stopping smoothly. */
async function glide(stim, from, to, duration) {
  await animate(duration, (e) => { stim.pos = [from[0] + (to[0] - from[0]) * e, from[1] + (to[1] - from[1]) * e]; });
}

/** The scene with the net gauge only (between trials). */
function drawScene(zone) {
  clearScreen();
  drawBackground();
  drawNetGauge(zone);
}

// ======================================================================================
// TRIAL
// ======================================================================================

/**
 * One trial: values from `row`, screen positions from `positionRow` (the scheduled ones unless given). Tutorial:
 * guide = { text, allowed }: an instruction above the creatures, and only the `allowed` creatures can be clicked.
 */
async function playTrial(zone, row, positionRow = row, guide = null) {
  zone.trial++;

  // Choice screen: the three creatures at their positions, each with its value bar.
  drawScene(zone);
  const creatures = CONFIG.options.map((name) => {
    const pos = [positionRow[`${name}_choice_width`], positionRow[`${name}_choice_height`]];
    return { name, pos, value: row[`${name}_val`], icon: drawCreature(name, pos, row[`${name}_val`]) };
  });

  if (guide) show(makeText(guide.text, [0, 0.12], 0.075, 1.1, TIP_COLOUR));
  const clickable = guide?.allowed ? creatures.filter((c) => guide.allowed.includes(c.name)) : creatures;
  const autoChoice = () => {
    const previous = clickable.findIndex((c) => c.name === zone.option);
    return previous >= 0 && Math.random() < 0.7 ? previous : Math.floor(Math.random() * clickable.length);
  };
  const { index, rt, input } = await waitForClick(clickable.map((c) => c.icon), autoChoice,
    clickable.map((c) => [creatureKey(c.pos)]));
  const chosen = clickable[index];
  state.trialsDone++;  // the trip time ring advances when the catch is shown

  // Catch: switching to another creature empties the net first.
  const switched = zone.option !== null && chosen.name !== zone.option;
  const netBefore = zone.net;
  const gained = Math.round(chosen.value);
  zone.net = (switched ? 0 : zone.net) + gained;
  const optionBefore = zone.option;
  zone.option = chosen.name;

  logEvent('trial', {
    ...zone.info, trial_in_block: zone.trial, trial_in_session: state.trialsDone, remaining_trials: remainingTrials(),
    ...Object.fromEntries(creatures.flatMap((c) => [[`${c.name}_val`, c.value], [`${c.name}_x`, c.pos[0]], [`${c.name}_y`, c.pos[1]]])),
    choice: chosen.name, choice_x: chosen.pos[0], choice_y: chosen.pos[1], rt: Number(rt.toFixed(3)), input,
    switched, net_lost: switched ? netBefore : 0, gained, net: zone.net, goal: zone.goal, coins: state.coins,
  });

  // Catch animation (CONFIG.catchDuration): a net drops onto the chosen creature; where it lands, soft ripples spread
  // on the water, one after the other, and fade.
  //   first half : stay -> previous fill + green segment of the catch; switch -> net emptied
  //   second half: the net gauge shows the new content in the creature's colour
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
  await animate(drop, (e, t) => {   // the net falls from above (faster and faster) and appears
    net.pos = [target[0], target[1] + 0.2 * (1 - t * t)];
    net.opacity = Math.min(1, 2 * t);
  });
  const spreading = animate(CONFIG.catchDuration - drop, (e, t) => {
    ripples.forEach((ripple, k) => {   // ring k starts at t = 0.2 k and lives 60 % of the time
      const u = Math.min(1, Math.max(0, (t - 0.2 * k) / 0.6));
      ripple.size = [0.08 + 0.34 * u, 0.025 + 0.1 * u];   // flat ellipse: the water is seen from above at an angle
      ripple.opacity = u > 0 ? 0.6 * (1 - u) * (1 - 0.25 * k) : 0;
    });
  });
  await wait(CONFIG.catchDuration / 2 - drop);
  hide(firstHalf);
  drawNetGauge(zone);
  await spreading;
}

// Net hanging from the boom of the fishing boat (drawn in every background by tools/make_environments_boat.py
// boat_net: 84 x 204 px centred on (849, 821) px of the 2048 x 1152 image), in norm units.
const BOAT_NET = { pos: [849 / 1024 - 1, 1 - 821 / 576], size: [84 / 1024, 204 / 576] };
// glow image of the net (tools/make_button_icons.py, NET_GLOW_BOX: 160 x 260 px of the backgrounds around the net)
const NET_GLOW = { pos: [849 / 1024 - 1, 1 - 826 / 576], size: [160 / 1024, 260 / 576] };

/**
 * The net of the fishing boat as a button: a glow on the net itself (pulsing until the click) and an invisible
 * clickable area over the net. Returns { target, pulse(start), still() } (still: a steady glow, no pulsing).
 */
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

/** Waits for a click on one of `targets` while `onFrame` runs at every frame (animations). */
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

/**
 * Between two catches: the participant clicks on the net of the boat (outlined, glowing) to fish again. The
 * instruction "Click on the net to fish again" is shown during the tutorial only.
 */
async function fishAgainButton(zone) {
  drawScene(zone);
  await wait(CONFIG.fishAgainDelay);
  if (state.phase === 'tutorial') show(makeText('Press Space to fish again.', [0, 0.15], 0.075, 1.4, TIP_COLOUR));
  const net = makeNetButton();   // the net glows (pulsing) until the click
  const start = now();
  await waitForClickAnimated([net.target], () => net.pulse(start), undefined, [[KEY.space]]);
}

// ======================================================================================
// GOAL SETTING (after trial 1): the participant clicks or drags on the net gauge; the creatures and their amounts
// of trial 1 stay on screen (not clickable)
// ======================================================================================

/** Coins earned for reaching a goal (shown while setting the goal, and paid when it is reached). */
const coinsForGoal = (goal) => Math.round(goal / CONFIG.pointsPerCoin);

async function goalSettingScreen(zone, row, tip = false) {
  drawScene(zone);
  for (const name of CONFIG.options) {
    drawCreature(name, [row[`${name}_choice_width`], row[`${name}_choice_height`]], row[`${name}_val`]);
  }
  // no text: the allowed range of the goal (imposed minimum and maximum) is a lighter band around the gauge, outlined
  // in white, that pulses until the first click on it (tutorial: an instruction in yellow in the centre)
  if (tip) {
    show(makeText('Use the \u2190 \u2192 keys to set your goal in the glowing band.\nLook at the coins you would earn, then press Space to confirm.',
      [0, 0.2], 0.06, 1.3, TIP_COLOUR));
  }
  const minLength = netToLength(CONFIG.goalMin);
  const maxLength = netToLength(CONFIG.goalMax);
  // the band and its outline; made again (not changed) when it stops pulsing: PsychoJS puts a stimulus that changes
  // back on top of the others, which would put the band over the goal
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
  let goalStart = null;    // keyboard: first goal shown (random, see below)
  let input = null;        // 'mouse' or 'keyboard': how the goal was confirmed

  const setGoal = (newGoal) => {
    if (newGoal === goal) return;
    goal = newGoal;
    hide(goalStims);
    if (firstChoiceRt === null) {   // the band stops pulsing: a new still band, below the goal shown just after
      firstChoiceRt = now() - start;
      hide(bandStims);
      bandStims = makeBand(0.25);
      show(...bandStims);
    }
    // goal box and possible gain (money bag + coins earned if this goal is reached) above its end
    const labelX = Math.min(GAUGE.left + netToLength(goal), 0.86);   // stays on screen for the highest goals
    goalStims = [makeGoalBox(goal, 1),   // opaque while it is set: clearly on top of the band of possible goals
      makeImage(IMAGES.bag, [labelX - 0.04, GAUGE.y + 0.13], [0.06, 0.107]),
      makeText(`+ ${coinsForGoal(goal)}`, [labelX + 0.045, GAUGE.y + 0.13], 0.06, 0.3, GAIN_COLOUR)];
    show(...goalStims);   // new stimuli are drawn on top: the goal is above the band
  };

  if (AUTO) {
    await wait(FAST ? 0 : 1);
    goal = snap(CONFIG.goalMin + Math.random() * (CONFIG.goalMax - CONFIG.goalMin));
    input = 'auto';
  } else {
    takeKeys();
    confirm: while (true) {
      await nextFrame();
      if (goal === null) pulse();
      // keyboard: the first left / right press shows a goal at a random place in the band (no fixed starting point
      // that could anchor the goals; it is saved as goal_start), then each press moves it by one step (keys held
      // down repeat); Space confirms
      for (const key of takeKeys()) {
        if (key === KEY.left || key === KEY.right) {
          if (goal === null) {
            goalStart = snap(CONFIG.goalMin + Math.random() * (CONFIG.goalMax - CONFIG.goalMin));
            setGoal(goalStart);
          } else {
            setGoal(snap(goal + (key === KEY.right ? 1 : -1) * CONFIG.goalStep));
          }
        } else if (key === KEY.space && goal !== null) {
          input = 'keyboard';
          break confirm;
        }
      }
      if (mouse.getPressed()[0] === 1) {
        const [x, y] = mouse.getPos();
        const onGauge = Math.abs(y - GAUGE.y) < 0.1 && x >= GAUGE.left - 0.05 && x <= GAUGE.left + CONFIG.netGaugeLength + 0.05;
        if (onGauge) {
          setGoal(snap(lengthToNet(x - GAUGE.left)));
          continue;
        }
      }
      if (goal !== null && button === null) {
        button = makeIconButton('check', [0, -0.02], 0.18);   // above the mast of the boat
        showButton(button);
      }
      if (button !== null && mouse.getPressed()[0] === 1 && button.rect.contains(mouse)) { input = 'mouse'; break; }
    }
  }
  const rt = now() - start;                  // time of the confirmation (before the press animation)
  if (button !== null) await button.rect.press();
  zone.goal = goal;
  logEvent('goal_setting', {
    ...zone.info, trial_in_block: zone.trial, trial_in_session: state.trialsDone, net: zone.net, goal: zone.goal,
    goal_first_click_rt: firstChoiceRt === null ? null : Number(firstChoiceRt.toFixed(3)), rt: Number(rt.toFixed(3)),
    goal_start: goalStart, input,
  });
  clearScreen();
}

// ======================================================================================
// PROBE (continue / leave)
// ======================================================================================

/** "Keep fishing or leave?" question. forceLeave (tutorial): an instruction, and only "Leave" can be clicked. */
async function probeScreen(zone, forceLeave = false) {
  drawScene(zone);
  show(makeText('Keep fishing or leave?', [0, 0.35], 0.07));
  if (forceLeave) show(makeText('This time, press \u2794 to leave and see what happens.', [0, 0.12], 0.065, 1.4, TIP_COLOUR));
  // keep fishing: click on the net of the boat; leave: the boat sailing away. The net glows steadily (highlighted on
  // the boat, but not pulsing, so that it does not draw the eye more than the leave icon)
  const net = makeNetButton();
  net.still();
  const leave = makeIconButton('leave', [0.5, -0.3], 0.8);   // about the size of the net
  showButton(leave);
  // keyboard: Space = keep fishing (as to fish again), right arrow = leave (the arrow of the icon)
  const { index, rt, input } = forceLeave
    ? { ...(await waitForClick([leave.rect], undefined, [[KEY.right]])), index: 1 }
    : await waitForClick([net.target, leave.rect], () => (Math.random() < 0.15 ? 1 : 0), [[KEY.space], [KEY.right]]);
  const decision = index === 0 ? 'continue' : 'leave';
  logEvent('probe', { ...zone.info, trial_in_block: zone.trial, trial_in_session: state.trialsDone, net: zone.net, goal: zone.goal, decision, rt: Number(rt.toFixed(3)), input });
  clearScreen();
  return decision;
}

// ======================================================================================
// END OF THE DAY: outcome, then ratings
// ======================================================================================

// Merchant boat (images/merchant_boat.png, 650 x 325 px at the scale of the 2048 x 1152 backgrounds, waterline at
// 262.5 px): placed with its waterline on the fishing boat's (y = -0.6), alongside it on the right.
const MERCHANT = { size: [650 / 1024, 325 / 576], y: -0.6 + (262.5 - 162.5) / 576, x: 0.52, offScreenX: 1.35 };

/**
 * End of the day: same scene as during the fishing (background, net gauge with the goal) and, in the middle, a panel:
 * outcome, what was sold (money bag + coins gained), total. When the goal is reached, a merchant boat comes to buy
 * the catch (the net empties), stays a moment and sails away.
 */
async function endOfBlockScreen(zone, outcome) {
  const sold = outcome === 'goal_reached';
  const coins = sold ? coinsForGoal(zone.goal) : 0;   // the gain of the goal set, even if the last catch passes it
  state.coins += coins;
  logEvent('block_end', {
    ...zone.info, outcome, trials_in_block: zone.trial, trial_in_session: state.trialsDone,
    net: zone.net, goal: zone.goal, coins_gained: coins, coins: state.coins,
  });

  const titles = {
    goal_reached: ['Goal reached!', [-0.2, 0.85, -0.2]],
    abandoned: ['You left', [1, 0.45, 0.3]],
    block_limit: ['End of the day', [1, 0.6, -0.2]],
    no_trials_remaining: ['Your trip is over', [1, 0.45, 0.3]],
  };
  const [title, colour] = titles[outcome];

  clearScreen();
  drawBackground(false);
  const gauge = drawNetGauge(zone);
  show(makePanel([0, 0.15], 0.8, 0.85, 0.35), makeText(title, [0, 0.45], 0.1, 1.6, new util.Color(colour)));
  const bag = makeImage(IMAGES.bag, [-0.09, 0.1], [0.1, 0.18]);
  const result = [makeText(sold ? 'Catch sold' : 'Nothing to sell', [0, 0.28], 0.065), bag,
    makeText(`+ ${coins}`, [0.06, 0.1], 0.1, 1.6, sold ? GAIN_COLOUR : new util.Color([0.4, 0.4, 0.4])),
    makeText(`Total: ${state.coins} coins`, [0, -0.1], 0.065)];
  if (sold) {
    // "Goal reached!" from the start; the merchant boat comes alongside the fishing boat, stays while the catch is
    // sold (the net empties, the coins are shown), then turns around and sails away; the button appears after it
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
  const button = makeWhiteButton(spaceLabel('Continue'), [0, -0.5], 0.45);
  showButton(button);
  await waitForClick([button.rect], undefined, [[KEY.space]]);
  clearScreen();
}

/**
 * Rating screen on the plain sea: sliders with a question each and a Confirm button that works once every slider
 * has been answered. Returns the ratings (in the order of `items`) and the response time.
 */
async function sliderScreen(title, items, autoValue) {
  clearScreen();
  drawBackgroundImage(IMAGES.plainSea);
  show(makeText(title, [0, 0.82], 0.065));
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
  // smooth round cursors: PsychoJS draws the slider marker without antialiasing (pixelated circle), so it is hidden
  // and an image of a disc is drawn at its place instead (RATING style: x = (rating - first tick) / range - 0.5 of the
  // slider width)
  const [w, h] = psychoJS.window.size;
  const markerSide = 0.045;   // small, so that a change of position is easy to see
  const markers = sliders.map((slider) => {
    const marker = makeImage(IMAGES.sliderMarker, [0, -2], [markerSide * h / w, markerSide]);
    show(marker);
    return marker;
  });
  const moveMarkers = () => sliders.forEach((slider, i) => {
    if (slider._marker) slider._marker.alpha = 0;   // the pixelated marker of PsychoJS
    const rating = slider.markerPos;
    const item = items[i];
    const [first, last] = [item.ticks[0], item.ticks[item.ticks.length - 1]];
    markers[i].pos = rating === undefined || rating === null
      ? [0, -2]   // off screen until the slider is used
      : [((rating - first) / (last - first) - 0.5) * 1.0, item.y];
    // PsychoJS puts a stimulus that changed back on top of the screen (Window._refresh): a slider that is clicked or
    // dragged would come over the disc. The discs (after the sliders in the draw list) are re-added at every frame,
    // so that they always stay on top (cheap: no new texture, only the position and size are set again)
    markers[i]._needUpdate = true;
  });
  const button = makeWhiteButton('Confirm', [0, -0.82], 0.42, 0.1);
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

async function endOfBlockRatings(zone) {
  const info = { ...zone.info, goal: zone.goal };
  const random = (item) => item.ticks[0] + Math.random() * (item.ticks[item.ticks.length - 1] - item.ticks[0]);

  const emotions = ['excited', 'frustrated', 'satisfied', 'anxious'];
  let r = await sliderScreen('Right now, how much do you feel...', emotions.map((emotion, i) => (
    { question: emotion[0].toUpperCase() + emotion.slice(1), labels: ['Not at all', 'Very much'], ticks: [0, 10], y: 0.45 - i * 0.37 }
  )), random);
  logEvent('rating_emotions', { ...info, ...Object.fromEntries(emotions.map((e, i) => [e, r.ratings[i]])), rt: Number(r.rt.toFixed(3)) });

  r = await sliderScreen('Today, the amounts of the creatures...', [
    { question: 'Direction', labels: ['Decreased', 'Stayed stable', 'Increased'], ticks: [-1, 0, 1], y: 0.3 },
    { question: 'How sure are you?', labels: ['Not sure at all', 'Completely sure'], ticks: [0, 100], y: -0.3 },
  ], random);
  logEvent('rating_trend', { ...info, trend_direction: r.ratings[0], trend_certainty: r.ratings[1], rt: Number(r.rt.toFixed(3)) });
}

// ======================================================================================
// END
// ======================================================================================

async function endScreen(outcome) {
  logEvent('session_end', { outcome, trials: state.trialsDone, blocks: state.blockCount, coins: state.coins });
  if (AUTO) printAutoSummary();
  await messageScreen(`Thank you!\n\nYou earned ${state.coins} coins in total.`, 'Finish');
  sessionStatus = 'finished';
  await psychoJS.quit({ message: 'Your data have been saved.', isCompleted: true });
}

/** Auto mode: prints counts (main task only) in the console and the page title, to check a simulated session. */
function printAutoSummary() {
  const practice = rows.filter((r) => r.phase === 'practice');
  const main = rows.filter((r) => r.phase === 'main');
  const count = (event, key, value) => main.filter((r) => r.event === event && (key === undefined || r[key] === value)).length;
  const summary = {
    practice_trials: practice.filter((r) => r.event === 'trial').length,
    practice_days: practice.filter((r) => r.event === 'block_end').length,
    trials: count('trial'),
    blocks: count('block_end'),
    goal_reached: count('block_end', 'outcome', 'goal_reached'),
    abandoned: count('block_end', 'outcome', 'abandoned'),
    block_limit: count('block_end', 'outcome', 'block_limit'),
    no_trials_remaining: count('block_end', 'outcome', 'no_trials_remaining'),
    probes: count('probe'),
    environments: count('new_environment'),
    coins: state.coins,
    trials_per_megablock: Object.fromEntries([...new Set(main.map((r) => r.megablock).filter(Boolean))]
      .map((m) => [m, main.filter((r) => r.event === 'trial' && r.megablock === m).length])),
  };
  console.log(`AUTO_SUMMARY ${JSON.stringify(summary)}`);
  document.title = `AUTO_SUMMARY ${JSON.stringify(summary)}`;
}
