// Scripted demo scenarios for Nok's story. A scenario plans one outing (or none), then plays timed actions.
// Times are minutes of demo time since the scenario started. Pure data, no runtime imports.
import type { Mode } from './engine';

export type CompanionAction = 'depart' | 'arrived' | 'ok' | 'need_help' | 'cannot_see' | 'home';
export type PersonKey = 'nok' | 'nam' | 'friend' | 'nurse' | 'grandkids';

export type Step =
  | { atMin: number; do: 'move' | 'stop' | 'wander' | 'resume' | 'signal-off' | 'signal-on' | 'leave' | 'fall' }
  | { atMin: number; do: 'tap'; action: CompanionAction };

export type Scenario = {
  id: string;
  title: string;
  /** What this shows, in one or two sentences. */
  blurb: string;
  /** Where she is heading (a place id from lib/caregiver/patient.ts) and how she gets there. */
  placeId: string;
  mode: Mode;
  /** Who is on the outing, or null when nobody planned one. */
  companion: PersonKey | null;
  outingTitle: string;
  startsInMin: number;
  lastsMin: number;
  travelMin?: number;
  speed: number;
  steps: Step[];
};

const set = (atMin: number): Step[] => [{ atMin, do: 'tap', action: 'depart' }, { atMin, do: 'move' }];
const checkins = (...at: number[]): Step[] => at.map((atMin): Step => ({ atMin, do: 'tap', action: 'ok' }));

export const SCENARIOS: Scenario[] = [
  {
    id: 'temple', title: 'Saturday merit-making with Nam', placeId: 'temple', mode: 'walk', companion: 'nam', outingTitle: 'Saturday merit-making',
    startsInMin: 10, lastsMin: 120, speed: 20,
    blurb: 'The weekly temple trip. Nam taps Leaving, the exit alert pauses, Mum arrives at the temple and Nam checks in.',
    steps: [...set(5), ...checkins(42, 72, 102)],
  },
  {
    id: 'friend', title: "Walks to Yai Boon's house", placeId: 'friend', mode: 'walk', companion: 'friend', outingTitle: 'Visit Yai Boon',
    startsInMin: 10, lastsMin: 120, speed: 20,
    blurb: "A 15 minute walk to her friend. Yai Boon is on LINE only. Nam starts the travel pause in the app, and Yai Boon confirms she is there.",
    steps: [{ atMin: 5, do: 'leave' }, { atMin: 5, do: 'move' }, ...checkins(42, 72, 102)],
  },
  {
    id: 'hospital', title: 'Hospital appointment Nok booked', placeId: 'hospital', mode: 'car', companion: 'nam', outingTitle: 'Doctor appointment',
    startsInMin: 20, lastsMin: 150, speed: 20,
    blurb: 'Nok planned the appointment from Bangkok. Nam drives Mum to Phahol Hospital and checks in during the visit.',
    steps: [...set(10), ...checkins(52, 82, 112)],
  },
  {
    id: 'nok-out', title: 'Nok takes Mum to the market', placeId: 'market', mode: 'walk', companion: 'nok', outingTitle: 'Market with Nok',
    startsInMin: 10, lastsMin: 90, speed: 20,
    blurb: 'Nok is visiting and plans an outing for herself, so Nam gets a quiet morning. Nok is the companion and taps from LINE.',
    steps: [...set(5), ...checkins(42, 72)],
  },
  {
    id: 'slips-out', title: 'Slips out while Nam is busy', placeId: 'friend', mode: 'walk', companion: null, outingTitle: '',
    startsInMin: 0, lastsMin: 0, speed: 20,
    blurb: 'No outing is planned and no one taps Leaving. She walks out of the home zone and the app raises a left-safe-zone alert.',
    steps: [{ atMin: 3, do: 'move' }],
  },
  {
    id: 'wrong-turn', title: 'Wrong turn on the way to the temple', placeId: 'temple', mode: 'walk', companion: 'nam', outingTitle: 'Saturday merit-making',
    startsInMin: 10, lastsMin: 120, speed: 20,
    blurb: 'She sets off properly, then turns away from the temple. When the travel pause ends she is outside every zone.',
    steps: [...set(5), { atMin: 10, do: 'wander' }],
  },
  {
    id: 'signal', title: 'Phone loses signal on the way', placeId: 'temple', mode: 'walk', companion: 'nam', outingTitle: 'Saturday merit-making',
    startsInMin: 10, lastsMin: 120, speed: 20,
    blurb: 'Readings stop while she is travelling. The app shows signal lost after about 8 seconds, then picks up again.',
    steps: [...set(5), { atMin: 9, do: 'signal-off' }, { atMin: 14, do: 'signal-on' }],
  },
  {
    id: 'help', title: 'Yai Boon says Mum is confused', placeId: 'friend', mode: 'walk', companion: 'friend', outingTitle: 'Visit Yai Boon',
    startsInMin: 10, lastsMin: 120, speed: 20,
    blurb: 'She arrives at her friend’s house, then Yai Boon taps Need help. The caregiver app shows a help alert with a call button.',
    steps: [{ atMin: 5, do: 'leave' }, { atMin: 5, do: 'move' }, { atMin: 32, do: 'tap', action: 'need_help' }],
  },
  {
    id: 'fall', title: 'A fall on the way to the temple', placeId: 'temple', mode: 'walk', companion: 'nam', outingTitle: 'Saturday merit-making',
    startsInMin: 10, lastsMin: 120, speed: 20,
    blurb: 'Halfway there she stops and her tracker reports a fall (simulated: a possible tracker capability, not confirmed). The caregiver app raises an act-now alert, the care circle gets a LINE alert, then the call.',
    steps: [...set(5), { atMin: 14, do: 'stop' }, { atMin: 14, do: 'fall' }],
  },
];

/** Steps whose time has come, in order, given how many have already run. */
export function dueSteps(scenario: Scenario, elapsedMin: number, done: number): Step[] {
  const ordered = [...scenario.steps].sort((a, b) => a.atMin - b.atMin);
  const out: Step[] = [];
  for (let i = done; i < ordered.length && ordered[i].atMin <= elapsedMin; i++) out.push(ordered[i]);
  return out;
}
