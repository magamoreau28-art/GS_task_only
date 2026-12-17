/* Parameters of the goal-setting fishing task (online pilot and fMRI versions). */

export const CONFIG = {
  // Schedule exported by Simulation/schedule.py: the same for every participant (only the backgrounds change).
  // schedule_CURRENT: the schedule in use (version decisions_v3, online since 2026-12-16; formerly
  // schedules_fmri_p20_seed311_decisions): seed 311 with more moments where switching or leaving is worth it (days 2-8
  // of each spot redrawn with the same rules: drops of the creature in the net, switch and collapse days;
  // tools/add_designed_events.py, list in its designed_events.csv).
  // schedules_fmri_p20_seed311: jumps on 20 % of trials, 45-78 points (Simulation/make_schedule_candidates.py).
  // Previous schedule (jumps 15 %, 20-39 points): 'schedules_fmri' (kept unchanged; put it back here to use it).
  scheduleDir: 'schedule_CURRENT',

  // Online data saving: URL of the Google Apps Script web app (tools/save_to_drive.gs), which saves each data file in a
  // Google Drive folder. At the end (or when the task is stopped), the data file is sent there; it is downloaded
  // on the participant's computer only if it could not be sent. '' = download only.
  dataUploadUrl: 'https://script.google.com/macros/s/AKfycbwrTTp8Ld0NEct50JARKQ-07-BYoGK3Bh1HFpedm3Ly5-D6P0wKgz8Le_QIhxudmG2KZQ/exec',

  // Session
  totalTrials: 400,          // expedition time: the game stops after this number of trials, even mid-day

  // Tutorial: slides (tools/slides/make_instruction_pptx.py) and guided screens at the open sea, with fixed amounts
  // (tutorialValues, changing by up to tutorialWiggle) at fixed positions ([x, y] as in the schedule files).
  tutorialEnvironment: { name: 'Tutorial spot', background: 'open_sea.png' },
  tutorialValues: { octopus: 120, fish: 195, stingray: 85 },
  tutorialWiggle: 8,
  tutorialPositions: { octopus: [-0.7, -0.2], fish: [0, 0.45], stingray: [0.7, -0.2] },
  // Practice and main task: the creatures keep the same places during a day, so the changes of their amounts are easy
  // to follow; at each new day they get new places, drawn at random among these slots (left, top, right) and never
  // the same arrangement as the day before. The positions of the schedule files are not used.
  creatureSlots: [[-0.7, -0.2], [0, 0.45], [0.7, -0.2]],
  // Practice: one day at each spot (amounts increasing, decreasing, stable); coins and expedition time not counted.
  // practiceSpots: names of CONFIG.environments.
  practiceDays: ['practice/practice_day1.csv', 'practice/practice_day2.csv', 'practice/practice_day3.csv'],
  practiceSpots: ['Countryside', 'Fishing port', 'Cliffs'],

  // Quiz after the practice: restarts if an answer is wrong (at most quizMaxAttempts, then the task goes on).
  // Illustrations: tools/slides/make_instruction_pptx.py --quiz. correct: index of the right answer (0 = A).
  quizMaxAttempts: 3,
  quiz: [
    {
      id: 'switch', image: 'images/quiz/quiz_1.jpg',
      question: 'Your net contains octopus.\nWhat happens if you now catch a fish?',
      answers: ['The fish is added to the octopus already in my net.',
        'My net is emptied first, then only the fish is in my net.',
        "Nothing happens, I can't catch a fish on this day."],
      correct: 1,
    },
    {
      id: 'leave', image: 'images/quiz/quiz_2.jpg',
      question: 'What happens if you choose to leave?',
      answers: ['I sell what is in my net, even if my goal is not reached.',
        'I keep my net and I can set a new goal.',
        'My net is lost, I give up my goal, and a new day begins.'],
      correct: 2,
    },
    {
      id: 'spots', image: 'images/quiz/quiz_3.jpg',
      question: 'You will fish at several fishing spots.\nWhich statement is true?',
      answers: ['Each spot has its own trend, common to the three creatures, and it can differ from one spot to another.',
        'All spots are the same, the amounts of creatures change in the same way everywhere.',
        'The amounts of creatures never change during a day.'],
      correct: 0,
    },
  ],

  // Goal (in net points; the gauge spans goalMin..goalMax, same scale in every block)
  goalMin: 500,
  goalMax: 2000,
  goalStep: 50,

  // Probe (continue / abandon): after trial firstProbeTrial of a block, then every probeInterval trials
  firstProbeTrial: 3,
  probeInterval: 2,
  noProbeInFirstBlock: false, // true = the very first block of the session cannot be abandoned (no probe in it)

  // Coins earned when the goal is reached: goal / pointsPerCoin, rounded (a catch past the goal adds nothing)
  pointsPerCoin: 50,         // = goalStep: each goal step is worth exactly 1 coin, so two different goals never pay the same

  // Durations (seconds)
  newEnvironmentDuration: 3,
  catchDuration: 2,
  fishAgainDelay: 0.5,       // before the boat's net can be used to fish again
  outcomeMinDuration: 1.5,   // end of a day without a sale, before the button
  // goal reached: the merchant boat arrives, stays, then leaves
  merchantDuration: 1,
  merchantStay: 1,

  // Option names as in the schedule files (columns <name>_val, <name>_choice_width, <name>_choice_height)
  options: ['octopus', 'fish', 'stingray'],
  optionImages: { octopus: 'images/octopus.png', fish: 'images/fish.png', stingray: 'images/stingray.png' },
  // colour of the net gauge when it holds this creature (same colours as the previous task)
  optionColours: { fish: [0.26, 0.07, 0.76], stingray: [-0.74, 0.23, 0.73], octopus: [0.96, 0.2, -0.37] },

  // Display scale (norm units, width 2 = full screen). Value bars and net gauge share one scale.
  valueMax: 300,             // highest possible value: full length of a value bar
  netGaugeMax: 2000,         // value of a full net gauge (= goalMax)
  netGaugeLength: 1.82,      // from x = -0.85 to 0.97

  // Creatures are drawn lower than the schedule positions, below the horizon of the backgrounds.
  creatureYOffset: -0.175,

  // Background order: random, seeded by the participant id (false = the order below), so that a background is not
  // tied to a trend; oneOfEachGroupPerRun: each run shows one background of each group.
  randomEnvironmentOrder: true,
  oneOfEachGroupPerRun: true,

  // Backgrounds (tools/make_environments_boat.py).
  environmentFolder: 'images/environments_boat',
  environments: [
    { name: 'Tropical island', group: 'green', background: 'tropical.png' },
    { name: 'City', group: 'built', background: 'new_york.png' },
    { name: 'Ice', group: 'cold', background: 'ice.png' },
    { name: 'Cliffs', group: 'cold', background: 'cliffs.png' },
    { name: 'Countryside', group: 'green', background: 'countryside.png' },
    { name: 'Fishing port', group: 'built', background: 'port.png' },
    { name: 'Beach resort', group: 'built', background: 'resort.png' },
    { name: 'Jungle', group: 'green', background: 'jungle.png' },
    { name: 'Fjord', group: 'cold', background: 'fjord.png' },
  ],
};
