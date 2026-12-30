import type { Player } from "../../modules/football-simulation/types/player.types.js";
import type { Team } from "../../modules/football-simulation/types/team.types.js";
import { FORMATION_433, FORMATION_343, FORMATION_4231_CM, FORMATION_4231_DM, FORMATION_4123, FORMATION_442, FORMATION_442_DIAMOND  } from "../../modules/football-simulation/formations/index.js";
import {PLAYERS} from "../players/players.js";
import { type PlayerAttributes } from "../../modules/football-simulation/types/player.types.js";


const BAYVIEW_PLAYERS: Player[] = [
    PLAYERS.Giddy_L,
    PLAYERS.Ramos,
    PLAYERS.Cuburasi,
    PLAYERS.Xavi,
    PLAYERS.Trent_A,
    PLAYERS.Bischhof,
    PLAYERS.Jason_Todd,
    PLAYERS.D_Wright,
    PLAYERS.Rapheal,
    PLAYERS.P_Coleman,
    PLAYERS.A_Esteban
]

const formation = FORMATION_433;

const debuff = (attributes: PlayerAttributes): PlayerAttributes => {
  const result = { ...attributes };

  for (const stat of Object.keys(result) as (keyof PlayerAttributes)[]) {
    if (stat === "fatigue") continue;
    if (result[stat] === undefined) continue;
    result[stat] -= 10;
    if(result[stat] < 1) result[stat] = 1 
  }

  return result;
};

const players: Player[] = BAYVIEW_PLAYERS.map((player, index) => {
  const slot = formation.slots[index];

  if (!slot) {
    throw new Error(
      `No formation slot found for ${player.name} at index ${index}`,
    );
  }

  return {
    ...player,
    id: slot.id + (Math.random()*2) + Math.random()*2,    
    position: slot.position,
    //attributes: debuff(player.attributes)
  };
});

const setPieceTakerId = players.find(
  (player) => player.position === "CM",
)?.id;
if (!setPieceTakerId) {
  throw new Error("Bayview Athletic has no central midfielder for set pieces");
}

export const BAYVIEW: Team = {
    id: "BAYVIEW",
    name: "Bayview Athletic",
    color: "white",
    formation,   
    tactics: {
      style: "DIRECT",
      mentality: "VERY_ATTACKING",
      formationFluidity: "FLUID",
      setPieceTakerId,
      cornerAttackersInBox: 6,
      pressing: "ALL_OVER_PITCH",
      defensiveLine: "HIGH",
    },
    players: players,
};