import assert from "node:assert/strict";
import test from "node:test";
import { REAL_MADRID } from "./imported-teams.js";
import { loadTeamRoster, selectMatchTeam } from "./team-squad.service.js";

test("competition roster selection builds an XI from the full squad", () => {
  const roster = loadTeamRoster(REAL_MADRID);
  assert.equal(roster.kind, "full");
  if (roster.kind !== "full") throw new Error("Expected an imported full squad");

  const matchTeam = selectMatchTeam(REAL_MADRID, roster);

  assert.equal(matchTeam.players.length, REAL_MADRID.formation.slots.length);
  assert.equal(matchTeam.formation, REAL_MADRID.formation);
  assert.equal(new Set(matchTeam.players.map((player) => player.id)).size, 11);
  assert.ok(
    matchTeam.players.every((player) =>
      roster.players.some((squadPlayer) => squadPlayer.id === player.id)
    ),
  );
  assert.ok(
    matchTeam.players.some((player) =>
      player.id === matchTeam.tactics.setPieceTakerId
    ),
  );
});
