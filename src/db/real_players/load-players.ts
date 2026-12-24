import { readFileSync } from "node:fs";
import type { ImportedPlayer } from "./import-players.js";

const file = new URL("./players.json", import.meta.url);
export const players: ImportedPlayer[] = JSON.parse(readFileSync(file, "utf8"));

/** All players at a club, best first */
export function getSquad(club: string): ImportedPlayer[] {
  return players
    .filter((p) => p.club === club)
    .sort((a, b) => b.overall - a.overall);
}