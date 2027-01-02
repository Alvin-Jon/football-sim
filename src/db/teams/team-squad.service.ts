import type { Player } from "../../modules/football-simulation/types/player.types.js";
import type { Team, TeamTactics } from "../../modules/football-simulation/types/team.types.js";
import { getSquad } from "../real_players/load-players.js";
import type { Player as ImportedPlayer } from "../../modules/football-simulation/types/player.types.js";
import { pickStartingXI } from "../real_players/player-selection.js";

export type TeamRoster =
  | { teamId: string; kind: "full"; players: ImportedPlayer[] }
  | { teamId: string; kind: "fixed"; players: Player[] };

export function loadTeamRoster(team: Team): TeamRoster {
  if (!team.squadName) {
    return { teamId: team.id, kind: "fixed", players: team.players };
  }

  const players = getSquad(team.squadName);
  if (players.length < team.formation.slots.length) {
    throw new Error(
      `${team.squadName} has too few players to fill ${team.formation.name}`,
    );
  }
  return { teamId: team.id, kind: "full", players };
}

export function selectMatchTeam(team: Team, roster: TeamRoster): Team {
  if (roster.teamId !== team.id) {
    throw new Error(`Roster ${roster.teamId} does not belong to ${team.id}`);
  }
  if (roster.kind === "fixed") return team;

  const players = pickStartingXI(roster.players, team.formation).map(
    (player, index) => {
      const slot = team.formation.slots[index];
      if (!slot) {
        throw new Error(`Missing ${team.formation.name} slot ${index}`);
      }
      return { ...player, position: slot.position };
    },
  );
  const setPieceTaker = players
    .filter((player) => player.position !== "GK")
    .sort((a, b) => b.attributes.setPiece - a.attributes.setPiece)[0];
  if (!setPieceTaker) {
    throw new Error(`${team.name} has no eligible set-piece taker`);
  }

  const selectedIds = new Set(players.map((player) => player.id));
  const keepOrReplaceTaker = (takerId: string | undefined) =>
    takerId && selectedIds.has(takerId) ? takerId : setPieceTaker.id;
  const tactics: TeamTactics = {
    ...team.tactics,
    setPieceTakerId: keepOrReplaceTaker(team.tactics.setPieceTakerId)!,
  };
  for (const key of [
    "penaltyTakerId",
    "freeKickTakerId",
    "cornerTakerId",
  ] as const) {
    if (team.tactics[key] !== undefined) {
      tactics[key] = keepOrReplaceTaker(team.tactics[key]);
    }
  }

  return { ...team, players, tactics };
}
