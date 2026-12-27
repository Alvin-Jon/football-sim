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
  static readonly ONSIDE_MOVEMENT_MARGIN = 1;
  static TEST_BIAS = 0.3;

  static perceivedBy(
    passer: DecisionPlayer,
    opponents: DecisionPlayer[],
  ): DecisionPlayer[] {
    const { vision, decisions } = passer.player.attributes;
    const awareness = vision * 0.5 + decisions * 0.5; // 1..20
    const lag = Math.max(0.1, 0.6 - awareness * 0.025); // seconds

    return opponents.map(({ player, state }) => ({
      player,
      state: {
        ...state,
        position: {
          x: state.position.x - state.velocity.x * lag,
          y: state.position.y - state.velocity.y * lag,
        },
      },
    }));
  }

  static runMargin(runner: DecisionPlayer, tick: number): number {
    const { anticipation, positioning } = runner.player.attributes;
    const skill = (anticipation + positioning) / 2;
    let hash = 0;
    for (const ch of runner.player.id) {
      hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
    }
    const wobble = Math.sin(hash + Math.floor(tick / 40) * 12.9898);
    return (skill - 8) * 0.1 + wobble * 1.5 - OffsideService.TEST_BIAS;
  }

  static passerTolerance(passer: DecisionPlayer): number {
    const { vision, decisions } = passer.player.attributes;
    return (
      Math.max(0, (14 - (vision + decisions) / 2) * 0.1) +
      OffsideService.TEST_BIAS
    );
  }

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
    margin = OffsideService.ONSIDE_MOVEMENT_MARGIN,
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
            lineX - margin,
          )
        : Math.max(
            target.x,
            lineX + margin,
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
