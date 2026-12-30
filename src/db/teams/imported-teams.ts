import type { Team, TeamTactics } from "../../modules/football-simulation/types/team.types.js";
import type { FormationDefinition } from "../../modules/football-simulation/types/formation.types.js";
import {
  FORMATION_433, FORMATION_343, FORMATION_4231_CM, FORMATION_4231_DM,
  FORMATION_4123, FORMATION_442,
} from "../../modules/football-simulation/formations/index.js";
import { getSquad } from "../real_players/load-players.js";
import { pickStartingXI } from "../real_players/player-selection.js";

export {
  pickStartingXI as pickXI,
  scorePlayerForPosition as score,
} from "../real_players/player-selection.js";

interface ClubConfig {
  id: string;
  club: string; // exact club name in the CSV
  name: string;
  color: string;
  formation: FormationDefinition;
  tactics: Pick<
    TeamTactics,
    | "style"
    | "mentality"
    | "pressing"
    | "defensiveLine"
    | "cornerDelivery"
    | "cornerDefence"
    | "cornerCounterPlayers"
  >;
}

function createTeam({ id, club, name, color, formation, tactics }: ClubConfig): Team {
  const players = pickStartingXI(getSquad(club), formation).map((player, i) => {
    const slot = formation.slots[i]!;
    return { ...player, id: `${slot.id}_${player.id}`, position: slot.position };
  });

  const setPieceTaker = players
    .filter((p) => p.position !== "GK")
    .sort((a, b) => b.attributes.setPiece - a.attributes.setPiece)[0]!;

  return {
    id,
    name,
    squadName: club,
    color,
    formation,
    tactics: {
      ...tactics,
      formationFluidity: "FLUID",
      setPieceTakerId: setPieceTaker.id,
      cornerAttackersInBox: 6,
    },
    players,
  };
}

export const REAL_MADRID = createTeam({ id: "REAL_MADRID", club: "Real Madrid", name: "Real Madrid", color: "white", formation: FORMATION_433,
  tactics: { style: "COUNTER_ATTACKING", mentality: "ATTACKING", pressing: "MID_BLOCK", defensiveLine: "STANDARD", cornerDelivery: "FAR_POST", cornerDefence: "MIXED", cornerCounterPlayers: 2 } });
export const BARCELONA = createTeam({ id: "BARCELONA", club: "FC Barcelona", name: "Barcelona", color: "blue", formation: FORMATION_4231_CM,
  tactics: { style: "TIKI_TAKA", mentality: "VERY_ATTACKING", pressing: "ALL_OVER_PITCH", defensiveLine: "VERY_HIGH", cornerDelivery: "SHORT" } });
export const MANCHESTER_UNITED = createTeam({ id: "MANCHESTER_UNITED", club: "Manchester United", name: "Manchester United", color: "red", formation: FORMATION_343,
  tactics: { style: "DIRECT", mentality: "BALANCED", pressing: "MID_BLOCK", defensiveLine: "STANDARD" } });
export const LIVERPOOL = createTeam({ id: "LIVERPOOL", club: "Liverpool", name: "Liverpool", color: "red", formation: FORMATION_4123,
  tactics: { style: "GEGENPRESS", mentality: "ATTACKING", pressing: "ALL_OVER_PITCH", defensiveLine: "HIGH" } });
export const CHELSEA = createTeam({ id: "CHELSEA", club: "Chelsea", name: "Chelsea", color: "blue", formation: FORMATION_4231_DM,
  tactics: { style: "POSSESSION", mentality: "BALANCED", pressing: "MID_BLOCK", defensiveLine: "HIGH" } });
export const ARSENAL = createTeam({ id: "ARSENAL", club: "Arsenal", name: "Arsenal", color: "red", formation: FORMATION_442,
  tactics: { style: "WING_PLAY", mentality: "VERY_DEFENSIVE", pressing: "ALL_OVER_PITCH", defensiveLine: "VERY_DEEP", cornerDefence: "ZONAL" } });

export const BAYERN = createTeam({ id: "BAYERN", club: "FC Bayern München", name: "Bayern Munich", color: "red", formation: FORMATION_4231_CM,
  tactics: { style: "GEGENPRESS", mentality: "VERY_ATTACKING", pressing: "ALL_OVER_PITCH", defensiveLine: "VERY_HIGH" } });
export const MANCHESTER_CITY = createTeam({ id: "MANCHESTER_CITY", club: "Manchester City", name: "Manchester City", color: "skyblue", formation: FORMATION_4123,
  tactics: { style: "POSSESSION", mentality: "ATTACKING", pressing: "ALL_OVER_PITCH", defensiveLine: "HIGH" } });
export const PSG = createTeam({ id: "PSG", club: "Paris Saint-Germain", name: "Paris Saint-Germain", color: "navy", formation: FORMATION_433,
  tactics: { style: "POSSESSION", mentality: "VERY_ATTACKING", pressing: "ALL_OVER_PITCH", defensiveLine: "HIGH" } });

export const CLUB_TEAMS: Team[] = [REAL_MADRID, BARCELONA, MANCHESTER_UNITED, LIVERPOOL, CHELSEA, ARSENAL, BAYERN, MANCHESTER_CITY, PSG];