import type { BallState } from "../types/match.types.js";
import type { DecisionPlayer } from "../types/decision.types.js";
import type { PlayerAttributes } from "../types/player.types.js";
import { BALL_INTERACTION_CONSTANTS } from "../constants/ball-interaction.constants.js";
import { PitchService } from "./pitch.service.js";
import { ReceivingService } from "./receiving.service.js";

export interface AerialParticipant extends DecisionPlayer {
  teamId: string;
}

export interface AerialContestResult {
  winner: AerialParticipant;
  controlled: boolean;
  controlChance: number;
  contactHeight: number;
}

interface WeightedParticipant {
  participant: AerialParticipant;
  weight: number;
}

export class AerialDuelService {
  private static readonly CONTACT_RADIUS = 1.75;
  private static readonly MIN_CONTEST_HEIGHT =
    BALL_INTERACTION_CONSTANTS.MAX_CONTROL_HEIGHT;

  constructor(private readonly random: () => number = Math.random) {}

  static getMaximumReach(jumping: number): number {
    const rating = Math.max(1, Math.min(20, jumping));
    return 1.45 + rating * 0.045;
  }

  static canReach(jumping: number, height: number): boolean {
    return (
      height > AerialDuelService.MIN_CONTEST_HEIGHT &&
      height <= this.getMaximumReach(jumping)
    );
  }

  resolveContest(
    participants: AerialParticipant[],
    ball: BallState,
  ): AerialContestResult | null {
    if (ball.height <= AerialDuelService.MIN_CONTEST_HEIGHT) return null;

    const eligible = participants.flatMap((participant) => {
      const distance = PitchService.getDistance(
        participant.state.position,
        ball.position,
      );
      if (
        distance > AerialDuelService.CONTACT_RADIUS ||
        !AerialDuelService.canReach(
          participant.player.attributes.jumping,
          ball.height,
        )
      ) {
        return [];
      }

      return [{
        participant,
        weight: this.contestWeight(participant, distance, ball.height),
      }];
    });
    if (eligible.length === 0) return null;

    const winner = this.selectWinner(eligible);
    const controlChance = this.getControlChance(
      winner.participant.player.attributes,
      ball,
    );

    return {
      winner: winner.participant,
      controlled: this.random() < controlChance,
      controlChance,
      contactHeight: ball.height,
    };
  }

  private contestWeight(
    participant: AerialParticipant,
    distance: number,
    height: number,
  ): number {
    const attributes = participant.player.attributes;
    const aerialSkill =
      attributes.jumping * 0.35 +
      attributes.heading * 0.3 +
      attributes.anticipation * 0.15 +
      attributes.positioning * 0.1 +
      attributes.strength * 0.1;
    const staminaFactor =
      0.75 + 0.25 * Math.max(0, Math.min(100, participant.state.stamina)) / 100;
    const proximityFactor =
      1.25 - 0.5 * (distance / AerialDuelService.CONTACT_RADIUS);
    const reachMargin =
      AerialDuelService.getMaximumReach(attributes.jumping) - height;
    const reachFactor = 0.6 + Math.min(1, reachMargin / 0.8) * 0.4;

    return Math.max(0.1, aerialSkill * staminaFactor * proximityFactor * reachFactor);
  }

  private selectWinner(
    participants: WeightedParticipant[],
  ): WeightedParticipant {
    if (participants.length === 1) return participants[0]!;

    const totalWeight = participants.reduce(
      (total, candidate) => total + candidate.weight,
      0,
    );
    let draw = this.random() * totalWeight;

    for (const candidate of participants) {
      draw -= candidate.weight;
      if (draw < 0) return candidate;
    }

    return participants[participants.length - 1]!;
  }

  private getControlChance(
    attributes: PlayerAttributes,
    ball: BallState,
  ): number {
    const speed = Math.hypot(ball.velocity.x, ball.velocity.y);
    const baseChance = ReceivingService.estimateControlChance(
      attributes,
      speed,
    );
    const heightFactor = Math.max(
      0.25,
      1 - (ball.height - AerialDuelService.MIN_CONTEST_HEIGHT) / 2.3,
    );

    return Math.max(0.05, Math.min(0.8, baseChance * heightFactor));
  }
}
