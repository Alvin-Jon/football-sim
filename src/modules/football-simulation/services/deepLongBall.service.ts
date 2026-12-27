import type {
  DecisionCandidate,
  DecisionContext,
} from "../types/decision.types.js";
import { calculatePressure } from "../utils/pressure.utils.js";
import { OffsideService } from "./offside.service.js";
import { PassingService } from "./passing.service.js";
import { PitchService } from "./pitch.service.js";
import { PlayerTraitService } from "./player-traits.service.js";
import { TacticsService } from "./tactics.service.js";

const DEEP_PROGRESS = 0.5; // ball still in his own half
const MAX_ERROR_RADIUS = 1.3; // metres: lower = he must be more accurate
const MAX_PRESSURE = 0.4;
const LANDING_SPACE = 5; // no opponent this close to where the forward will be
const FORWARDS = ["ST", "LW", "RW", "LAM", "RAM", "AM"];

export class DeepLongBallService {
  // Positive: a good long ball. Negative: a hopeful one. 0: not relevant.
  static getBonus(
    context: DecisionContext,
    candidate: DecisionCandidate,
  ): number {
    const { player, state } = context.player;
    if (candidate.action !== "LONG_BALL") return 0;
    if (context.ball.possessionPlayerId !== player.id) return 0;
    if (!PlayerTraitService.hasTrait(player.traits, "LIKES_TO_PLAY_DEEP")) return 0;

    const progress = TacticsService.ballProgress(
      context.ball.position,
      context.attackingDirection,
    );
    if (progress >= DEEP_PROGRESS) return 0;

    const mate = context.teammates.find(
      (t) => t.player.id === candidate.targetPlayerId,
    );
    if (!mate || !FORWARDS.includes(mate.player.position)) return -15;

    const distance = PitchService.getDistance(state.position, mate.state.position);
    const pressure = calculatePressure(state.position, context.opponents);
    const errorRadius = PassingService.getErrorRadius(
      PassingService.getAccuracy(player.attributes, "LONG"),
      distance,
      pressure,
      player.attributes.composure,
    );

    // Where the forward should be when the ball comes down.
    const lead = Math.min(PassingService.getFlight("LONG", distance).totalTime, 1.5);
    const landing = {
      x: mate.state.position.x + mate.state.velocity.x * lead,
      y: mate.state.position.y + mate.state.velocity.y * lead,
    };
    const space = context.opponents.every(
      (o) => PitchService.getDistance(o.state.position, landing) >= LANDING_SPACE,
    );
    const offside = OffsideService.isOffsidePosition(
      mate.state.position,
      state.position,
      context.attackingDirection,
      OffsideService.perceivedBy(context.player, context.opponents),
      OffsideService.passerTolerance(context.player),
    );

    const reliable =
      errorRadius <= MAX_ERROR_RADIUS &&
      pressure <= MAX_PRESSURE &&
      space &&
      !offside;

    return reliable ? 30 : -15;
  }
}