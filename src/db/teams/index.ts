import type { Team } from "../../modules/football-simulation/types/team.types.js";
import { BAYVIEW } from "./bayview.js";
import { MANFIELD } from "./manfield.js";
import { VALENCIA } from "./valencia.js";
import { NORTHBRIDGE } from "./northbridge.js";
import { EXTRA_TEAMS } from "./generated-teams.js";

export * from "./bayview.js";
export * from "./manfield.js";
export * from "./valencia.js";
export * from "./northbridge.js";
export * from "./generated-teams.js";

export const COMPETITION_TEAMS: Team[] = [
  BAYVIEW,
  MANFIELD,
  VALENCIA,
  NORTHBRIDGE,
  ...EXTRA_TEAMS,
];