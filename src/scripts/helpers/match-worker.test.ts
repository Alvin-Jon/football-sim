import assert from "node:assert/strict";
import test from "node:test";
import { CLUB_TEAMS } from "../../db/teams/premier-league-teams.js";
import { loadTeamRoster } from "../../db/teams/team-squad.service.js";
import { runFixtures } from "./run-fixtures.js";

test("manager fixtures keep source player ids and expose starters and bench", async () => {
  const home = CLUB_TEAMS[0];
  const away = CLUB_TEAMS[1];
  assert.ok(home);
  assert.ok(away);

  const homeRoster = loadTeamRoster(home);
  const awayRoster = loadTeamRoster(away);
  assert.equal(homeRoster.kind, "full");
  assert.equal(awayRoster.kind, "full");
  if (homeRoster.kind !== "full" || awayRoster.kind !== "full") {
    throw new Error("Premier League teams must have full rosters");
  }

  const [result] = await runFixtures([{
    matchId: "manager-worker-test",
    seed: 1,
    home,
    away,
    managerBrain: true,
    homeSquad: homeRoster.players,
    awaySquad: awayRoster.players,
  }]);

  assert.ok(result);
  assert.equal(result.startingPlayerIds.length, 22);
  assert.equal(result.benchPlayerIds.length, 18);
  const rosterIds = new Set([
    ...homeRoster.players.map((player) => player.id),
    ...awayRoster.players.map((player) => player.id),
  ]);
  for (const playerId of result.startingPlayerIds) {
    assert.ok(rosterIds.has(playerId));
    assert.ok(result.statistics.players[playerId]);
  }
  for (const playerId of result.benchPlayerIds) {
    assert.ok(rosterIds.has(playerId));
  }
  for (const playerId of Object.keys(result.conditioningByPlayer)) {
    assert.ok(rosterIds.has(playerId));
  }
});
