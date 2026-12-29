import type { GoalMatchEvent, MatchState } from "../types/match.types.js";
import { PITCH_DIMENSIONS } from "../constants/pitch.constants.js";

export interface ReplayFrame {
  minute: number;
  second: number;
  ball: { x: number; y: number; vx: number; vy: number };
  players: { id: string; home: boolean; x: number; y: number }[];
}

export interface GoalReplay {
  goal: GoalMatchEvent;
  scorer: string;
  frames: ReplayFrame[];
}

const BUFFER_FRAMES = 200; // 10 s at 20 ticks per second

export class GoalReplayService {
  private buffer: ReplayFrame[] = [];
  private seenEvents = 0;
  private half = 1;
  readonly replays: GoalReplay[] = [];

  // Call once after every tick.
  capture(match: MatchState): void {
    if (match.clock.half !== this.half) {
      this.half = match.clock.half;
      this.buffer = [];
    }

    const goal = match.events
      .slice(this.seenEvents)
      .find((e): e is GoalMatchEvent => e.type === "GOAL");
    this.seenEvents = match.events.length;

    if (goal) {
      this.save(match, goal);
      return; // the ball is already back on the centre spot
    }

    // Skip the walking around before set pieces.
    if (match.restart) return;

    this.buffer.push(this.frame(match));
    if (this.buffer.length > BUFFER_FRAMES) this.buffer.shift();
  }

  clear(): void {
    this.buffer = [];
    this.replays.length = 0;
    this.seenEvents = 0;
    this.half = 1;
  }

  private save(match: MatchState, goal: GoalMatchEvent): void {
    const frames = [...this.buffer];
    const last = frames[frames.length - 1];
    if (last) {
      // One extra step so the replay shows the ball crossing the line.
      const { x, y, vx, vy } = last.ball;
      frames.push({
        ...last,
        ball: { x: x + vx * 0.05, y: y + vy * 0.05, vx, vy },
      });
    }

    const scorer = [...match.homeTeam.players, ...match.awayTeam.players].find(
      (p) => p.id === goal.scorerId,
    );
    this.replays.push({ goal, scorer: scorer?.name ?? "Unknown", frames });
    this.buffer = [];
  }

  private frame(match: MatchState): ReplayFrame {
    const side = (home: boolean) => {
      const team = home ? match.homeTeam : match.awayTeam;
      const state = home ? match.homeTeamState : match.awayTeamState;
      return team.players.flatMap((p) => {
        const s = state.playerStates[p.id];
        return s && !s.sentOff
          ? [{ id: p.id, home, x: s.position.x, y: s.position.y }]
          : [];
      });
    };

    return {
      minute: match.clock.minute,
      second: match.clock.second,
      ball: {
        x: match.ball.position.x,
        y: match.ball.position.y,
        vx: match.ball.velocity.x,
        vy: match.ball.velocity.y,
      },
      players: [...side(true), ...side(false)],
    };
  }
}

// Text pitch: H = home, A = away, o = ball.
export function renderFrame(frame: ReplayFrame, columns = 90, rows = 26): string {
  const grid = Array.from({ length: rows }, () => Array<string>(columns).fill("."));
  const put = (x: number, y: number, mark: string) => {
    const column = Math.round((x / PITCH_DIMENSIONS.length) * (columns - 1));
    const row = Math.round((y / PITCH_DIMENSIONS.width) * (rows - 1));
    const line = grid[Math.max(0, Math.min(rows - 1, row))]!;
    line[Math.max(0, Math.min(columns - 1, column))] = mark;
  };

  for (const p of frame.players) put(p.x, p.y, p.home ? "H" : "A");
  put(frame.ball.x, frame.ball.y, "o");

  const clock = `${frame.minute}:${String(frame.second).padStart(2, "0")}`;
  return [clock, ...grid.map((line) => line.join(""))].join("\n");
}

export async function playReplay(
  replay: GoalReplay,
  draw: (screen: string) => void,
  speed = 1, // 0.5 = slow motion
): Promise<void> {
  for (const frame of replay.frames) {
    draw(renderFrame(frame));
    await new Promise((resolve) => setTimeout(resolve, 50 / speed));
  }
}