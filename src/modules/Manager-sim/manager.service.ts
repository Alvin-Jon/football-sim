import type { MatchState } from "../football-simulation/types/match.types.js";
import type { Player, PlayerPosition } from "../football-simulation/types/player.types.js";
import type { Team, TeamTactics } from "../football-simulation/types/team.types.js";
import type { FormationDefinition } from "../football-simulation/types/formation.types.js";
import { createPlayerStatistics } from "../football-simulation/types/statistics.types.js";
import { PlayerService } from "../football-simulation/services/player.service.js";
import { MatchRatingService } from "../football-simulation/services/match-rating.service.js";
import { TacticsService } from "../football-simulation/services/tactics.service.js";
import { PitchService } from "../football-simulation/services/pitch.service.js";
import { FormationCoordinatesService } from "../football-simulation/services/formation-coordinate.service.js";

export const MAX_SUBS = 5;
export const ATTACKING: PlayerPosition[] = ["ST", "LW", "RW", "LAM", "RAM", "AM"];
export const DEFENSIVE: PlayerPosition[] = ["CB", "LB", "RB", "DM"];

const ALLOWED = {
  style: ["POSSESSION", "TIKI_TAKA", "GEGENPRESS", "COUNTER_ATTACKING", "DIRECT", "WING_PLAY"],
  mentality: ["VERY_DEFENSIVE", "DEFENSIVE", "BALANCED", "ATTACKING", "VERY_ATTACKING"],
  pressing: ["ALL_OVER_PITCH", "MID_BLOCK", "OWN_HALF"],
  defensiveLine: ["VERY_DEEP", "DEEP", "STANDARD", "HIGH", "VERY_HIGH"],
} as const;

/** Rating of a player in a slot, or null if he can't play there. */
export type Rate<P> = (player: P, slot: PlayerPosition) => number | null;

export type SquadPlayer = Player & { naturalPosition?: PlayerPosition };

export type TacticsChange = Partial<
  Pick<TeamTactics, "style" | "mentality" | "pressing" | "defensiveLine" | "offsideTrap">
>;

export type ManagerAction =
  | { type: "SUBSTITUTE"; offId: string; onId: string }
  | { type: "SET_TACTICS"; tactics: TacticsChange }
  | { type: "CHANGE_FORMATION"; formation: string }
  | { type: "SWAP_POSITIONS"; aId: string; bId: string };

export interface SquadView {
  id: string;
  name: string;
  position: PlayerPosition;
  stamina: number;
  yellowCards: number;
  sentOff: boolean;
  form: number | null; // 3..10, null until he has been involved enough
}

export interface SideStats {
  men: number;
  shots: number;
  shotsOnTarget: number;
  xg: number;
  possession: number; // percent
}

// Plain JSON, so it can be sent to any model as it is.
export interface ManagerView extends SideStats {
  minute: number;
  status: MatchState["status"];
  canSubstitute: boolean;
  subsLeft: number;
  goalsFor: number;
  goalsAgainst: number;
  formation: string;
  formations: { name: string; attackers: number; defenders: number }[];
  tactics: TeamTactics;
  onPitch: SquadView[];
  bench: {
    id: string;
    name: string;
    position: PlayerPosition;
    available: boolean;
  }[];
  opponent: SideStats & {
    formation: string;
    style: TeamTactics["style"];
    mentality: TeamTactics["mentality"];
    pressing: NonNullable<TeamTactics["pressing"]>;
    defensiveLine: NonNullable<TeamTactics["defensiveLine"]>;
  };
}

export interface ManagerBrain {
  decide(view: ManagerView): Promise<ManagerAction[]>;
}

export interface ActionResult {
  ok: boolean;
  reason?: string;
}

// A simple match rating from what the player has done so far.
function formRating(match: MatchState, id: string): number | null {
  const s = match.statistics.players[id];
  if (!s) return null;
  const involved = s.passesAttempted + s.tacklesAttempted + s.shots + s.dribblesAttempted;
  if (involved < 8) return null;

  const passing =
    s.passesAttempted >= 8 ? (s.passesCompleted / s.passesAttempted - 0.78) * 4 : 0;
  const rating =
    6 + passing +
    s.goals * 1.2 + s.assists * 0.8 + s.chancesCreated * 0.25 +
    s.shotsOnTarget * 0.15 + s.dribblesWon * 0.15 + s.tacklesWon * 0.2 +
    s.interceptions * 0.15 + s.blocks * 0.2 -
    s.tacklesBeaten * 0.2 - s.heavyTouches * 0.1 - s.foulsCommitted * 0.15 -
    s.offsides * 0.15 - s.yellowCards * 0.5;

  return Math.round(Math.max(3, Math.min(10, rating)) * 10) / 10;
}

export class ManagerSeat<P extends SquadPlayer> {
  private subsUsed = 0;
  private readonly substitutedOut: SquadPlayer[] = [];
  readonly log: { tick: number; action: ManagerAction; result: ActionResult }[] = [];

  constructor(
    private readonly side: "home" | "away",
    private bench: P[],
    private readonly formations: FormationDefinition[],
    private readonly rate: Rate<P>,
  ) {}

  view(match: MatchState): ManagerView {
    const { team, state, other, otherTeam } = this.sides(match);
    const home = this.side === "home";
    const mine = home ? match.statistics.home : match.statistics.away;
    const theirs = home ? match.statistics.away : match.statistics.home;
    const total = mine.possessionSeconds + theirs.possessionSeconds || 1;
    const summary = (t: Team, s: typeof state, stats: typeof mine): SideStats => ({
      men: t.players.filter((p) => !s.playerStates[p.id]?.sentOff).length,
      shots: stats.shots,
      shotsOnTarget: stats.shotsOnTarget,
      xg: Number(stats.xg.toFixed(2)),
      possession: Math.round((stats.possessionSeconds / total) * 100),
    });

    return {
      ...summary(team, state, mine),
      minute: match.clock.minute,
      status: match.status,
      canSubstitute: this.isStoppage(match),
      subsLeft: MAX_SUBS - this.subsUsed,
      goalsFor: state.score,
      goalsAgainst: other.score,
      formation: team.formation.name,
      formations: this.formations.map(({ name, slots }) => ({
        name,
        attackers: slots.filter((s) => ATTACKING.includes(s.position)).length,
        defenders: slots.filter((s) => DEFENSIVE.includes(s.position)).length,
      })),
      tactics: { ...team.tactics },
      onPitch: team.players.map((p) => ({
        id: p.id,
        name: p.name,
        position: p.position,
        stamina: Math.round(state.playerStates[p.id]?.stamina ?? 0),
        yellowCards: state.playerStates[p.id]?.yellowCards ?? 0,
        sentOff: state.playerStates[p.id]?.sentOff ?? false,
        form: formRating(match, p.id),
      })),
      bench: [
        ...this.bench.map((p) => ({
          id: p.id,
          name: p.name,
          position: p.naturalPosition ?? p.position,
          available: true,
        })),
        ...this.substitutedOut.map((p) => ({
          id: p.id,
          name: p.name,
          position: p.naturalPosition ?? p.position,
          available: false,
        })),
      ],
      opponent: {
        ...summary(otherTeam, other, theirs),
        formation: otherTeam.formation.name,
        style: otherTeam.tactics.style,
        mentality: otherTeam.tactics.mentality,
        pressing: TacticsService.getEffectivePressing(otherTeam.tactics),
        defensiveLine: TacticsService.getEffectiveDefensiveLine(otherTeam.tactics),
      },
    };
  }

  // Call between ticks. Never trust the input.
  apply(match: MatchState, action: ManagerAction): ActionResult {
    let result: ActionResult;
    switch (action.type) {
      case "SUBSTITUTE":
        result = this.substitute(match, action.offId, action.onId);
        break;
      case "SET_TACTICS":
        result = this.setTactics(match, action.tactics);
        break;
      case "CHANGE_FORMATION":
        result = this.changeFormation(match, action.formation);
        break;
      case "SWAP_POSITIONS":
        result = this.swapPositions(match, action.aId, action.bId);
        break;
      default:
        result = { ok: false, reason: "Unknown action" };
    }
    if (result.ok && action.type !== "SET_TACTICS") this.lineUp(match);
    this.log.push({ tick: match.tick, action, result });
    return result;
  }

  private lineUp(match: MatchState): void {
    const { team, state } = this.sides(match);
    const direction = this.side === "home" ? match.homeDirection : match.awayDirection;

    for (const player of team.players) {
      const playerState = state.playerStates[player.id];
      if (!playerState || playerState.sentOff) continue;

      const slots = team.formation.slots.filter(
        (slot) => slot.position === player.position,
      );
      const peers = team.players.filter(
        (candidate) => candidate.position === player.position,
      );
      const slot = slots[peers.indexOf(player)] ?? slots[0];
      if (!slot) continue;

      playerState.position = PitchService.transformPosition(
        FormationCoordinatesService.toPitch(slot.defensivePosition),
        direction,
      );
      playerState.targetPosition = null;
      playerState.velocity = { x: 0, y: 0 };
      playerState.currentSpeed = 0;
      playerState.isMoving = false;
    }
  }

  private isStoppage(match: MatchState): boolean {
    return match.status === "HALF_TIME" || match.restart !== null;
  }

  private sides(match: MatchState) {
    const home = this.side === "home";
    return {
      team: home ? match.homeTeam : match.awayTeam,
      otherTeam: home ? match.awayTeam : match.homeTeam,
      state: home ? match.homeTeamState : match.awayTeamState,
      other: home ? match.awayTeamState : match.homeTeamState,
    };
  }

  private setTactics(match: MatchState, change: TacticsChange): ActionResult {
    const clean: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(change ?? {})) {
      if (key === "offsideTrap" && typeof value === "boolean") clean[key] = value;
      else if (
        key in ALLOWED &&
        (ALLOWED[key as keyof typeof ALLOWED] as readonly string[]).includes(String(value))
      ) clean[key] = value;
      else return { ok: false, reason: `Invalid tactic ${key}: ${String(value)}` };
    }

    const { team } = this.sides(match);
    this.replaceTeam(match, { ...team, tactics: { ...team.tactics, ...clean } });
    return { ok: true };
  }

  // Also used with the current formation to reorganise after a red card.
  private changeFormation(match: MatchState, name: string): ActionResult {
    if (!this.isStoppage(match)) return { ok: false, reason: "Ball is in play" };
    const formation = this.formations.find((f) => f.name === name);
    if (!formation) return { ok: false, reason: `Unknown formation ${name}` };

    const { team, state } = this.sides(match);
    const isOff = (p: { id: string }) => Boolean(state.playerStates[p.id]?.sentOff);
    const positions = this.assign(
      team.players.filter((p) => !isOff(p)) as P[],
      formation.slots.map((s) => s.position),
    );
    if (!positions) return { ok: false, reason: `Cannot fill ${name}` };

    // Sent-off players hold the slots nobody is filling.
    const empty = formation.slots.map((s) => s.position);
    for (const position of positions.values()) empty.splice(empty.indexOf(position), 1);
    for (const player of team.players.filter(isOff)) {
      positions.set(player.id, empty.shift() ?? player.position);
    }

    this.replaceTeam(match, {
      ...team,
      formation,
      players: team.players.map((p) => ({ ...p, position: positions.get(p.id) ?? p.position })),
    });
    return { ok: true };
  }

  private swapPositions(match: MatchState, aId: string, bId: string): ActionResult {
    if (!this.isStoppage(match)) return { ok: false, reason: "Ball is in play" };
    const { team, state } = this.sides(match);
    const a = team.players.find((p) => p.id === aId);
    const b = team.players.find((p) => p.id === bId);
    if (!a || !b || a === b) return { ok: false, reason: "Need two players on the pitch" };
    if (state.playerStates[aId]?.sentOff || state.playerStates[bId]?.sentOff) {
      return { ok: false, reason: "Player was sent off" };
    }
    if (a.position === "GK" || b.position === "GK") {
      return { ok: false, reason: "The keeper stays in goal" };
    }

    this.replaceTeam(match, {
      ...team,
      players: team.players.map((p) =>
        p.id === aId ? { ...p, position: b.position }
        : p.id === bId ? { ...p, position: a.position }
        : p),
    });
    return { ok: true };
  }

  // Everyone keeps his position if the formation still has it. Only the rest move.
  private assign(players: P[], slots: PlayerPosition[]): Map<string, PlayerPosition> | null {
    const open = [...slots];
    const result = new Map<string, PlayerPosition>();
    const loose: P[] = [];
    const rating = (player: P, slot: PlayerPosition) =>
      this.rate(player, slot) ?? -100;

    for (const player of players) {
      const index = open.indexOf(player.position);
      if (index < 0) {
        loose.push(player);
      } else {
        result.set(player.id, open.splice(index, 1)[0]!);
      }
    }

    for (const player of loose) {
      const slot = open
        .filter(
          (position) =>
            (position === "GK") === (player.position === "GK"),
        )
        .sort((a, b) => rating(player, b) - rating(player, a))[0];
      if (!slot) return null;
      open.splice(open.indexOf(slot), 1);
      result.set(player.id, slot);
    }

    // A man short: a forward drops back so the gap is up front.
    const forwards: PlayerPosition[] = ["ST", "LW", "RW"];
    for (const gap of [...open]) {
      if (!DEFENSIVE.includes(gap) && gap !== "CM") continue;
      const up = players.filter((player) => forwards.includes(result.get(player.id)!));
      if (up.length < 2) break;
      const donor = up.sort((a, b) => rating(b, gap) - rating(a, gap))[0]!;
      open.splice(open.indexOf(gap), 1, result.get(donor.id)!);
      result.set(donor.id, gap);
    }

    return result;
  }

  private substitute(match: MatchState, offId: string, onId: string): ActionResult {
    if (!this.isStoppage(match)) return { ok: false, reason: "Ball is in play" };
    if (this.subsUsed >= MAX_SUBS) return { ok: false, reason: "No substitutions left" };

    const { team, state } = this.sides(match);
    const index = team.players.findIndex((p) => p.id === offId);
    const out = team.players[index];
    const incoming = this.bench.find((p) => p.id === onId);
    const outState = state.playerStates[offId];
    if (!out || !outState) return { ok: false, reason: "Player is not on the pitch" };
    if (!incoming) {
      return {
        ok: false,
        reason: this.substitutedOut.some((p) => p.id === onId)
          ? "A substituted player cannot re-enter"
          : "Player is not on the bench",
      };
    }
    if (outState.sentOff) return { ok: false, reason: "Player was sent off" };
    if ((out.position === "GK") !== ((incoming.naturalPosition ?? incoming.position) === "GK")) {
      return { ok: false, reason: "A keeper can only replace a keeper" };
    }

    MatchRatingService.freezePlayer(match, offId);
    const player = { ...incoming, position: out.position };
    state.playerStates[player.id] = PlayerService.createPlayerState(player, { ...outState.position });
    outState.sentOff = true;
    outState.targetPosition = null;
    outState.velocity = { x: 0, y: 0 };
    match.statistics.players[player.id] = createPlayerStatistics();

    const players = [...team.players];
    players[index] = player;
    const tactics = { ...team.tactics };
    for (const key of ["setPieceTakerId", "penaltyTakerId", "freeKickTakerId", "cornerTakerId"] as const) {
      if (tactics[key] === offId) tactics[key] = player.id;
    }
    this.replaceTeam(match, { ...team, players, tactics });
    match.events.push({
      type: "SUBSTITUTION",
      tick: match.tick,
      minute: match.clock.minute,
      second: match.clock.second,
      teamId: team.id,
      playerOffId: out.id,
      playerOnId: player.id,
    });

    if (match.restart?.takerId === offId) delete match.restart.takerId;
    if (match.restart?.receiverIds?.includes(offId)) delete match.restart.receiverIds;

    this.bench = this.bench.filter((p) => p.id !== onId);
    this.substitutedOut.push({ ...out, naturalPosition: out.position });
    this.subsUsed++;
    return { ok: true };
  }

  private replaceTeam(match: MatchState, team: Team): void {
    if (this.side === "home") match.homeTeam = team;
    else match.awayTeam = team;
  }
} 