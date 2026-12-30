import assert from "node:assert/strict";
import test from "node:test";
import { createAttributes } from "../../../db/utils/player-class.js";
import { BAYVIEW, MANFIELD } from "../../../db/teams/index.js";
import { MatchEngineService } from "./match-engine.service.js";
import { MatchInitializationService } from "./match-initialization.service.js";
import { PlayerConditioningService } from "./player-conditioning.service.js";
import { createPlayerStatistics } from "../types/statistics.types.js";
import type { Player } from "../types/player.types.js";
import type { PlayerMatchState } from "../types/player-state.types.js";

function player(id: string): Player {
  return {
    id,
    name: id,
    position: "CM",
    personality: "NORMAL",
    attributes: createAttributes("CM", "NORMAL", () => 0.5),
    traits: [],
  };
}

function state(id: string, stamina: number): PlayerMatchState {
  return {
    playerId: id,
    position: { x: 0, y: 0 },
    velocity: { x: 0, y: 0 },
    direction: 0,
    currentSpeed: 0,
    stamina,
    currentAction: "IDLE",
    targetPosition: null,
    isMoving: false,
  };
}

test("post-match conditioning stores played stamina and scales fatigue by minutes", () => {
  const players = [player("90-min"), player("60-min"), player("30-min"), player("15-min")];
  const playerStates = Object.fromEntries(
    players.map((current, index) => [
      current.id,
      state(current.id, 80 - index * 10),
    ]),
  );
  const statistics = Object.fromEntries(
    [90, 60, 30, 15].map((minutes, index) => {
      const current = players[index]!;
      return [current.id, { ...createPlayerStatistics(), minutesPlayed: minutes }];
    }),
  );

  const updates = PlayerConditioningService.postMatchConditioning(
    players,
    playerStates,
    statistics,
  );

  assert.deepEqual(
    players.map((current) => current.attributes.condition),
    [80, 70, 60, 50],
  );
  assert.deepEqual(
    players.map((current) => current.attributes.fatigue),
    [20, 13, 7, 3],
  );
  assert.equal(Object.keys(updates).length, players.length);
});

test("post-match conditioning leaves unused players unchanged", () => {
  const unused = player("unused");
  unused.attributes.condition = 64;

  const updates = PlayerConditioningService.postMatchConditioning(
    [unused],
    {},
    { [unused.id]: createPlayerStatistics() },
  );

  assert.deepEqual(updates, {});
  assert.equal(unused.attributes.condition, 64);
  assert.equal(unused.attributes.fatigue, 0);
});

test("rest conditioning interpolates recovery, caps condition, and reduces fatigue", () => {
  const rested = player("rested");
  rested.attributes.condition = 70;
  rested.attributes.fatigue = 40;
  const capped = player("capped");
  capped.attributes.condition = 95;
  capped.attributes.fatigue = 100;

  PlayerConditioningService.restConditioning([rested, capped]);

  assert.equal(rested.attributes.condition, 93);
  assert.equal(rested.attributes.fatigue, 26);
  assert.equal(capped.attributes.condition, 100);
  assert.equal(capped.attributes.fatigue, 65);
});

test("conditioning updates reject IDs outside the receiving squad", () => {
  const squadPlayer = player("squad-player");
  assert.throws(
    () => PlayerConditioningService.applyUpdates([squadPlayer], {
      "other-player": { condition: 50, fatigue: 10 },
    }),
    /unknown player other-player/,
  );
});

test("full-time applies conditioning to match players without mutating source squads", () => {
  const sourcePlayer = BAYVIEW.players[0]!;
  const sourceCondition = sourcePlayer.attributes.condition;
  const sourceFatigue = sourcePlayer.attributes.fatigue;
  let match = MatchInitializationService.initialize(
    "conditioning-test",
    BAYVIEW,
    MANFIELD,
    true,
  );
  const participant = match.homeTeam.players[0]!;
  match = {
    ...match,
    status: "IN_PROGRESS",
    clock: {
      ...match.clock,
      half: 2,
      halfElapsedSeconds: match.clock.halfEndSeconds,
    },
  };
  match.homeTeamState.playerStates[participant.id]!.stamina = 47;
  match.statistics.players[participant.id]!.minutesPlayed = 90;

  const finished = new MatchEngineService().finishMatch(match);

  assert.equal(finished.homeTeam.players[0]!.attributes.condition, 47);
  assert.equal(finished.homeTeam.players[0]!.attributes.fatigue, 20);
  assert.equal(sourcePlayer.attributes.condition, sourceCondition);
  assert.equal(sourcePlayer.attributes.fatigue, sourceFatigue);
});
