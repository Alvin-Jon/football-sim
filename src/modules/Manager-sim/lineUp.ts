import type { PlayerPosition } from "../football-simulation/types/player.types.js";

/** Positions a player can cover, beyond his natural and secondary ones. */
const RELATED: Record<PlayerPosition, PlayerPosition[]> = {
  GK: [],
  CB: ["LB", "RB", "DM"],
  LB: ["RB", "LAM"],
  RB: ["LB", "RAM"],
  DM: ["CM", "CB"],
  CM: ["DM", "AM"],
  AM: ["CM", "LAM", "RAM"],
  LAM: ["LW", "RAM", "AM"],
  RAM: ["RW", "LAM", "AM"],
  LW: ["LAM", "RW", "ST"],
  RW: ["RAM", "LW", "ST"],
  ST: ["AM", "LW", "RW"],
};

/** Rating points lost outside the natural position, or null if he can't play there. */
export function positionPenalty(
  natural: PlayerPosition,
  secondary: PlayerPosition[],
  slot: PlayerPosition,
): number | null {
  if (slot === natural) return 0;
  if ((slot === "GK") !== (natural === "GK")) return null;
  if (secondary.includes(slot)) return 2;
  return RELATED[natural].includes(slot) ? 7 : null;
}

// Cost of leaving a slot empty when a man short: the gap should be up front.
const EMPTY_COST: Record<PlayerPosition, number> = {
  GK: 1000, CB: 80, LB: 60, RB: 60, DM: 50, CM: 40,
  AM: 25, LAM: 25, RAM: 25, LW: 20, RW: 20, ST: 15,
};

export interface Lineup {
  value: number;
  positions: Record<string, PlayerPosition>;
}

/**
 * Best way to put these players into the formation's slots.
 * `value` returns null when a player can't play a slot.
 * Returns null if somebody can't be placed anywhere.
 */
export function bestLineup<P extends { id: string }>(
  players: P[],
  slots: PlayerPosition[],
  value: (player: P, slot: PlayerPosition) => number | null,
): Lineup | null {
  if (players.length > slots.length) return null;

  // Keyed by the set of filled slots (bitmask), one player added per round.
  let states = new Map<number, { total: number; picks: number[] }>([
    [0, { total: 0, picks: [] }],
  ]);

  for (const player of players) {
    const next: typeof states = new Map();
    const values = slots.map((slot) => value(player, slot));
    for (const [mask, state] of states) {
      values.forEach((v, i) => {
        if (v === null || mask & (1 << i)) return;
        const key = mask | (1 << i);
        const total = state.total + v;
        if (total > (next.get(key)?.total ?? -Infinity)) {
          next.set(key, { total, picks: [...state.picks, i] });
        }
      });
    }
    states = next;
  }

  let best: Lineup | null = null;
  for (const [mask, state] of states) {
    const total = slots.reduce(
      (sum, slot, i) => (mask & (1 << i) ? sum : sum - EMPTY_COST[slot]),
      state.total,
    );
    if (best && total <= best.value) continue;
    best = {
      value: total,
      positions: Object.fromEntries(
        players.map((p, i) => [p.id, slots[state.picks[i]!]!]),
      ),
    };
  }
  return best;
}