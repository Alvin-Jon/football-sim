import assert from "node:assert/strict";
import test from "node:test";
import { createRoundRobinMatchdays } from "./round-robin-schedule.js";

const fixedRandom = () => 0.5;

test("one-leg schedules place each team once per matchday and pair everyone", () => {
  const teams = ["A", "B", "C", "D", "E"];
  const matchdays = createRoundRobinMatchdays(teams, 1, fixedRandom);
  const pairCounts = new Map<string, number>();

  assert.equal(matchdays.length, teams.length);
  for (const matchday of matchdays) {
    const participants = matchday.flatMap(({ home, away }) => [home, away]);
    assert.equal(new Set(participants).size, participants.length);
    assert.equal(
      participants.length,
      teams.length % 2 === 0 ? teams.length : teams.length - 1,
    );
    for (const { home, away } of matchday) {
      const key = [home, away].sort().join("-");
      pairCounts.set(key, (pairCounts.get(key) ?? 0) + 1);
    }
  }

  assert.equal(pairCounts.size, teams.length * (teams.length - 1) / 2);
  assert.ok([...pairCounts.values()].every((count) => count === 1));
});

test("two-leg schedules reverse each pairing's home and away fixtures", () => {
  const teams = ["A", "B", "C", "D"];
  const matchdays = createRoundRobinMatchdays(teams, 2, fixedRandom);
  const homeAwayCounts = new Map<string, Set<string>>();

  assert.equal(matchdays.length, (teams.length - 1) * 2);
  for (const matchday of matchdays) {
    for (const { home, away } of matchday) {
      const key = [home, away].sort().join("-");
      const directions = homeAwayCounts.get(key) ?? new Set<string>();
      directions.add(`${home}-${away}`);
      homeAwayCounts.set(key, directions);
    }
  }

  assert.equal(homeAwayCounts.size, teams.length * (teams.length - 1) / 2);
  assert.ok([...homeAwayCounts.values()].every((directions) => directions.size === 2));
});
