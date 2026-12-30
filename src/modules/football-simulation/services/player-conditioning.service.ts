import type { PlayerMatchState } from "../types/player-state.types.js";
import type { Player } from "../types/player.types.js";
import type { PlayerMatchStatistics } from "../types/statistics.types.js";

export interface PlayerConditioningUpdate {
  condition: number;
  fatigue: number;
}

const RECOVERY_POINTS = [
  { fatigue: 0, condition: 30 },
  { fatigue: 20, condition: 27 },
  { fatigue: 40, condition: 23 },
  { fatigue: 60, condition: 18 },
  { fatigue: 80, condition: 12 },
  { fatigue: 100, condition: 8 },
] as const;

function percentage(value: number, label: string): number {
  if (!Number.isFinite(value)) {
    throw new Error(`${label} must be a finite number`);
  }
  return Math.max(0, Math.min(100, value));
}

function conditionRecovery(fatigue: number): number {
  for (let index = 1; index < RECOVERY_POINTS.length; index++) {
    const upper = RECOVERY_POINTS[index]!;
    const lower = RECOVERY_POINTS[index - 1]!;
    if (fatigue <= upper.fatigue) {
      const progress =
        (fatigue - lower.fatigue) / (upper.fatigue - lower.fatigue);
      return lower.condition +
        progress * (upper.condition - lower.condition);
    }
  }
  return RECOVERY_POINTS[RECOVERY_POINTS.length - 1]!.condition;
}

export class PlayerConditioningService {
  static postMatchConditioning(
    players: readonly Player[],
    playerStates: Record<string, PlayerMatchState>,
    playerStatistics: Record<string, PlayerMatchStatistics>,
  ): Record<string, PlayerConditioningUpdate> {
    const updates: Record<string, PlayerConditioningUpdate> = {};

    for (const player of players) {
      const statistics = playerStatistics[player.id];
      if (!statistics || statistics.minutesPlayed === 0) continue;
      if (
        !Number.isFinite(statistics.minutesPlayed) ||
        statistics.minutesPlayed < 0
      ) {
        throw new Error(`Invalid minutes played for ${player.id}`);
      }

      const state = playerStates[player.id];
      if (!state) {
        throw new Error(`Missing final match state for player ${player.id}`);
      }

      const condition = percentage(
        state.stamina,
        `Final stamina for ${player.id}`,
      );
      const fatigue = percentage(
        player.attributes.fatigue,
        `Fatigue for ${player.id}`,
      );
      const fatigueGain = Math.round(statistics.minutesPlayed * 20 / 90);
      const update = {
        condition,
        fatigue: percentage(fatigue + fatigueGain, `Fatigue for ${player.id}`),
      };

      player.attributes.condition = update.condition;
      player.attributes.fatigue = update.fatigue;
      updates[player.id] = update;
    }

    return updates;
  }

  static restConditioning(players: readonly Player[]): void {
    for (const player of players) {
      const condition = percentage(
        player.attributes.condition,
        `Condition for ${player.id}`,
      );
      const fatigue = percentage(
        player.attributes.fatigue,
        `Fatigue for ${player.id}`,
      );

      player.attributes.condition = percentage(
        condition + conditionRecovery(fatigue),
        `Condition for ${player.id}`,
      );
      player.attributes.fatigue = fatigue * 0.65;
    }
  }

  static applyUpdates(
    players: readonly Player[],
    updates: Record<string, PlayerConditioningUpdate>,
  ): void {
    const playerIds = new Set(players.map((player) => player.id));
    for (const playerId of Object.keys(updates)) {
      if (!playerIds.has(playerId)) {
        throw new Error(`Conditioning update references unknown player ${playerId}`);
      }
    }

    for (const player of players) {
      const update = updates[player.id];
      if (!update) continue;
      player.attributes.condition = percentage(
        update.condition,
        `Condition update for ${player.id}`,
      );
      player.attributes.fatigue = percentage(
        update.fatigue,
        `Fatigue update for ${player.id}`,
      );
    }
  }
}
