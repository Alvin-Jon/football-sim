import type {
  DecisionContext,
  DecisionResult,
} from "../types/decision.types.js";
import { debugLog } from "../utils/debug-log.js";
import type { DecisionMemory } from "../types/decision-memory.types.js";
import { OffsideService } from "./offside.service.js";
import { WorkRateService } from "./work-rate.service.js";

export class DecisionPersistenceService {
  private readonly decisions = new Map<string, DecisionMemory>();

  private readonly decisionDurations: Record<string, number> = {
    PASS: 2,
    THROUGH_BALL: 2,
    LONG_BALL: 2,
    SHOOT: 2,
    CLEAR: 2,
    CROSS: 2,
    DRIBBLE: 5,
    HOLD_BALL: 3,

    MOVE: 8,
    SUPPORT: 8,
    MAKE_RUN: 10,

    PRESS: 5,
    MARK: 10,
    TRACK_BACK: 8,
    INTERCEPT: 4,

    BLOCK_SHOT: 1,
    COVER_GOAL: 4,
    GET_OPEN: 4,
    STEP_UP: 4,

    TACKLE: 1,
    HARD_TACKLE: 1,
  };

  getDecision(
    context: DecisionContext,
    calculateDecision: () => DecisionResult,
  ): DecisionResult {
    const playerId = context.player.player.id;

    const existing = this.decisions.get(playerId);

    if (
      existing &&
      !this.shouldReassess(context, existing)
    ) {
      return existing.decision;
    }

    const decision = calculateDecision();
    //if(context.ball.possessionPlayerId === playerId) debugLog(`inpossession ${playerId} action=${decision.action} rank=${context.formation?.ballRank}`);

    this.storeDecision(context, decision);

    return decision;
  }

  // player's decision should be reassessed if the context has changed in a way that invalidates the previous decision
  private shouldReassess(
    context: DecisionContext,
    memory: DecisionMemory,
  ): boolean {
    const { decision, expiresAtTick } = memory;

    // Decision has expired.
    if (context.tick >= expiresAtTick) {
      return true;
    }

    if (
      context.phase === "ATTACKING" &&
      decision.targetPosition &&
      ["MOVE", "SUPPORT", "MAKE_RUN"].includes(decision.action)
    ) {
      const sign =
        context.attackingDirection === "LEFT_TO_RIGHT" ? 1 : -1;
      const offsideLineX = OffsideService.getEffectiveOffsideLineX(
        context.ball.position,
        context.attackingDirection,
        OffsideService.perceivedBy(context.player, context.opponents),
      );
      const targetMargin =
        (offsideLineX - decision.targetPosition.x) * sign;

      if (
        targetMargin <
        OffsideService.runMargin(context.player, context.tick) - 0.1
      ) {
        return true;
      }
    }

    // reaccess block 
    if (!!context.blockOpportunity !== (decision.action === "BLOCK_SHOT")) {
        return true;
      }

    if (!!context.stepUpTarget !== (decision.action === "STEP_UP")) return true;
    if (!!context.tempoSpot !== (decision.action === "GET_OPEN")) return true;

    // A defender who has closed to tackle range should re-evaluate immediately.
    if (context.phase === "DEFENDING" && decision.action !== "TACKLE" && decision.action !== "HARD_TACKLE") {
      const carrier = context.opponents.find(
        (o) => o.player.id === context.ball.possessionPlayerId,
      );
      if (carrier) {
        const d = Math.hypot(
          context.player.state.position.x - carrier.state.position.x,
          context.player.state.position.y - carrier.state.position.y,
        );
        if (d <= 3) return true;
      }
    }

    // Player's team phase has changed.
    const previousWasAttacking =
      this.isOnBallAction(decision.action);

    const currentlyHasBall =
      context.ball.possessionPlayerId ===
      context.player.player.id;

    if (previousWasAttacking !== currentlyHasBall) {
      return true;
    }

    // A decision targeting another player is no longer
    // valid if that player is no longer available.
    if (decision.targetPlayerId) {
      const targetExists = [
        ...context.teammates,
        ...context.opponents,
      ].some(
        (player) =>
          player.player.id === decision.targetPlayerId,
      );

      if (!targetExists) {
        return true;
      }
    }

    // Movement decisions should be reconsidered when
    // the player reaches their destination.
    if (
      decision.targetPosition &&
      this.isMovementAction(decision.action)
    ) {
      const distance = Math.hypot(
        context.player.state.position.x -
          decision.targetPosition.x,
        context.player.state.position.y -
          decision.targetPosition.y,
      );

      if (distance <= 1.5) {
        return true;
      }
    }

    // A player who loses possession or enters a new
    // phase should not continue an outdated decision.
    if (
      context.phase === "DEFENDING" &&
      previousWasAttacking
    ) {
      return true;
    }

    return false;
  }

  private storeDecision(
    context: DecisionContext,
    decision: DecisionResult,
  ): void {
    const playerId = context.player.player.id;
    const baseDuration =
      this.decisionDurations[decision.action] ?? 5;
    const duration = ["PRESS", "MARK", "TRACK_BACK"].includes(
      decision.action,
    )
      ? WorkRateService.scaleTicks(
          baseDuration,
          context.player.player.attributes.workRate,
        )
      : baseDuration;

    this.decisions.set(playerId, {
      decision,
      decidedAtTick: decision.evaluatedAtTick,
      expiresAtTick:
        decision.evaluatedAtTick + duration,
    });
  }

  private isOnBallAction(
    action: DecisionResult["action"],
  ): boolean {
    return [
      "PASS",
      "THROUGH_BALL",
      "LONG_BALL",
      "SHOOT",
      "CLEAR",
      "CROSS",
      "DRIBBLE",
      "HOLD_BALL",
    ].includes(action);
  }

  private isMovementAction(
    action: DecisionResult["action"],
  ): boolean {
    return [
      "MOVE",
      "SUPPORT",
      "MAKE_RUN",
      "PRESS",
      "MARK",
      "TRACK_BACK",
      "INTERCEPT",
      "COVER_GOAL",
      "GET_OPEN",
      "STEP_UP",
    ].includes(action);
  }

  // Explicitly invalidate a player's current decision.
   
  invalidate(playerId: string): void {
    this.decisions.delete(playerId);
  }

  // Clear decisions when a match finishes or is reset.
  clear(): void {
    this.decisions.clear();
  }
}