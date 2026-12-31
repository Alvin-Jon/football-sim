import { getSquad } from "../../db/real_players/load-players.js";
import { score } from "../../db/teams/imported-teams.js";
import type { ImportedPlayer } from "../../db/real_players/import-players.js";
import {
  FORMATION_343,
  FORMATION_4123,
  FORMATION_4231_CM,
  FORMATION_4231_DM,
  FORMATION_433,
  FORMATION_442,
  FORMATION_442_DIAMOND,
} from "../football-simulation/formations/index.js";
import type { FormationDefinition } from "../football-simulation/types/formation.types.js";
import type { PlayerPosition } from "../football-simulation/types/player.types.js";
import type { Team } from "../football-simulation/types/team.types.js";
import { TacticsService } from "../football-simulation/services/tactics.service.js";
import {
  AIManager,
  type AskModel,
} from "./controllers/ai-manager.js";
import {
  openingPlan,
  PROFILES,
  selectTeam,
  type ManagerProfile,
  type Plan,
} from "./controllers/manager-profile.js";
import { ManagerSeat, type Rate } from "./manager.service.js";
import { RuleManager } from "./rule-manager.js";

const FORMATIONS: FormationDefinition[] = [
  FORMATION_343,
  FORMATION_4123,
  FORMATION_4231_CM,
  FORMATION_4231_DM,
  FORMATION_433,
  FORMATION_442,
  FORMATION_442_DIAMOND,
];

const AWAY_NERVES = 0.9;

type Squad = ImportedPlayer & { naturalPosition?: PlayerPosition };

export interface ManagerChoice {
  profile: ManagerProfile;
  ask?: AskModel;
}

const rate: Rate<Squad> = (player, slot) =>
  score(
    { ...player, position: player.naturalPosition ?? player.position },
    slot,
  );

function applyAwayNerves(player: Squad): Squad {
  return {
    ...player,
    attributes: {
      ...player.attributes,
      composure: player.attributes.composure * AWAY_NERVES,
      decisions: player.attributes.decisions * AWAY_NERVES,
      concentration: player.attributes.concentration * AWAY_NERVES,
    },
  };
}

function prepareTeam(
  team: Team,
  club: string,
  profile: ManagerProfile,
  squad: ImportedPlayer[] = getSquad(club),
) {
  if (squad.length < 11) {
    throw new Error(`${club} needs at least 11 imported players`);
  }

  const selection = selectTeam(squad, FORMATIONS, profile, rate);
  const starters = new Set(selection.xi.map((player) => String(player.id)));
  const players = selection.xi.map((player, index) => {
    const slot = selection.formation.slots[index];
    if (!slot) {
      throw new Error(
        `Missing ${selection.formation.name} slot at index ${index}`,
      );
    }
    return {
      ...player,
      position: slot.position,
      naturalPosition: player.position,
    };
  });

  const taker = players
    .filter((player) => player.position !== "GK")
    .sort((a, b) => b.attributes.setPiece - a.attributes.setPiece)[0];
  if (!taker) {
    throw new Error(`${club} has no outfield set-piece taker`);
  }

  const ids = new Set(players.map((player) => player.id));
  const tactics = { ...team.tactics, setPieceTakerId: taker.id };
  for (const key of [
    "penaltyTakerId",
    "freeKickTakerId",
    "cornerTakerId",
  ] as const) {
    if (tactics[key] !== undefined && !ids.has(tactics[key])) {
      tactics[key] = taker.id;
    }
  }

  const bench = squad
    .filter((player) => !starters.has(String(player.id)))
    .sort((a, b) => b.overall - a.overall)
    .slice(0, 9)
    .map((player) => ({ ...player, naturalPosition: player.position }));

  return {
    team: { ...team, formation: selection.formation, players, tactics },
    bench,
    rating: selection.total / selection.xi.length,
  };
}

function createSide(
  side: "home" | "away",
  prepared: ReturnType<typeof prepareTeam>,
  bench: Squad[],
  gap: number,
  { profile, ask }: ManagerChoice,
) {
  const tactics = prepared.team.tactics;
  const clubPlan: Plan = {
    style: tactics.style,
    mentality: tactics.mentality,
    pressing: TacticsService.getEffectivePressing(tactics),
    defensiveLine: TacticsService.getEffectiveDefensiveLine(tactics),
    ...(tactics.offsideTrap === undefined
      ? {}
      : { offsideTrap: tactics.offsideTrap }),
  };
  const plan = openingPlan(profile, clubPlan, gap);
  const team = { ...prepared.team, tactics: { ...tactics, ...plan } };
  const rules = new RuleManager(profile, plan, team.formation.name, team.name);

  return {
    team,
    seat: new ManagerSeat(side, bench, FORMATIONS, rate),
    brain: ask ? new AIManager(profile, ask, rules) : rules,
  };
}

export function createManagerSides(
  homeTeam: Team,
  homeClub: string,
  awayTeam: Team,
  awayClub: string,
  neutralVenue = false,
  squads?: { home: ImportedPlayer[]; away: ImportedPlayer[] },
  managers: { home: ManagerChoice; away: ManagerChoice } = {
    home: { profile: PROFILES.pragmatist },
    away: { profile: PROFILES.pragmatist },
  },
) {
  const home = prepareTeam(
    homeTeam,
    homeClub,
    managers.home.profile,
    squads?.home,
  );
  const away = prepareTeam(
    awayTeam,
    awayClub,
    managers.away.profile,
    squads?.away,
  );
  const awayBench = neutralVenue ? away.bench : away.bench.map(applyAwayNerves);
  const gap = home.rating - away.rating;

  return {
    home: createSide("home", home, home.bench, gap, managers.home),
    away: createSide("away", away, awayBench, -gap, managers.away),
  };
}
