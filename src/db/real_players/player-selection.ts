import type { FormationDefinition } from "../../modules/football-simulation/types/formation.types.js";
import type { PlayerPosition } from "../../modules/football-simulation/types/player.types.js";
import type { Player as ImportedPlayer } from "../../modules/football-simulation/types/player.types.js";
const COVER: Record<PlayerPosition, Partial<Record<PlayerPosition, number>>> = {
  GK: {},
  CB: { DM: 8, RB: 8, LB: 8 },
  LB: { RB: 6, LAM: 8, CB: 10 },
  RB: { LB: 6, RAM: 8, CB: 10 },
  DM: { CM: 4, CB: 8 },
  CM: { DM: 4, AM: 4, LAM: 10, RAM: 10 },
  AM: { CM: 4, LAM: 6, RAM: 6, LW: 8, RW: 8, ST: 10 },
  LAM: { LW: 2, RAM: 5, AM: 6, RW: 7, CM: 10, LB: 10 },
  RAM: { RW: 2, LAM: 5, AM: 6, LW: 7, CM: 10, RB: 10 },
  LW: { LAM: 2, RW: 4, RAM: 7, AM: 8, ST: 8 },
  RW: { RAM: 2, LW: 4, LAM: 7, AM: 8, ST: 8 },
  ST: { AM: 8, LW: 8, RW: 8 },
};

export function adjustScoreForCondition(
  positionalScore: number,
  condition: number,
): number {
  if (!Number.isFinite(condition) || condition < 0 || condition > 100) {
    throw new Error(`Player condition must be between 0 and 100: ${condition}`);
  }
  return positionalScore - (100 - condition) * 0.1;
}

export function scorePlayerForPosition(
  player: ImportedPlayer,
  slot: PlayerPosition,
): number | null {
  let positionalScore: number;
  if (player.position === slot) {
    positionalScore = player.overall;
  } else if (player.secondaryPositions.includes(slot)) {
    positionalScore = player.overall - 2;
  } else {
    const penalty = COVER[slot][player.position];
    if (penalty === undefined) return null;
    positionalScore = player.overall - penalty;
  }
  return adjustScoreForCondition(positionalScore, player.attributes.condition);
}

export function pickStartingXI(
  squad: ImportedPlayer[],
  formation: FormationDefinition,
): ImportedPlayer[] {
  let best = new Map<number, { total: number; picks: ImportedPlayer[] }>([
    [0, { total: 0, picks: [] }],
  ]);

  for (const player of squad) {
    const next = new Map(best);
    for (const [mask, lineup] of best) {
      formation.slots.forEach((slot, index) => {
        if (mask & (1 << index)) return;
        const value = scorePlayerForPosition(player, slot.position);
        if (value === null) return;
        const filled = mask | (1 << index);
        const total = lineup.total + value;
        if (total > (next.get(filled)?.total ?? -1)) {
          const picks = [...lineup.picks];
          picks[index] = player;
          next.set(filled, { total, picks });
        }
      });
    }
    best = next;
  }

  const full = best.get((1 << formation.slots.length) - 1);
  if (!full) throw new Error(`Can't fill every slot of ${formation.name}`);
  return full.picks;
}
