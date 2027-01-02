import type { Team, TeamTactics } from "../../modules/football-simulation/types/team.types.js";
import type { FormationDefinition } from "../../modules/football-simulation/types/formation.types.js";
import {
  FORMATION_433, FORMATION_343, FORMATION_4231_CM, FORMATION_4231_DM,
  FORMATION_4123, FORMATION_442,
  FORMATION_442_DIAMOND,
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

export const BAYVIEW = createTeam({ id: "Bayview", club: "Bayview", name: "Bayview Athletic", color: "white", formation: FORMATION_433,
  tactics: { style: "COUNTER_ATTACKING", mentality: "ATTACKING", pressing: "MID_BLOCK", defensiveLine: "STANDARD", cornerDelivery: "FAR_POST", cornerDefence: "MIXED", cornerCounterPlayers: 2 } });
export const WESTPORT = createTeam({ id: "Westport", club: "Westport Athletic", name: "Westport Athletic", color: "blue", formation: FORMATION_343,
  tactics: { style: "WING_PLAY", mentality: "ATTACKING", pressing: "MID_BLOCK", defensiveLine: "HIGH" } });
export const MANFIELD = createTeam({ id: "Manfield", club: "Manfield", name: "Manfield United", color: "red", formation: FORMATION_4231_DM,
  tactics: { style: "DIRECT", mentality: "BALANCED", pressing: "MID_BLOCK", defensiveLine: "HIGH" } });
export const NORTHBRIDGE = createTeam({ id: "Northbridge", club: "Northbridge", name: "Northbridge FC", color: "orange", formation: FORMATION_442_DIAMOND,
  tactics: { style: "GEGENPRESS", mentality: "ATTACKING", pressing: "ALL_OVER_PITCH", defensiveLine: "HIGH" } });

