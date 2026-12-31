import assert from "node:assert/strict";
import test from "node:test";
import { BAYERN, CHELSEA } from "../../db/teams/imported-teams.js";
import { CLUB_TEAMS } from "../../db/teams/premier-league-teams.js";
import { loadTeamRoster } from "../../db/teams/team-squad.service.js";
import { FormationCoordinatesService } from "../football-simulation/services/formation-coordinate.service.js";
import { MatchEngineService } from "../football-simulation/services/match-engine.service.js";
import { MatchInitializationService } from "../football-simulation/services/match-initialization.service.js";
import { PitchService } from "../football-simulation/services/pitch.service.js";
import { AIManager } from "./controllers/ai-manager.js";
import {
  confidenceIn,
  fitBonus,
  PROFILES,
} from "./controllers/manager-profile.js";
import { createManagerSides } from "./manager-setup.service.js";

test("balanced profile has no player-fit preference but retains confidence", () => {
  const player = CLUB_TEAMS[0]?.players[0];
  assert.ok(player);
  const rated = {
    naturalPosition: "CB" as const,
    ratings: { CB: 90 },
    attributes: player.attributes,
    traits: player.traits,
  };

  assert.equal(fitBonus(PROFILES.balanced, rated), 0);
  assert.ok(confidenceIn(PROFILES.balanced, rated, 80) > 0);
});

test("counterattacker profile enables its offside trap", () => {
  const managers = createManagerSides(
    CHELSEA,
    CHELSEA.squadName!,
    BAYERN,
    BAYERN.squadName!,
    true,
    undefined,
    {
      home: { profile: PROFILES.counterattacker },
      away: { profile: PROFILES.pragmatist },
    },
  );

  assert.equal(managers.home.team.tactics.offsideTrap, true);
});

test("manager setup loads Bayern from its imported club label", async () => {
  const managers = createManagerSides(
    CHELSEA,
    CHELSEA.squadName!,
    BAYERN,
    BAYERN.squadName!,
    true,
    undefined,
    {
      home: { profile: PROFILES.pragmatist, ask: async () => "[]" },
      away: { profile: PROFILES.idealist },
    },
  );

  assert.equal(managers.home.team.players.length, 11);
  assert.equal(managers.away.team.players.length, 11);
  assert.equal(new Set(managers.away.team.players.map((player) => player.id)).size, 11);
  assert.ok(managers.home.brain instanceof AIManager);

  const match = MatchInitializationService.initialize(
    "manager-ai-validation-test",
    managers.home.team,
    managers.away.team,
  );
  const view = managers.home.seat.view(match);
  let fallbackCalls = 0;
  const fallback = {
    decide: async () => {
      fallbackCalls++;
      return [];
    },
  };
  const ai = new AIManager(
    PROFILES.pragmatist,
    async () => '[{"type":"SET_TACTICS","tactics":{"mentality":"INVALID"}}]',
    fallback,
  );

  assert.deepEqual(await ai.decide(view), []);
  assert.equal(fallbackCalls, 1);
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

  const initialView = managers.home.seat.view(match);
  const target = initialView.onPitch.find((player) =>
    player.position !== "GK" &&
    initialView.bench.some(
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

    const actions = await managers.home.brain.decide(view);
    return actions.flatMap((action) =>
      action.type === "MAKE_CHANGES" ? action.subs : [],
    );
  };

  assert.equal((await decide(29, 100)).some((sub) => sub.offId === target.id), false);
  assert.equal((await decide(30, 100)).some((sub) => sub.offId === target.id), true);
  assert.equal((await decide(29, 30)).some((sub) => sub.offId === target.id), true);
});
