import assert from "node:assert/strict";
import test from "node:test";
import { BAYERN, CHELSEA } from "../../db/teams/imported-teams.js";
import { CLUB_TEAMS } from "../../db/teams/premier-league-teams.js";
import { loadTeamRoster } from "../../db/teams/team-squad.service.js";
import { FormationCoordinatesService } from "../football-simulation/services/formation-coordinate.service.js";
import { MatchEngineService } from "../football-simulation/services/match-engine.service.js";
import { MatchInitializationService } from "../football-simulation/services/match-initialization.service.js";
import { PitchService } from "../football-simulation/services/pitch.service.js";
import { createManagerSides } from "./manager-setup.service.js";
import { RuleManager } from "./rule-manager.js";

test("manager setup loads Bayern from its imported club label", () => {
  const managers = createManagerSides(
    CHELSEA,
    CHELSEA.squadName!,
    BAYERN,
    BAYERN.squadName!,
    true,
  );

  assert.equal(managers.home.team.players.length, 11);
  assert.equal(managers.away.team.players.length, 11);
});

test("halftime manager changes position players for the upcoming half", () => {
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

  const managers = createManagerSides(
    home,
    home.squadName!,
    away,
    away.squadName!,
    true,
    { home: homeRoster.players, away: awayRoster.players },
  );
  let match = MatchInitializationService.initialize(
    "manager-halftime-position-test",
    managers.home.team,
    managers.away.team,
  );
  match = { ...match, status: "HALF_TIME" };

  const action = {
    type: "MAKE_CHANGES" as const,
    subs: [],
    formation: managers.home.team.formation.name,
    positions: Object.fromEntries(
      managers.home.team.players.map((player) => [player.id, player.position]),
    ),
  };
  assert.equal(managers.home.seat.apply(match, action).ok, true);

  const secondHalfDirection =
    match.homeDirection === "LEFT_TO_RIGHT" ? "RIGHT_TO_LEFT" : "LEFT_TO_RIGHT";
  for (const player of match.homeTeam.players) {
    const samePositionPlayers = match.homeTeam.players.filter(
      (candidate) => candidate.position === player.position,
    );
    const slotIndex = samePositionPlayers.indexOf(player);
    const slot = match.homeTeam.formation.slots.filter(
      (candidate) => candidate.position === player.position,
    )[slotIndex];
    assert.ok(slot);
    assert.deepEqual(
      match.homeTeamState.playerStates[player.id]?.position,
      PitchService.transformPosition(
        FormationCoordinatesService.toPitch(slot.defensivePosition),
        secondHalfDirection,
      ),
    );
  }

  match = new MatchEngineService(5).startSecondHalf(match);
  assert.equal(match.homeDirection, secondHalfDirection);
  for (const player of match.homeTeam.players) {
    const samePositionPlayers = match.homeTeam.players.filter(
      (candidate) => candidate.position === player.position,
    );
    const slotIndex = samePositionPlayers.indexOf(player);
    const slot = match.homeTeam.formation.slots.filter(
      (candidate) => candidate.position === player.position,
    )[slotIndex];
    assert.ok(slot);
    assert.deepEqual(
      match.homeTeamState.playerStates[player.id]?.position,
      PitchService.transformPosition(
        FormationCoordinatesService.toPitch(slot.defensivePosition),
        secondHalfDirection,
      ),
    );
  }
});

test("poor-form substitutions require 30 played minutes, but fatigue does not", async () => {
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

  const managers = createManagerSides(
    home,
    home.squadName!,
    away,
    away.squadName!,
    true,
    { home: homeRoster.players, away: awayRoster.players },
  );
  const match = MatchInitializationService.initialize(
    "manager-poor-form-minutes-test",
    managers.home.team,
    managers.away.team,
  );
  match.status = "HALF_TIME";
  match.clock.minute = 60;

  const target = managers.home.team.players.find((player) =>
    player.position !== "GK" &&
    managers.home.seat.view(match).bench.some(
      (candidate) => candidate.ratings[player.position] !== undefined,
    ),
  );
  assert.ok(target);
  const stats = match.statistics.players[target.id];
  assert.ok(stats);
  stats.passesAttempted = 8;
  stats.passesCompleted = 0;
  match.homeTeamState.playerStates[target.id]!.stamina = 100;

  const decide = async (minutesPlayed: number, stamina: number) => {
    stats.minutesPlayed = minutesPlayed;
    match.homeTeamState.playerStates[target.id]!.stamina = stamina;
    const view = managers.home.seat.view(match);
    const targetView = view.onPitch.find((player) => player.id === target.id);
    assert.ok(targetView);
    assert.equal(targetView.minutesPlayed, minutesPlayed);
    assert.equal(targetView.form, 3);

    const candidate = view.bench.find(
      (player) => player.ratings[target.position] !== undefined,
    );
    assert.ok(candidate);
    view.bench = view.bench.map((player) =>
      player.id === candidate.id
        ? { ...player, ratings: { ...player.ratings, [target.position]: 20 } }
        : player,
    );

    const actions = await new RuleManager({}, view.formation).decide(view);
    return actions.flatMap((action) =>
      action.type === "MAKE_CHANGES" ? action.subs : [],
    );
  };

  assert.equal((await decide(29, 100)).some((sub) => sub.offId === target.id), false);
  assert.equal((await decide(30, 100)).some((sub) => sub.offId === target.id), true);
  assert.equal((await decide(29, 30)).some((sub) => sub.offId === target.id), true);
});
