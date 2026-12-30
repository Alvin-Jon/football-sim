import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const playersPath = resolve("src/db/real_players/players.json");
const parsed: unknown = JSON.parse(readFileSync(playersPath, "utf8"));
if (!Array.isArray(parsed)) {
  throw new Error("Imported player data must be a JSON array");
}

for (const [index, player] of parsed.entries()) {
  if (!isRecord(player) || !isRecord(player.attributes)) {
    throw new Error(`Invalid player attributes at record ${index}`);
  }
  player.attributes.condition = 100;
  player.attributes.fatigue = 0;
}

writeFileSync(playersPath, JSON.stringify(parsed));
console.log(`Reset condition and fatigue for ${parsed.length} players in ${playersPath}`);
