import type { Player } from "../../modules/football-simulation/types/player.types.js";
import type { Team } from "../../modules/football-simulation/types/team.types.js";

import { FORMATION_442_DIAMOND, FORMATION_442 } from "../../modules/football-simulation/formations/index.js";

import { PLAYERS } from "../players/players.js";

const NORTHBRIDGE_PLAYERS: Player[] = [
  PLAYERS.Marco_Bellini,
  PLAYERS.Rafael_Costa,
  PLAYERS.Andre_Kovac,
  PLAYERS.Viktor_Strand,
  PLAYERS.Tomas_Lindqvist,
  PLAYERS.Pitrarch,
  PLAYERS.Sam_Whitfield,
  PLAYERS.Diego_Martinez,
  PLAYERS.Elias_Berg,
  PLAYERS.Luca_Mancini,
  PLAYERS.Henry_Okafor,
];

const formation = FORMATION_442_DIAMOND;

const players: Player[] = NORTHBRIDGE_PLAYERS.map((player, index) => {
  const slot = formation.slots[index];

  if (!slot) {
    throw new Error(
      `No formation slot found for ${player.name} at index ${index}`,
    );
  }

  return {
    ...player,
    id: slot.id + "-" + player.id,
    position: slot.position,
  };
});

const setPieceTakerId = players.find(
  (player) => player.position === "AM",
)?.id;

if (!setPieceTakerId) {
  throw new Error("Northbridge FC has no attacking midfielder for set pieces");
}

export const NORTHBRIDGE: Team = {
  id: "NORTHBRIDGE",
  name: "Northbridge FC",
  formation,
  color: "#ffbf00",

    tactics: {
    style: "POSSESSION",          
    mentality: "ATTACKING",       
    formationFluidity: "RIGID",
    setPieceTakerId,
    cornerAttackersInBox: 6,      
    pressing: "MID_BLOCK",
    defensiveLine: "STANDARD",    
  },

  players,
};