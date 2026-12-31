import type { MatchState } from "../football-simulation/types/match.types.js";
import type { Player, PlayerAttributes, PlayerPosition } from "../football-simulation/types/player.types.js";
import type { PlayerTrait } from "../football-simulation/types/player-traits.types.js";
import type { Team, TeamTactics } from "../football-simulation/types/team.types.js";
import type { FormationDefinition } from "../football-simulation/types/formation.types.js";
import { createPlayerStatistics } from "../football-simulation/types/statistics.types.js";
import { PlayerService } from "../football-simulation/services/player.service.js";
import { MatchRatingService } from "../football-simulation/services/match-rating.service.js";
import { TacticsService } from "../football-simulation/services/tactics.service.js";
import { PitchService } from "../football-simulation/services/pitch.service.js";
import { FormationCoordinatesService } from "../football-simulation/services/formation-coordinate.service.js";
import { PITCH_DIMENSIONS } from "../football-simulation/constants/pitch.constants.js";
import { debugLog } from "../football-simulation/utils/debug-log.js";
import { positionPenalty } from "./lineUp.js";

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

export type SquadPlayer = Player & {
  naturalPosition?: PlayerPosition;
  secondaryPositions?: PlayerPosition[];
};

export type TacticsChange = Partial<
  Pick<TeamTactics, "style" | "mentality" | "pressing" | "defensiveLine" | "offsideTrap">
>;

export type ManagerAction =
  | { type: "SET_TACTICS"; tactics: TacticsChange }
  // Applied all at once or not at all.
  | {
      type: "MAKE_CHANGES";
      subs: { offId: string; onId: string }[];
      formation: string;
      positions: Record<string, PlayerPosition>; // every player who will be active
    };

export interface PlayerProfile {
  id: string;
  name: string;
  naturalPosition: PlayerPosition;
  secondaryPositions: PlayerPosition[];
  ratings: Partial<Record<PlayerPosition, number>>; // only positions he can play
  attributes: PlayerAttributes; // skills 1..20; condition and fatigue 0..100
  traits: PlayerTrait[];
}

/** 0..100. depth: own goal to opponent goal. width: across the pitch, in attacking frame. */
export interface PitchSpot {
  depth: number;
  width: number;
}

export interface SquadView extends PlayerProfile {
  position: PlayerPosition; // the slot he is playing now
  spot: PitchSpot;
  minutesPlayed: number;
  stamina: number;
  yellowCards: number;
  sentOff: boolean;
  form: number | null; // 3..10, null until he has been involved enough
}

export interface BenchView extends PlayerProfile {
  position: PlayerPosition; // same as naturalPosition, used by the TUI
  available: boolean;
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
  formations: { name: string; slots: PlayerPosition[] }[];
  tactics: TeamTactics;
  onPitch: SquadView[];
  bench: BenchView[];
  opponent: SideStats & {
    formation: string;
    style: TeamTactics["style"];
    mentality: TeamTactics["mentality"];
    pressing: NonNullable<TeamTactics["pressing"]>;
    defensiveLine: NonNullable<TeamTactics["defensiveLine"]>;
    // Visible on the day: no attributes or stamina.
    players: {
      name: string;
      position: PlayerPosition;
      spot: PitchSpot; // in the opponent's own attacking frame
      yellowCards: number;
      form: number | null;
    }[];
  };
}

export interface ManagerBrain {
  decide(view: ManagerView): Promise<ManagerAction[]>;
}

export interface ActionResult {
  ok: boolean;
  reason?: string;
}

const natural = (p: SquadPlayer) => p.naturalPosition ?? p.position;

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
  private readonly substitutedOut: P[] = [];
  readonly log: { tick: number; action: ManagerAction; result: ActionResult }[] = [];

  constructor(
    private readonly side: "home" | "away",
    private bench: P[],
    private readonly formations: FormationDefinition[],
    private readonly rate: Rate<P>,
  ) {}

  view(match: MatchState): ManagerView {
    const { team, state, other, otherTeam, direction, otherDirection } = this.sides(match);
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
    const spot = (
      position: { x: number; y: number } | undefined,
      dir: typeof direction,
    ): PitchSpot => {
      const x = (position?.x ?? 0) / PITCH_DIMENSIONS.length;
      const y = (position?.y ?? 0) / PITCH_DIMENSIONS.width;
      const forward = dir === "LEFT_TO_RIGHT";
      return {
        depth: Math.round((forward ? x : 1 - x) * 100),
        width: Math.round((forward ? y : 1 - y) * 100),
      };
    };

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
        slots: slots.map((s) => s.position),
      })),
      tactics: { ...team.tactics },
      onPitch: team.players.map((p) => {
        const s = state.playerStates[p.id];
        return {
          ...this.profile(p as P),
          position: p.position,
          spot: spot(s?.position, direction),
          minutesPlayed: match.statistics.players[p.id]?.minutesPlayed ?? 0,
          stamina: Math.round(s?.stamina ?? 0),
          yellowCards: s?.yellowCards ?? 0,
          sentOff: s?.sentOff ?? false,
          form: formRating(match, p.id),
        };
      }),
      bench: [...this.bench, ...this.substitutedOut].map((p) => ({
        ...this.profile(p),
        position: natural(p),
        available: this.bench.includes(p),
      })),
      opponent: {
        ...summary(otherTeam, other, theirs),
        formation: otherTeam.formation.name,
        style: otherTeam.tactics.style,
        mentality: otherTeam.tactics.mentality,
        pressing: TacticsService.getEffectivePressing(otherTeam.tactics),
        defensiveLine: TacticsService.getEffectiveDefensiveLine(otherTeam.tactics),
        players: otherTeam.players
          .filter((p) => !other.playerStates[p.id]?.sentOff)
          .map((p) => ({
            name: p.name,
            position: p.position,
            spot: spot(other.playerStates[p.id]?.position, otherDirection),
            yellowCards: other.playerStates[p.id]?.yellowCards ?? 0,
            form: formRating(match, p.id),
          })),
      },
    };
  }

  // Call between ticks. Never trust the input.
  apply(match: MatchState, action: ManagerAction): ActionResult {
    const result =
      action.type === "SET_TACTICS" ? this.setTactics(match, action.tactics)
      : action.type === "MAKE_CHANGES" ? this.makeChanges(match, action)
      : { ok: false, reason: "Unknown action" };
    this.log.push({ tick: match.tick, action, result });
    debugLog(
      `[manager ${this.side}] minute=${match.clock.minute} tick=${match.tick} applied=${result.ok} action=${JSON.stringify(action)}${result.reason ? ` rejection=${result.reason}` : ""}`,
    );
    return result;
  }

  private profile(player: P): PlayerProfile {
    const position = natural(player);
    const secondary = player.secondaryPositions ?? [];
    const ratings: PlayerProfile["ratings"] = {};
    for (const slot of new Set(this.formations.flatMap((f) => f.slots.map((s) => s.position)))) {
      const penalty = positionPenalty(position, secondary, slot);
      const rating = penalty === null ? null : this.rate(player, slot);
      if (rating !== null) ratings[slot] = Math.round(rating - penalty!);
    }
    return {
      id: player.id,
      name: player.name,
      naturalPosition: position,
      secondaryPositions: secondary,
      ratings,
      attributes: { ...player.attributes },
      traits: [...player.traits],
    };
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
      direction: home ? match.homeDirection : match.awayDirection,
      otherDirection: home ? match.awayDirection : match.homeDirection,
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

  private makeChanges(
    match: MatchState,
    change: Extract<ManagerAction, { type: "MAKE_CHANGES" }>,
  ): ActionResult {
    const fail = (reason: string) => ({ ok: false, reason });
    if (!this.isStoppage(match)) return fail("Ball is in play");
    const formation = this.formations.find((f) => f.name === change.formation);
    if (!formation) return fail(`Unknown formation ${change.formation}`);
    if (change.subs.length > MAX_SUBS - this.subsUsed) return fail("No substitutions left");

    // 1. Validate everything before touching the match.
    const { team, state } = this.sides(match);
    const isOff = (id: string) => Boolean(state.playerStates[id]?.sentOff);
    const players = [...team.players] as P[];
    const pairs: { out: P; on: P }[] = [];
    for (const { offId, onId } of change.subs) {
      const index = players.findIndex((p) => p.id === offId);
      const out = players[index];
      const on = this.bench.find((p) => p.id === onId);
      if (!out || isOff(offId)) return fail(`${offId} cannot be taken off`);
      if (!on || players.some((p) => p.id === onId)) return fail(`${onId} is not available`);
      players[index] = on;
      pairs.push({ out, on });
    }

    const active = players.filter((p) => !isOff(p.id));
    const open = formation.slots.map((s) => s.position);
    const hasKeeper = active.some((p) => natural(p) === "GK");
    const canBringKeeper =
      this.subsUsed + pairs.length < MAX_SUBS && this.bench.some((p) => natural(p) === "GK");
    for (const player of active) {
      const slot = change.positions[player.id];
      const index = slot === undefined ? -1 : open.indexOf(slot);
      if (index < 0) return fail(`No free slot for ${player.name}`);
      // An outfielder goes in goal only when there is no other way.
      const emergency = slot === "GK" && !hasKeeper && !canBringKeeper;
      if (!emergency && positionPenalty(natural(player), player.secondaryPositions ?? [], slot!) === null) {
        return fail(`${player.name} cannot play ${slot}`);
      }
      open.splice(index, 1);
    }

    // 2. Commit. Sent-off players hold the empty slots, never the goal if avoidable.
    open.sort((a, b) => Number(a === "GK") - Number(b === "GK"));
    const positioned = players.map((p) => ({
      ...p,
      position: isOff(p.id) ? open.shift()! : change.positions[p.id]!,
    }));
    const tactics = { ...team.tactics };

    for (const { out, on } of pairs) {
      const outState = state.playerStates[out.id]!;
      MatchRatingService.freezePlayer(match, out.id);
      state.playerStates[on.id] = PlayerService.createPlayerState(
        positioned.find((p) => p.id === on.id)!,
        { ...outState.position },
      );
      outState.sentOff = true; // the engine's "no longer playing" flag
      outState.targetPosition = null;
      outState.velocity = { x: 0, y: 0 };
      match.statistics.players[on.id] = createPlayerStatistics();

      for (const key of ["setPieceTakerId", "penaltyTakerId", "freeKickTakerId", "cornerTakerId"] as const) {
        if (tactics[key] === out.id) tactics[key] = on.id;
      }
      if (match.restart?.takerId === out.id) delete match.restart.takerId;
      if (match.restart?.receiverIds?.includes(out.id)) delete match.restart.receiverIds;

      match.events.push({
        type: "SUBSTITUTION",
        tick: match.tick,
        minute: match.clock.minute,
        second: match.clock.second,
        teamId: team.id,
        playerOffId: out.id,
        playerOnId: on.id,
      });
      this.bench = this.bench.filter((p) => p.id !== on.id);
      this.substitutedOut.push(out);
      if (!match.playerRoster.some((player) => player.id === on.id)) {
        match.playerRoster.push(on);
      }
      this.subsUsed++;
    }

    this.replaceTeam(match, { ...team, formation, players: positioned, tactics });
    // Mid-half, players run to their new roles. Only the break resets them.
    if (match.status === "HALF_TIME") this.lineUp(match);
    return { ok: true };
  }

  private lineUp(match: MatchState): void {
    const { team, state, direction } = this.sides(match);
    const lineupDirection =
      match.status === "HALF_TIME"
        ? direction === "LEFT_TO_RIGHT" ? "RIGHT_TO_LEFT" : "LEFT_TO_RIGHT"
        : direction;

    for (const player of team.players) {
      const playerState = state.playerStates[player.id];
      if (!playerState || playerState.sentOff) continue;

      const slots = team.formation.slots.filter((slot) => slot.position === player.position);
      const peers = team.players.filter((candidate) => candidate.position === player.position);
      const slot = slots[peers.indexOf(player)] ?? slots[0];
      if (!slot) continue;

      playerState.position = PitchService.transformPosition(
        FormationCoordinatesService.toPitch(slot.defensivePosition),
        lineupDirection,
      );
      playerState.targetPosition = null;
      playerState.velocity = { x: 0, y: 0 };
      playerState.currentSpeed = 0;
      playerState.isMoving = false;
    }
  }

  private replaceTeam(match: MatchState, team: Team): void {
    if (this.side === "home") match.homeTeam = team;
    else match.awayTeam = team;
  }
}