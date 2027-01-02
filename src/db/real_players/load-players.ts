import { readFileSync } from "node:fs";
import type {Player as ImportedPlayer} from "../../modules/football-simulation/types/player.types.js";

const file = new URL("./players.json", import.meta.url);
const file2 = new URL("./customPlayers.json", import.meta.url);

export const players: ImportedPlayer[] = JSON.parse(readFileSync(file, "utf8"));
export const customPlayers: ImportedPlayer[] = JSON.parse(readFileSync(file2, "utf8"));

/** All players at a club, best first */
export function getSquad(club: string): ImportedPlayer[] {
  return [...players, ...customPlayers]
    .filter((p) => p.club === club)
    .sort((a, b) => b.overall - a.overall);
}