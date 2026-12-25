// Usage: node apply-defense-fixes.mjs path/to/match-action.service.ts
// Writes a .bak copy first. Changes nothing unless every edit matches once.
import { readFileSync, writeFileSync, copyFileSync } from "node:fs";

const file = process.argv[2];
if (!file) throw new Error("Pass the path to match-action.service.ts");

let source = readFileSync(file, "utf8");
if (source.includes("isShotLive")) throw new Error("Fixes already applied.");
const eol = source.includes("\r\n") ? "\r\n" : "\n";
source = source.replace(/\r\n/g, "\n");
const failed = [];

// Matches the anchor regardless of indentation and line breaks.
function edit(name, anchor, build) {
  const pattern = anchor
    .trim()
    .split(/\s+/)
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("\\s*");
  const matches = [...source.matchAll(new RegExp(pattern, "g"))];
  if (matches.length !== 1) {
    failed.push(`${name} (found ${matches.length})`);
    return;
  }
  const { index } = matches[0];
  const old = matches[0][0];
  source = source.slice(0, index) + build(old) + source.slice(index + old.length);
}

edit("tackle cooldown", "TACKLE_COOLDOWN_TICKS = 1010;",
  () => "TACKLE_COOLDOWN_TICKS = 120;");

edit("unused contest interval",
  "private static readonly CONTEST_INTERVAL_TICKS = 8;", () => "");

edit("one contest per pass", `
    const key = \`\${match.id}:\${playerId}\`;
    const last = this.contestTicks.get(key);
    if (
      last !== undefined &&
      match.tick - last < MatchActionService.CONTEST_INTERVAL_TICKS
    ) {
      return false;
    }
    this.contestTicks.set(key, match.tick);
    return true;
`, () => `// A loose or slow ball can be fought for freely.
    const speed = Math.hypot(match.ball.velocity.x, match.ball.velocity.y);
    if (speed < 5 || pending.miscontrolledPlayerIds.size > 0) return true;
    // Don't use up the attempt while the ball is over the player's head.
    if (match.ball.height > INTERCEPTION_CONSTANTS.MAX_INTERCEPTION_HEIGHT) {
      return false;
    }

    const key = \`\${match.id}:\${playerId}\`;
    if (this.contestTicks.get(key) === pending.tick) return false;

    this.contestTicks.set(key, pending.tick);
    return true;`);

edit("live shot: aerial", "if (this.resolveAerialContest(match)) return;",
  () => `const shotLive = this.isShotLive(match);
    if (!shotLive && this.resolveAerialContest(match)) return;`);

edit("live shot: receivers", `
    !this.isLockedOut(match, player.id) &&
    !this.isOwnPassInFlight(match, player.id) &&
    !this.isPassProtected(
`, (old) => `!(shotLive && player.position !== "GK") &&
        ${old}`);

edit("live shot: intercept",
  `// Don't let the player who just released the ball "intercept" it.`,
  (old) => `// A live shot is blocked or saved, not intercepted.
        if (this.isShotLive(match)) return;

        ${old}`);

edit("isShotLive helper",
  "private assessShotBlocks(match: MatchState): void {",
  (old) => `private isShotLive(match: MatchState): boolean {
    const shot = this.pendingShots.get(match.id);
    if (!shot || match.ball.possessionPlayerId !== null) return false;
    return (
      match.tick - shot.tick <= 40 &&
      Math.hypot(match.ball.velocity.x, match.ball.velocity.y) > 8
    );
  }

  ${old}`);

edit("assess blocks on the shot tick", `
    ...(isPenalty && { isPenalty: true }),
    });
`, (old) => `${old}
      if (!isPenalty) this.assessShotBlocks(match);`);

edit("headed clearance: detect", `
    if (this.resolvePendingPass(match, winner.player.id)) return true;
    if (insideHeadingRange) {
`, () => `const ownGoal = {
      x: PITCH_DIMENSIONS.length - context.goalPosition.x,
      y: PITCH_DIMENSIONS.width / 2,
    };
    const isClearance =
      !insideHeadingRange &&
      match.ball.lastTouchTeamId !== winner.teamId &&
      PitchService.getDistance(winner.state.position, ownGoal) <= 25;

    if (this.resolvePendingPass(match, winner.player.id, !isClearance)) {
      return true;
    }

    if (insideHeadingRange) {`);

edit("headed clearance: record",
  "this.redirectHeader(match, winner, context, contactHeight);",
  (old) => `if (isClearance) {
      MatchStatisticsService.recordClearance(
        match,
        winner.player.id,
        Math.abs(winner.state.position.x - ownGoal.x) <=
          PITCH_DIMENSIONS.length * 0.11 &&
          Math.abs(winner.state.position.y - ownGoal.y) <=
            PITCH_DIMENSIONS.width * 0.237,
      );
      this.pendingClearances.set(match.id, {
        playerId: winner.player.id,
        teamId: winner.teamId,
        tick: match.tick,
      });
    }
    ${old}`);

edit("resolvePendingPass signature", `
  private resolvePendingPass(
    match: MatchState,
    receiverId: string,
  ): boolean {
`, () => `private resolvePendingPass(
    match: MatchState,
    receiverId: string,
    countInterception = true,
  ): boolean {`);

edit("interception stat", `
    MatchStatisticsService.recordInterception(
      match,
      receiverTeamId,
      receiverId,
    );
`, (old) => `const isKeeper =
        this.findPlayer(match, receiverId)?.player.position === "GK";
      const cutOut = reason === "IN_LANE" || reason === "WON_AT_RECEIVER";

      if (
        countInterception &&
        !isKeeper &&
        cutOut &&
        match.tick - pending.tick <= 60
      ) {
        ${old}
      }`);

if (failed.length) {
  console.error("Nothing changed. These edits did not match:\n- " + failed.join("\n- "));
  process.exit(1);
}

copyFileSync(file, `${file}.bak`);
writeFileSync(file, source.replace(/\n/g, eol));
console.log("Applied. Backup saved as " + file + ".bak");