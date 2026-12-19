import { PITCH_DIMENSIONS } from "../constants/pitch.constants.js";
import type { DecisionPlayer } from "../types/decision.types.js";
import type { PlayingDirection } from "../types/match.types.js";
import type { Vector2D } from "../types/pitch.types.js";

export interface OffsideCandidateSnapshot {
  position: Vector2D;
  defensiveLinePlayerIds: string[];
  lastDefenderId: string;
}

export class OffsideService {
  static readonly ONSIDE_MOVEMENT_MARGIN = 3;

  static getEffectiveOffsideLineX(
    ballPosition: Vector2D,
    direction: PlayingDirection,
    opponents: DecisionPlayer[],
  ): number {
    const sign = direction === "LEFT_TO_RIGHT" ? 1 : -1;
    const opponentXs = opponents
      .map(({ state }) => state.position.x)
      .sort((a, b) => (b - a) * sign);
    const secondLastOpponentX = opponentXs[1] ?? opponentXs[0];
    const opponentLineX =
      secondLastOpponentX ?? (sign > 0 ? PITCH_DIMENSIONS.length : 0);
    const halfwayLineX = PITCH_DIMENSIONS.length / 2;

    return sign > 0
      ? Math.max(halfwayLineX, ballPosition.x, opponentLineX)
      : Math.min(halfwayLineX, ballPosition.x, opponentLineX);
  }

  static clampTargetOnside(
    target: Vector2D,
    ballPosition: Vector2D,
    direction: PlayingDirection,
    opponents: DecisionPlayer[],
  ): Vector2D {
    const sign = direction === "LEFT_TO_RIGHT" ? 1 : -1;
    const lineX = this.getEffectiveOffsideLineX(
      ballPosition,
      direction,
      opponents,
    );
    return {
      ...target,
      x: sign > 0
        ? Math.min(
            target.x,
            lineX - OffsideService.ONSIDE_MOVEMENT_MARGIN,
          )
        : Math.max(
            target.x,
            lineX + OffsideService.ONSIDE_MOVEMENT_MARGIN,
          ),
    };
  }

  static isOffsidePosition(
    position: Vector2D,
    ballPosition: Vector2D,
    direction: PlayingDirection,
    opponents: DecisionPlayer[],
    tolerance = 0,
  ): boolean {
    const sign = direction === "LEFT_TO_RIGHT" ? 1 : -1;
    const lineX = this.getEffectiveOffsideLineX(
      ballPosition,
      direction,
      opponents,
    );

    return (position.x - lineX) * sign > tolerance;
  }

  static findCandidates(
    attackers: DecisionPlayer[],
    passerId: string,
    ballPosition: Vector2D,
    direction: PlayingDirection,
    opponents: DecisionPlayer[],
    defensiveLine: DecisionPlayer[],
  ): Map<string, OffsideCandidateSnapshot> {
    const progress = (x: number) =>
      direction === "LEFT_TO_RIGHT" ? x : PITCH_DIMENSIONS.length - x;
    const defendersByProgress = [...opponents].sort(
      (a, b) =>
        progress(b.state.position.x) - progress(a.state.position.x),
    );
    const secondLastOpponent =
      defendersByProgress[1] ?? defendersByProgress[0];
    if (!secondLastOpponent) return new Map();

    const offsideLine = progress(
      this.getEffectiveOffsideLineX(ballPosition, direction, opponents),
    );
    const defensiveLinePlayerIds = defensiveLine.map(
      ({ player }) => player.id,
    );
    const lastDefender =
      defensiveLine.find(
        ({ player }) => player.id === secondLastOpponent.player.id,
      ) ??
      [...defensiveLine].sort(
        (a, b) => progress(a.state.position.x) - progress(b.state.position.x),
      )[0] ??
      secondLastOpponent;

    const candidates = new Map<string, OffsideCandidateSnapshot>();
    for (const attacker of attackers) {
      if (attacker.player.id === passerId) continue;

      const attackerProgress = progress(attacker.state.position.x);
      if (attackerProgress <= offsideLine) continue;

      candidates.set(attacker.player.id, {
        position: { ...attacker.state.position },
        defensiveLinePlayerIds: [...defensiveLinePlayerIds],
        lastDefenderId: lastDefender.player.id,
      });
    }

    return candidates;
  }
}
