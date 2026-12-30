import assert from "node:assert/strict";
import test from "node:test";
import { createAttributes } from "../utils/player-class.js";
import { FORMATION_433 } from "../../modules/football-simulation/formations/4-3-3.formation.js";
import type { PlayerPosition } from "../../modules/football-simulation/types/player.types.js";
import type { ImportedPlayer } from "./import-players.js";
import { adjustScoreForCondition, pickStartingXI } from "./player-selection.js";

function player(
  id: string,
  position: PlayerPosition,
  overall: number,
  condition: number,
): ImportedPlayer {
  const attributes = createAttributes(position, "NORMAL", () => 0.5);
  attributes.condition = condition;
  return {
    id,
    name: id,
    position,
    personality: "NORMAL",
    attributes,
    traits: [],
    secondaryPositions: [],
    overall,
    potential: overall,
    age: 25,
    heightCm: 180,
    preferredFoot: "RIGHT",
    weakFoot: 3,
    club: "Test",
    nationality: "Test",
  };
}

test("condition applies a linear penalty up to ten positional-score points", () => {
  assert.equal(adjustScoreForCondition(80, 100), 80);
  assert.equal(adjustScoreForCondition(80, 50), 75);
  assert.equal(adjustScoreForCondition(80, 0), 70);
});

test("low condition can change a close XI selection without excluding the player", () => {
  const basePlayers = FORMATION_433.slots
    .filter((slot) => slot.position !== "CB")
    .map((slot, index) => player(`base-${index}`, slot.position, 75, 100));
  const tiredCentreBack = player("tired-cb", "CB", 90, 100);
  const fitCentreBack = player("fit-cb", "CB", 85, 100);
  const otherFitCentreBack = player("other-fit-cb", "CB", 82, 100);
  const squad = [
    ...basePlayers,
    tiredCentreBack,
    fitCentreBack,
    otherFitCentreBack,
  ];

  const freshSelection = pickStartingXI(squad, FORMATION_433);
  tiredCentreBack.attributes.condition = 0;
  const tiredSelection = pickStartingXI(squad, FORMATION_433);

  assert.ok(freshSelection.some((player) => player.id === tiredCentreBack.id));
  assert.ok(!tiredSelection.some((player) => player.id === tiredCentreBack.id));
  assert.ok(tiredSelection.some((player) => player.id === fitCentreBack.id));
  assert.ok(tiredSelection.some((player) => player.id === otherFitCentreBack.id));
});
