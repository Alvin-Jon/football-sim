import type { Team, TeamTactics } from "../../modules/football-simulation/types/team.types.js";
import type { FormationDefinition } from "../../modules/football-simulation/types/formation.types.js";
import {
  FORMATION_343, FORMATION_4231_CM, FORMATION_4231_DM,
  FORMATION_4123, FORMATION_442,
} from "../../modules/football-simulation/formations/index.js";
import { getSquad } from "../real_players/load-players.js";
import { pickStartingXI } from "../real_players/player-selection.js";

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