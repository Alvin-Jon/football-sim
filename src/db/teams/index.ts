import type { Team } from "../../modules/football-simulation/types/team.types.js";
import { EXTRA_TEAMS } from "./generated-teams.js";
import { MANCHESTER_UNITED, BARCELONA, LIVERPOOL, REAL_MADRID, CHELSEA, ARSENAL, MANCHESTER_CITY, BAYERN, PSG } from "./imported-teams.js";


export * from "./generated-teams.js";
export * from "./imported-teams.js";
export * from "./custom-teams.js";

export const COMPETITION_TEAMS: Team[] = [
  MANCHESTER_UNITED,
  BARCELONA,
  LIVERPOOL,
  REAL_MADRID,
  CHELSEA,
  ARSENAL,
  MANCHESTER_CITY,
  BAYERN,
  PSG,
  ...EXTRA_TEAMS,
];