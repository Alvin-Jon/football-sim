import type { Team, TeamTactics } from "../../modules/football-simulation/types/team.types.js";
import type { PlayerPosition } from "../../modules/football-simulation/types/player.types.js";
import type { FormationDefinition } from "../../modules/football-simulation/types/formation.types.js";
import {
  FORMATION_343, FORMATION_4231_CM, FORMATION_4231_DM,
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

/** Rating of a player in a slot, or null if he can't play there */
function score(player: ImportedPlayer, slot: PlayerPosition): number | null {
  if (player.position === slot) return player.overall;
  if (player.secondaryPositions.includes(slot)) return player.overall - 2;
  const penalty = COVER[slot][player.position];
  return penalty === undefined ? null : player.overall - penalty;
}


function pickXI(squad: ImportedPlayer[], formation: FormationDefinition): ImportedPlayer[] {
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
  // Every tactic except the set piece taker, which is picked from the XI
  tactics: Required<Omit<
    TeamTactics,
    | "setPieceTakerId"
    | "penaltyTakerId"
    | "freeKickTakerId"
    | "cornerTakerId"
    | "cornerDelivery"
    | "cornerDefence"
    | "cornerCounterPlayers"
  >> &
    Pick<TeamTactics,
      "cornerDelivery" | "cornerDefence" | "cornerCounterPlayers"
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
    tactics: { ...tactics, setPieceTakerId: setPieceTaker.id },
    players,
  };
}

export const ARSENAL = createTeam({
  id: "ARSENAL",
  club: "Arsenal",
  name: "Arsenal",
  color: "red",
  formation: FORMATION_4123,
  tactics: {
    style: "POSSESSION",
    mentality: "ATTACKING",
    formationFluidity: "FLUID",
    pressing: "ALL_OVER_PITCH",
    defensiveLine: "HIGH",
    offsideTrap: true,
    cornerAttackersInBox: 7,
    cornerDefence: "ZONAL",
  },
});

export const ASTON_VILLA = createTeam({
  id: "ASTON_VILLA",
  club: "Aston Villa",
  name: "Aston Villa",
  color: "claret",
  formation: FORMATION_4231_DM,
  tactics: {
    style: "POSSESSION",
    mentality: "BALANCED",
    formationFluidity: "FLUID",
    pressing: "MID_BLOCK",
    defensiveLine: "VERY_HIGH",
    offsideTrap: true,
    cornerAttackersInBox: 5,
  },
});

export const BOURNEMOUTH = createTeam({
  id: "BOURNEMOUTH",
  club: "AFC Bournemouth",
  name: "Bournemouth",
  color: "red",
  formation: FORMATION_4231_CM,
  tactics: {
    style: "GEGENPRESS",
    mentality: "ATTACKING",
    formationFluidity: "FLUID",
    pressing: "ALL_OVER_PITCH",
    defensiveLine: "HIGH",
    offsideTrap: false,
    cornerAttackersInBox: 5,
  },
});

export const BRENTFORD = createTeam({
  id: "BRENTFORD",
  club: "Brentford",
  name: "Brentford",
  color: "red",
  formation: FORMATION_4231_DM,
  tactics: {
    style: "DIRECT",
    mentality: "BALANCED",
    formationFluidity: "FLUID",
    pressing: "MID_BLOCK",
    defensiveLine: "STANDARD",
    offsideTrap: false,
    cornerAttackersInBox: 7,
  },
});

export const BRIGHTON = createTeam({
  id: "BRIGHTON",
  club: "Brighton & Hove Albion",
  name: "Brighton",
  color: "blue",
  formation: FORMATION_4231_CM,
  tactics: {
    style: "POSSESSION",
    mentality: "ATTACKING",
    formationFluidity: "FLUID",
    pressing: "ALL_OVER_PITCH",
    defensiveLine: "HIGH",
    offsideTrap: true,
    cornerAttackersInBox: 5,
  },
});

export const BURNLEY = createTeam({
  id: "BURNLEY",
  club: "Burnley",
  name: "Burnley",
  color: "claret",
  formation: FORMATION_4231_DM,
  tactics: {
    style: "COUNTER_ATTACKING",
    mentality: "DEFENSIVE",
    formationFluidity: "FLUID",
    pressing: "OWN_HALF",
    defensiveLine: "DEEP",
    offsideTrap: false,
    cornerAttackersInBox: 5,
  },
});

export const CHELSEA = createTeam({
  id: "CHELSEA",
  club: "Chelsea",
  name: "Chelsea",
  color: "blue",
  formation: FORMATION_4231_DM,
  tactics: {
    style: "POSSESSION",
    mentality: "ATTACKING",
    formationFluidity: "FLUID",
    pressing: "ALL_OVER_PITCH",
    defensiveLine: "HIGH",
    offsideTrap: true,
    cornerAttackersInBox: 5,
  },
});

export const CRYSTAL_PALACE = createTeam({
  id: "CRYSTAL_PALACE",
  club: "Crystal Palace",
  name: "Crystal Palace",
  color: "blue",
  formation: FORMATION_343,
  tactics: {
    style: "COUNTER_ATTACKING",
    mentality: "BALANCED",
    formationFluidity: "FLUID",
    pressing: "MID_BLOCK",
    defensiveLine: "STANDARD",
    offsideTrap: false,
    cornerAttackersInBox: 6,
  },
});

export const EVERTON = createTeam({
  id: "EVERTON",
  club: "Everton",
  name: "Everton",
  color: "blue",
  formation: FORMATION_4231_DM,
  tactics: {
    style: "DIRECT",
    mentality: "DEFENSIVE",
    formationFluidity: "FLUID",
    pressing: "MID_BLOCK",
    defensiveLine: "DEEP",
    offsideTrap: false,
    cornerAttackersInBox: 6,
  },
});

export const FULHAM = createTeam({
  id: "FULHAM",
  club: "Fulham FC",
  name: "Fulham",
  color: "white",
  formation: FORMATION_4231_CM,
  tactics: {
    style: "WING_PLAY",
    mentality: "BALANCED",
    formationFluidity: "FLUID",
    pressing: "MID_BLOCK",
    defensiveLine: "STANDARD",
    offsideTrap: false,
    cornerAttackersInBox: 5,
  },
});

export const LEEDS_UNITED = createTeam({
  id: "LEEDS_UNITED",
  club: "Leeds United",
  name: "Leeds United",
  color: "white",
  formation: FORMATION_343,
  tactics: {
    style: "DIRECT",
    mentality: "BALANCED",
    formationFluidity: "FLUID",
    pressing: "MID_BLOCK",
    defensiveLine: "STANDARD",
    offsideTrap: false,
    cornerAttackersInBox: 6,
  },
});

export const LIVERPOOL = createTeam({
  id: "LIVERPOOL",
  club: "Liverpool",
  name: "Liverpool",
  color: "red",
  formation: FORMATION_4231_CM,
  tactics: {
    style: "POSSESSION",
    mentality: "ATTACKING",
    formationFluidity: "FLUID",
    pressing: "ALL_OVER_PITCH",
    defensiveLine: "HIGH",
    offsideTrap: true,
    cornerAttackersInBox: 5,
  },
});

export const MANCHESTER_CITY = createTeam({
  id: "MANCHESTER_CITY",
  club: "Manchester City",
  name: "Manchester City",
  color: "skyblue",
  formation: FORMATION_4123,
  tactics: {
    style: "POSSESSION",
    mentality: "VERY_ATTACKING",
    formationFluidity: "FLUID",
    pressing: "ALL_OVER_PITCH",
    defensiveLine: "HIGH",
    offsideTrap: true,
    cornerAttackersInBox: 5,
  },
});

export const MANCHESTER_UNITED = createTeam({
  id: "MANCHESTER_UNITED",
  club: "Manchester United",
  name: "Manchester United",
  color: "red",
  formation: FORMATION_4231_CM,
  tactics: {
    style: "COUNTER_ATTACKING",
    mentality: "ATTACKING",
    formationFluidity: "FLUID",
    pressing: "MID_BLOCK",
    defensiveLine: "STANDARD",
    offsideTrap: false,
    cornerAttackersInBox: 6,
  },
});

export const NEWCASTLE_UNITED = createTeam({
  id: "NEWCASTLE_UNITED",
  club: "Newcastle United",
  name: "Newcastle United",
  color: "black",
  formation: FORMATION_4123,
  tactics: {
    style: "GEGENPRESS",
    mentality: "ATTACKING",
    formationFluidity: "FLUID",
    pressing: "ALL_OVER_PITCH",
    defensiveLine: "HIGH",
    offsideTrap: false,
    cornerAttackersInBox: 6,
  },
});

export const NOTTINGHAM_FOREST = createTeam({
  id: "NOTTINGHAM_FOREST",
  club: "Nottingham Forest",
  name: "Nottingham Forest",
  color: "red",
  formation: FORMATION_4231_DM,
  tactics: {
    style: "COUNTER_ATTACKING",
    mentality: "BALANCED",
    formationFluidity: "FLUID",
    pressing: "MID_BLOCK",
    defensiveLine: "DEEP",
    offsideTrap: false,
    cornerAttackersInBox: 5,
  },
});

export const SUNDERLAND = createTeam({
  id: "SUNDERLAND",
  club: "Sunderland",
  name: "Sunderland",
  color: "red",
  formation: FORMATION_4231_DM,
  tactics: {
    style: "COUNTER_ATTACKING",
    mentality: "BALANCED",
    formationFluidity: "FLUID",
    pressing: "MID_BLOCK",
    defensiveLine: "DEEP",
    offsideTrap: false,
    cornerAttackersInBox: 5,
  },
});

export const TOTTENHAM = createTeam({
  id: "TOTTENHAM",
  club: "Tottenham Hotspur",
  name: "Tottenham Hotspur",
  color: "white",
  formation: FORMATION_4231_CM,
  tactics: {
    style: "POSSESSION",
    mentality: "ATTACKING",
    formationFluidity: "FLUID",
    pressing: "ALL_OVER_PITCH",
    defensiveLine: "HIGH",
    offsideTrap: true,
    cornerAttackersInBox: 5,
  },
});

export const WEST_HAM = createTeam({
  id: "WEST_HAM",
  club: "West Ham United",
  name: "West Ham United",
  color: "claret",
  formation: FORMATION_442,
  tactics: {
    style: "DIRECT",
    mentality: "BALANCED",
    formationFluidity: "FLUID",
    pressing: "MID_BLOCK",
    defensiveLine: "DEEP",
    offsideTrap: false,
    cornerAttackersInBox: 6,
  },
});

export const WOLVES = createTeam({
  id: "WOLVES",
  club: "Wolverhampton Wanderers",
  name: "Wolves",
  color: "gold",
  formation: FORMATION_343,
  tactics: {
    style: "COUNTER_ATTACKING",
    mentality: "DEFENSIVE",
    formationFluidity: "FLUID",
    pressing: "OWN_HALF",
    defensiveLine: "DEEP",
    offsideTrap: false,
    cornerAttackersInBox: 5,
  },
});

export const CLUB_TEAMS: Team[] = [
  ARSENAL,
  ASTON_VILLA,
  BOURNEMOUTH,
  BRENTFORD,
  BRIGHTON,
  BURNLEY,
  CHELSEA,
  CRYSTAL_PALACE,
  EVERTON,
  FULHAM,
  LEEDS_UNITED,
  LIVERPOOL,
  MANCHESTER_CITY,
  MANCHESTER_UNITED,
  NEWCASTLE_UNITED,
  NOTTINGHAM_FOREST,
  SUNDERLAND,
  TOTTENHAM,
  WEST_HAM,
  WOLVES,
];