import { getSquad } from "../../db/real_players/load-players.js";
import {
  pickXI,
  score,
} from "../../db/teams/imported-teams.js";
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
  ManagerSeat,
  type Rate,
  type TacticsChange,
} from "./manager.service.js";
import {
  openingTactics,
  pickFormation,
  RuleManager,
} from "./rule-manager.js";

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

type Squad = ImportedPlayer & {
  naturalPosition?: PlayerPosition;
};

const rate: Rate<Squad> = (player, slot) =>
  score(
    {
      ...player,
      position: player.naturalPosition ?? player.position,
    },
    slot,
  );

function withPlan<T extends Team>(team: T, change: TacticsChange) {
  const tactics = { ...team.tactics, ...change };
  const plan = {
    style: tactics.style,
    mentality: tactics.mentality,
    pressing: TacticsService.getEffectivePressing(tactics),
    defensiveLine: TacticsService.getEffectiveDefensiveLine(tactics),
  };
  return { team: { ...team, tactics: { ...tactics, ...plan } }, plan };
}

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

function prepareTeam(team: Team, club: string) {
  const squad = getSquad(club);
  if (squad.length < 11) {
    throw new Error(`${club} needs at least 11 imported players`);
  }

  const selection = pickFormation(squad, FORMATIONS, pickXI, score);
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
      id: `${slot.id}_${player.id}`,
      position: slot.position,
      naturalPosition: player.position,
    };
  });
  const setPieceTaker = players
    .filter((player) => player.position !== "GK")
    .sort((a, b) => b.attributes.setPiece - a.attributes.setPiece)[0];
  if (!setPieceTaker) {
    throw new Error(`${club} has no outfield set-piece taker`);
  }

  const playerIds = new Set(players.map((player) => player.id));
  const tactics = {
    ...team.tactics,
    setPieceTakerId: setPieceTaker.id,
  };
  for (const key of [
    "penaltyTakerId",
    "freeKickTakerId",
    "cornerTakerId",
  ] as const) {
    if (tactics[key] !== undefined && !playerIds.has(tactics[key])) {
      tactics[key] = setPieceTaker.id;
    }
  }

  const bench = squad
    .filter((player) => !starters.has(String(player.id)))
    .sort((a, b) => b.overall - a.overall)
    .slice(0, 9)
    .map((player) => ({
      ...player,
      id: `BENCH_${player.id}`,
      naturalPosition: player.position,
    }));

  return {
    team: {
      ...team,
      formation: selection.formation,
      players,
      tactics,
    },
    bench,
    rating: selection.total / selection.xi.length,
  };
}

export function createManagerSides(
  homeTeam: Team,
  homeClub: string,
  awayTeam: Team,
  awayClub: string,
  neutralVenue = false,
) {
  const home = prepareTeam(homeTeam, homeClub);
  const away = prepareTeam(awayTeam, awayClub);
  const awayBench = neutralVenue
    ? away.bench
    : away.bench.map(applyAwayNerves);
  const homeStart = withPlan(
    home.team,
    openingTactics(home.rating, away.rating),
  );
  const awayStart = withPlan(
    away.team,
    openingTactics(away.rating, home.rating),
  );

  return {
    home: {
      team: homeStart.team,
      seat: new ManagerSeat("home", home.bench, FORMATIONS, rate),
      brain: new RuleManager(
        [...homeStart.team.players, ...home.bench],
        rate,
        homeStart.plan,
        homeStart.team.formation.name,
      ),
    },
    away: {
      team: awayStart.team,
      seat: new ManagerSeat("away", awayBench, FORMATIONS, rate),
      brain: new RuleManager(
        [...awayStart.team.players, ...awayBench],
        rate,
        awayStart.plan,
        awayStart.team.formation.name,
      ),
    },
  };
}
