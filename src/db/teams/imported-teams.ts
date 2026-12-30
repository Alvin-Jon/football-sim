import type { Team, TeamTactics } from "../../modules/football-simulation/types/team.types.js";
import type { PlayerPosition } from "../../modules/football-simulation/types/player.types.js";
import type { FormationDefinition } from "../../modules/football-simulation/types/formation.types.js";
import {
  FORMATION_433, FORMATION_343, FORMATION_4231_CM, FORMATION_4231_DM,
  FORMATION_4123, FORMATION_442,
} from "../../modules/football-simulation/formations/index.js";
import { getSquad } from "../real_players/load-players.js";
import type { ImportedPlayer } from "../real_players/import-players.js";


const COVER: Record<PlayerPosition, Partial<Record<PlayerPosition, number>>> = {
  GK: {},
  CB: { DM: 8, RB: 8, LB: 8 },
  LB: { RB: 6, LAM: 8, CB: 10 },
  RB: { LB: 6, RAM: 8, CB: 10 },
  DM: { CM: 4, CB: 8 },
  CM: { DM: 4, AM: 4, LAM: 10, RAM: 10 },
  AM: { CM: 4, LAM: 6, RAM: 6, LW: 8, RW: 8, ST: 10 },
  LAM: { LW: 2, RAM: 5, AM: 6, RW: 7, CM: 10, LB: 10 },   
  RAM: { RW: 2, LAM: 5, AM: 6, LW: 7, CM: 10, RB: 10 },
  LW: { LAM: 2, RW: 4, RAM: 7, AM: 8, ST: 8 },
  RW: { RAM: 2, LW: 4, LAM: 7, AM: 8, ST: 8 },
  ST: { AM: 8, LW: 8, RW: 8 },
};

/* Rating of a player in a slot, or null if he can't play there */
export function score(player: ImportedPlayer, slot: PlayerPosition): number | null {
  if (player.position === slot) return player.overall;
  if (player.secondaryPositions.includes(slot)) return player.overall - 2;
  const penalty = COVER[slot][player.position];
  return penalty === undefined ? null : player.overall - penalty;
}


export function pickXI(
  squad: ImportedPlayer[],
  formation: FormationDefinition,
): ImportedPlayer[] {
  // key = bitmask of filled slots
  let best = new Map<number, { total: number; picks: ImportedPlayer[] }>([
    [0, { total: 0, picks: [] }],
  ]);

  for (const player of squad) {
    const next = new Map(best);
    for (const [mask, lineup] of best) {
      formation.slots.forEach((slot, i) => {
        if (mask & (1 << i)) return;
        const value = score(player, slot.position);
        if (value === null) return;
        const filled = mask | (1 << i);
        const total = lineup.total + value;
        if (total > (next.get(filled)?.total ?? -1)) {
          const picks = [...lineup.picks];
          picks[i] = player;
          next.set(filled, { total, picks });
        }
      });
    }
    best = next;
  }

  const full = best.get((1 << formation.slots.length) - 1);
  if (!full) throw new Error(`Can't fill every slot of ${formation.name}`);
  return full.picks;
}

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
  const players = pickXI(getSquad(club), formation).map((player, i) => {
    const slot = formation.slots[i]!;
    return { ...player, id: `${slot.id}_${player.id}`, position: slot.position };
  });

  const setPieceTaker = players
    .filter((p) => p.position !== "GK")
    .sort((a, b) => b.attributes.setPiece - a.attributes.setPiece)[0]!;

  return {
    id,
    name,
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