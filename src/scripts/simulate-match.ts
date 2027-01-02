import assert from "node:assert/strict";
import { MatchInitializationService } from "../modules/football-simulation/services/match-initialization.service.js";
import { MatchEngineService } from "../modules/football-simulation/services/match-engine.service.js";
import { MatchTUI } from "../tui/match-tui.js";
import { ARSENAL, BARCELONA, BAYERN, BAYVIEW, CHELSEA, LIVERPOOL,
   MANCHESTER_CITY, MANCHESTER_UNITED, PSG, REAL_MADRID,
  MANFIELD, WESTPORT, NORTHBRIDGE
  } from "../db/teams/index.js";
import { createManagerSides } from "../modules/Manager-sim/manager-setup.service.js";
import { PROFILES, type ManagerProfile } from "../modules/Manager-sim/controllers/manager-profile.js";
import type { RefereeInstance } from "../modules/football-simulation/types/match.types.js";
import { WOLVES } from "../db/teams/premier-league-teams.js";

type Match = ReturnType<typeof MatchInitializationService.initialize>;
type ManagerSides = ReturnType<typeof createManagerSides>;


const TICK_RATE = 20;

const FPS = 30;
const FRAME_MS = 1000 / FPS;

const SIM_BUDGET_MS = FRAME_MS * 0.8;

const engine = new MatchEngineService(TICK_RATE);
const referee: RefereeInstance = {
  id: "referee-match-001",
  personality: "BALANCED",
};

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

type ProfileName = keyof typeof PROFILES;

function isProfileName(value: string): value is ProfileName {
  return Object.hasOwn(PROFILES, value);
}

function getManagerChoices(args: string[]) {
  if (args.length > 2) {
    throw new Error("Usage: npm run simulate -- [home-profile] [away-profile]");
  }

  const resolveProfile = (
    name: string | undefined,
    side: "home" | "away",
  ): ManagerProfile => {
    const profileName = name ?? "pragmatist";
    if (!isProfileName(profileName)) {
      throw new Error(
        `Unknown ${side} manager profile "${profileName}". Choose from: ${Object.keys(PROFILES).join(", ")}`,
      );
    }
    return PROFILES[profileName];
  };

  return {
    home: { profile: resolveProfile(args[0], "home") },
    away: { profile: resolveProfile(args[1], "away") },
  };
}

async function runManagerDecisions(
  match: Match,
  managers: ManagerSides,
): Promise<void> {
  for (const manager of [managers.home, managers.away]) {
    const actions = await manager.brain.decide(manager.seat.view(match));
    for (const action of actions) {
      manager.seat.apply(match, action);
    }
  }
}

function updateTui(
  tui: MatchTUI,
  match: Match,
  managers: ManagerSides,
): void {
  tui.update(match, {
    home: managers.home.seat.view(match).bench,
    away: managers.away.seat.view(match).bench,
  });
}

function countSentOff(match: Match): number {
  const sides = [
    [match.homeTeam, match.homeTeamState],
    [match.awayTeam, match.awayTeamState],
  ] as const;
  return sides.reduce(
    (total, [team, state]) =>
      total + team.players.filter((player) => state.playerStates[player.id]?.sentOff).length,
    0,
  );
}

async function runHalf(
  match: Match,
  half: 1 | 2,
  tui: MatchTUI,
  managers: ManagerSides,
  lastCall: { minute: number },
  lastSentOff: { count: number },
): Promise<Match> {
  if (match.clock.half !== half) {
    throw new Error(`Expected half ${half}, got half ${match.clock.half}`);
  }

  let carry = 0;
  let last = performance.now();

  while (match.clock.halfElapsedSeconds < match.clock.halfEndSeconds) {
    const frameStart = performance.now();

    // Paused: do not advance the engine, just keep the UI alive.
    if (tui.isPaused()) {
      last = frameStart;
      tui.render();
      await sleep(50);
      continue;
    }

    // Clamp so a stall (terminal resize, debugger) does not cause a burst.
    const elapsedReal = Math.min((frameStart - last) / 1000, 0.25);
    last = frameStart;

    carry += elapsedReal * tui.getSpeed() * TICK_RATE;
    const wanted = Math.floor(carry);

    let done = 0;
    while (
      done < wanted &&
      match.clock.halfElapsedSeconds < match.clock.halfEndSeconds
    ) {
      match = engine.tick(match);
      tui.captureReplay(match);
      done++;

      const sentOff = countSentOff(match);
      const stoppage =
        match.restart !== null &&
        match.clock.minute - lastCall.minute >= 5;
      const newDismissal = match.restart !== null && sentOff !== lastSentOff.count;
      if (stoppage || newDismissal) {
        lastCall.minute = match.clock.minute;
        lastSentOff.count = sentOff;
        await runManagerDecisions(match, managers);
      }

      // Stop simulating if this frame is taking too long.
      if ((done & 15) === 0 && performance.now() - frameStart > SIM_BUDGET_MS) {
        break;
      }
    }

    carry = done < wanted ? 0 : carry - done;

    // One cheap state update and one render per FRAME, not per tick.
    updateTui(tui, match, managers);
    tui.render();

    await sleep(Math.max(0, FRAME_MS - (performance.now() - frameStart)));
  }

  return match;
}

async function simulateMatch() {
  const managerChoices = getManagerChoices(process.argv.slice(2));
  const tui = new MatchTUI();

  try {
    const neutralVenue = false;
    const Home = WESTPORT;
    const Away = BAYVIEW;
    const managers = createManagerSides(
      Home, Home.squadName!,
      Away, Away.squadName!,
      neutralVenue,
      undefined,
      managerChoices,
    );
    const homeTeam = managers.home.team;
    const awayTeam = managers.away.team;

    let match = MatchInitializationService.initialize(
      "test-match-001", 
      homeTeam,
      awayTeam,
      neutralVenue,
    );

    assert.equal(homeTeam.players.length, 11);
    assert.equal(awayTeam.players.length, 11);

    assert.equal(Object.keys(match.homeTeamState.playerStates).length, 11);
    assert.equal(Object.keys(match.awayTeamState.playerStates).length, 11);

    await runManagerDecisions(match, managers);

    match = engine.start(match, referee);
    assert.equal(match.status, "IN_PROGRESS");

    updateTui(tui, match, managers);
    tui.render();

    // FIRST HALF
    const lastCall = { minute: 0 };
    const lastSentOff = { count: 0 };
    match = await runHalf(match, 1, tui, managers, lastCall, lastSentOff);

    assert.equal(
      match.clock.minute,
      45 + match.clock.addedTimeSeconds / 60,
    );
    assert.equal(match.clock.half, 1);

    // HALF TIME
    match = engine.finishFirstHalf(match);
    assert.equal(match.status, "HALF_TIME");
    lastSentOff.count = countSentOff(match);
    await runManagerDecisions(match, managers);
    lastCall.minute = match.clock.minute;

    updateTui(tui, match, managers);
    tui.render();

    // SECOND HALF
    match = engine.startSecondHalf(match);
    lastCall.minute = match.clock.minute;

    assert.equal(match.status, "IN_PROGRESS");
    assert.equal(match.clock.half, 2);
    assert.equal(match.homeDirection, "RIGHT_TO_LEFT");
    assert.equal(match.awayDirection, "LEFT_TO_RIGHT");

    match = await runHalf(match, 2, tui, managers, lastCall, lastSentOff);

    assert.equal(
      match.clock.minute,
      90 + match.clock.addedTimeSeconds / 60,
    );
    assert.equal(match.clock.half, 2);

    // FULL TIME
    match = engine.finishMatch(match);
    assert.equal(match.status, "FINISHED");

    updateTui(tui, match, managers);
    tui.render();
  } catch (error) {
    tui.destroy();
    throw error;
  }
}

simulateMatch().catch((error: unknown) => {
  console.error("Match simulation failed:", error);
  process.exitCode = 1;
});