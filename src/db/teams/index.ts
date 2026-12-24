import type { Team } from "../../modules/football-simulation/types/team.types.js";
import { BAYVIEW } from "./bayview.js";
import { MANFIELD } from "./manfield.js";
import { VALENCIA } from "./valencia.js";
import { NORTHBRIDGE } from "./northbridge.js";
import { EXTRA_TEAMS } from "./generated-teams.js";
import { MANCHESTER_UNITED, BARCELONA, LIVERPOOL, REAL_MADRID, CHELSEA, ARSENAL, MANCHESTER_CITY, BAYERN, PSG } from "./imported-teams.js";

export * from "./bayview.js";
export * from "./manfield.js";
export * from "./valencia.js";
export * from "./northbridge.js";
export * from "./generated-teams.js";
export * from "./imported-teams.js"

export const COMPETITION_TEAMS: Team[] = [
  BAYVIEW,
  MANFIELD,
  VALENCIA,
  NORTHBRIDGE,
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