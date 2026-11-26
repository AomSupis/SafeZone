// Scripted demo scenarios. A scenario plans one outing, then plays a list of timed actions.
// Times are minutes of demo time since the scenario started. Pure data, no imports.

export type CompanionAction = 'depart' | 'arrived' | 'ok' | 'need_help' | 'cannot_see' | 'home';

export type Step =
  | { atMin: number; do: 'move' | 'stop' | 'wander' | 'resume' | 'signal-off' | 'signal-on' }
  | { atMin: number; do: 'tap'; action: CompanionAction };

export type Scenario = {
  id: string;
  title: string;
  blurb: string;
  /** Minutes after the scenario starts that the outing begins, and how long it lasts. */
  startsInMin: number;
  lastsMin: number;
  speed: number;
  steps: Step[];
};

export const SCENARIOS: Scenario[] = [
  {
    id: 'on-time', title: 'Arrives on time', speed: 20, startsInMin: 10, lastsMin: 90,
    blurb: 'Priya taps Leaving, the exit alert pauses, Mum arrives on her own and is checked on twice.',
    steps: [
      { atMin: 5, do: 'tap', action: 'depart' }, { atMin: 5, do: 'move' },
      { atMin: 42, do: 'tap', action: 'ok' }, { atMin: 72, do: 'tap', action: 'ok' },
    ],
  },
  {
    id: 'no-tap', title: 'Leaves without telling anyone', speed: 20, startsInMin: 10, lastsMin: 90,
    blurb: 'No one taps Leaving, so the normal "left the safe zone" alert fires as she walks out.',
    steps: [{ atMin: 5, do: 'move' }],
  },
  {
    id: 'stops', title: 'Stops on the way', speed: 20, startsInMin: 10, lastsMin: 90,
    blurb: 'Travel pause starts, then she stops part way. Travel time runs out and "not arrived" alerts.',
    steps: [{ atMin: 5, do: 'tap', action: 'depart' }, { atMin: 5, do: 'move' }, { atMin: 12, do: 'stop' }],
  },
  {
    id: 'wanders', title: 'Wanders off course', speed: 20, startsInMin: 10, lastsMin: 90,
    blurb: 'She sets off properly, then turns away from the destination. When travel time ends she is outside every zone.',
    steps: [{ atMin: 5, do: 'tap', action: 'depart' }, { atMin: 5, do: 'move' }, { atMin: 10, do: 'wander' }],
  },
  {
    id: 'silence', title: 'Arrives, then nobody checks in', speed: 60, startsInMin: 10, lastsMin: 60,
    blurb: 'She arrives safely. The check-in is missed, then the outing runs over its end time.',
    steps: [{ atMin: 5, do: 'tap', action: 'depart' }, { atMin: 5, do: 'move' }],
  },
  {
    id: 'help', title: 'Companion asks for help', speed: 20, startsInMin: 10, lastsMin: 90,
    blurb: 'She arrives, then Priya says she needs help. The caregiver app shows a help alert.',
    steps: [{ atMin: 5, do: 'tap', action: 'depart' }, { atMin: 5, do: 'move' }, { atMin: 32, do: 'tap', action: 'need_help' }],
  },
  {
    id: 'signal', title: 'Phone loses signal on the way', speed: 20, startsInMin: 10, lastsMin: 90,
    blurb: 'Readings stop while she is travelling. The app shows signal lost after about 8 seconds, then picks up again.',
    steps: [
      { atMin: 5, do: 'tap', action: 'depart' }, { atMin: 5, do: 'move' },
      { atMin: 9, do: 'signal-off' }, { atMin: 14, do: 'signal-on' },
    ],
  },
];

/** Steps whose time has come, in order, given how many have already run. */
export function dueSteps(scenario: Scenario, elapsedMin: number, done: number): Step[] {
  const ordered = [...scenario.steps].sort((a, b) => a.atMin - b.atMin);
  const out: Step[] = [];
  for (let i = done; i < ordered.length && ordered[i].atMin <= elapsedMin; i++) out.push(ordered[i]);
  return out;
}
