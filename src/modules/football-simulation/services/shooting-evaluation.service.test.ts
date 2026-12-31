import assert from "node:assert/strict";
import test from "node:test";
import { CLUB_TEAMS } from "../../../db/teams/premier-league-teams.js";
import { PITCH_DIMENSIONS } from "../constants/pitch.constants.js";
import type {
  DecisionCandidate,
  DecisionContext,
} from "../types/decision.types.js";
import type { Player } from "../types/player.types.js";
import type { PlayerMatchState } from "../types/player-state.types.js";
import { TacticsService } from "./tactics.service.js";
import { ShootingEvaluationService } from "./shooting-evaluation.service.js";

function makeContext(player: Player, distance: number): DecisionContext {
  const position = {
    x: PITCH_DIMENSIONS.length - distance,
    y: PITCH_DIMENSIONS.width / 2,
  };
  const state: PlayerMatchState = {
    playerId: player.id,
    position,
    velocity: { x: 0, y: 0 },
    direction: 0,
    currentSpeed: 0,
    stamina: 100,
    currentAction: "IDLE",
    targetPosition: null,
    isMoving: false,
  };

  return {
    tick: 0,
    phase: "ATTACKING",
    attackingDirection: "LEFT_TO_RIGHT",
    ball: {
      position,
      possessionTeamId: "home",
      possessionPlayerId: player.id,
    },
    player: { player, state },
    teammates: [],
    opponents: [],
    goalPosition: {
      x: PITCH_DIMENSIONS.length,
      y: PITCH_DIMENSIONS.width / 2,
    },
    tactics: TacticsService.NEUTRAL,
  };
}

test("long-shot trait softens rejected shot penalty only at long range", () => {
  const player = CLUB_TEAMS[0]?.players[0];
  assert.ok(player);

  const longShooter: Player = {
    ...player,
    traits: [...player.traits, "SHOOTS_FROM_DISTANCE"],
  };
  const candidate: DecisionCandidate = {
    action: "SHOOT",
    score: 0,
    reasoning: [],
  };
  const evaluator = new ShootingEvaluationService();

  assert.equal(evaluator.evaluate(makeContext(longShooter, 20), candidate), -25);
  assert.equal(evaluator.evaluate(makeContext(player, 20), candidate), -60);
  assert.equal(evaluator.evaluate(makeContext(longShooter, 35), candidate), -60);
});
