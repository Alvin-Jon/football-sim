import blessed from "blessed";
import { MatchStatisticsService } from "../modules/football-simulation/services/match-statistics.service.js";
import { PitchScreen } from "./screens/pitch-screen.js";
import type { MatchInitializationService } from "../modules/football-simulation/services/match-initialization.service.js";
import { TeamLineupScreen } from "./screens/team-lineup-screen.js";
import { PlayerStatisticsScreen } from "./screens/player-statistics-screen.js";
import {
  GoalReplayService,
} from "../modules/football-simulation/services/goal-replay.service.js";
import type { ManagerView } from "../modules/Manager-sim/manager.service.js";

type Match = ReturnType<typeof MatchInitializationService.initialize>;

type View = "MATCH" | "PITCH" | "STATS" | "LINEUP";

// Game seconds per real second. 1 = real time, 10 = a match in ~9 minutes.
const SPEEDS = [1, 2, 5, 10, 30, 60, 120, 300] as const;
const DEFAULT_SPEED_INDEX = 3;

export class MatchTUI {
  private screen: blessed.Widgets.Screen;

  private scoreboard: blessed.Widgets.BoxElement;
  private possession: blessed.Widgets.BoxElement;
  private stats: blessed.Widgets.BoxElement;
  private events: blessed.Widgets.BoxElement;
  private footer: blessed.Widgets.BoxElement;
  private pitch: PitchScreen;
  private currentMatch: Match | null = null;
  private readonly playerNames = new Map<string, string>();
  private benches: { home: ManagerView["bench"]; away: ManagerView["bench"] } = {
    home: [],
    away: [],
  };
  private lineup: TeamLineupScreen;
  private playerStatistics: PlayerStatisticsScreen;
  private readonly replays = new GoalReplayService();
  private replaying = false;
  private replayPausedBefore = false;

  private view: View = "MATCH";
  private paused = false;
  private speedIndex = DEFAULT_SPEED_INDEX;

  constructor() {
    this.screen = blessed.screen({
      smartCSR: true,
      title: "Football Simulator",
      fullUnicode: true,
    });
    this.lineup = new TeamLineupScreen(this.screen);
    this.pitch = new PitchScreen(this.screen);
    this.playerStatistics = new PlayerStatisticsScreen(this.screen);

    this.scoreboard = blessed.box({
      top: 0,
      left: 0,
      width: "100%",
      height: 5,
      border: "line",
      tags: true,
      align: "center",
      content: "Initializing match...",
    });

    this.possession = blessed.box({
      top: 5,
      left: 0,
      width: "100%",
      height: 5,
      border: "line",
      tags: true,
      content: "",
    });

    this.stats = blessed.box({
      top: 10,
      left: 0,
      width: "50%",
      height: "70%-3",
      border: "line",
      tags: true,
      content: "",
    });

    this.events = blessed.box({
      top: 10,
      left: "50%",
      width: "50%",
      height: "70%-3",
      border: "line",
      tags: true,
      content: "Match events will appear here.",
      scrollable: true,
      alwaysScroll: true,
      scrollbar: {
        ch: "│",
        track: {
          ch: "│",
        },
      },
      keys: true,
      vi: true,
      mouse: true,
    });

    this.footer = blessed.box({
      bottom: 0,
      left: 0,
      width: "100%",
      height: 3,
      border: "line",
      align: "center",
      content:
        "[1] Match  [2] Pitch  [3] Players  [4] Lineup  [H]/[A] Team  [SPACE] Pause  [+/-] Speed  [Shift+1-9] Replay Goal  [Q] Quit",
    });
    this.screen.append(this.scoreboard);
    this.screen.append(this.possession);
    this.screen.append(this.stats);
    this.screen.append(this.events);
    this.screen.append(this.footer);

    this.events.key(["up", "k"], () => {
      this.events.scroll(-1);
      this.screen.render();
    });

    this.events.key(["down", "j"], () => {
      this.events.scroll(1);
      this.screen.render();
    });

    this.screen.key(["q", "C-c"], () => {
      this.destroy();
      process.exit(0);
    });

    this.screen.key(["space"], () => {
      this.paused = !this.paused;
      this.refreshHeader();
    });

    this.screen.key(["+", "=", "]"], () => {
      this.speedIndex = Math.min(SPEEDS.length - 1, this.speedIndex + 1);
      this.refreshHeader();
    });

    this.screen.key(["-", "_", "["], () => {
      this.speedIndex = Math.max(0, this.speedIndex - 1);
      this.refreshHeader();
    });

    this.screen.key(["1"], () => {
      this.showMatchScreen();
    });

    this.screen.key(["2"], () => {
      this.showPitchScreen();
    });

    this.screen.key(["3"], () => {
      this.showStatsScreen();
    });

    this.screen.key(["4"], () => {
      this.showLineupScreen("HOME");
    });

    const replayAliases = [
      ["S-1", "!"],
      ["S-2", "@"],
      ["S-3", "#"],
      ["S-4", "$"],
      ["S-5", "%"],
      ["S-6", "^"],
      ["S-7", "&"],
      ["S-8", "*"],
      ["S-9", "("],
    ] as const;
    replayAliases.forEach((aliases, index) => {
      this.screen.key([...aliases], () => {
        void this.replayGoal(index);
      });
    });

    this.screen.key(["h"], () => {
      if (this.currentMatch) {
        this.showLineupScreen("HOME");
      }
    });

    this.screen.key(["a"], () => {
      if (this.currentMatch) {
        this.showLineupScreen("AWAY");
      }
    });

    this.screen.render();
  }

  /** Whether the simulation should be advancing. */
  isPaused(): boolean {
    return this.paused;
  }

  /** Playback speed in game seconds per real second. */
  getSpeed(): number {
    return SPEEDS[this.speedIndex] ?? 1;
  }

  /** Record goal replay frames after each engine tick. */
  captureReplay(match: Match): void {
    this.replays.capture(match);
  }

  private async replayGoal(index: number): Promise<void> {
    if (this.replaying) return;
    const replay = this.replays.replays[index];
    if (!replay) {
      this.events.setContent(
        `No goal ${index + 1} recorded yet.\nRecorded goals: ${this.replays.replays.length}`,
      );
      if (this.view !== "MATCH") this.showMatchScreen();
      this.screen.render();
      return;
    }
    if (!this.currentMatch) return;

    this.replaying = true;
    this.replayPausedBefore = this.paused;
    this.paused = true;
    this.refreshHeader();

    const previousView = this.view;
    this.showPitchScreen();
    this.scoreboard.setContent(
      `{bold}GOAL REPLAY ${index + 1}/${this.replays.replays.length}{/bold}\n` +
        `${replay.goal.minute}:${String(replay.goal.second).padStart(2, "0")} - ${replay.scorer}`,
    );

    for (const frame of replay.frames) {
      if (!this.replaying) break;
      this.pitch.updateReplayFrame(frame, this.currentMatch);
      this.screen.render();
      await new Promise((resolve) => setTimeout(resolve, 100));
    }

    this.replaying = false;
    this.paused = this.replayPausedBefore;
    this.refreshHeader();

    if (previousView === "MATCH") this.showMatchScreen();
    else if (previousView === "PITCH") this.showPitchScreen();
    else if (previousView === "STATS") this.showStatsScreen();
    else if (previousView === "LINEUP") this.showLineupScreen("HOME");
  }

  /**
   * Cheap: stores the match and refreshes only the widgets for the screen
   * that is currently showing. Does NOT redraw the terminal; call render()
   * once per frame for that.
   */
  update(
    match: Match,
    benches?: { home: ManagerView["bench"]; away: ManagerView["bench"] },
  ): void {
    this.currentMatch = match;
    if (benches) this.benches = benches;
    for (const player of [...match.homeTeam.players, ...match.awayTeam.players]) {
      this.playerNames.set(player.id, player.name);
    }
    for (const player of [...this.benches.home, ...this.benches.away]) {
      this.playerNames.set(player.id, player.name);
    }
    this.replays.capture(match);

    switch (this.view) {
      case "MATCH":
        this.updateScoreboard(match);
        this.updatePossession(match);
        this.updateStats(match);
        this.updateEvents(match);
        break;

      case "PITCH":
        this.updateScoreboard(match);
        this.pitch.updateMatch(match);
        break;

      case "STATS":
        this.playerStatistics.update(match, this.benches);
        break;

      case "LINEUP":
        break;
    }
  }

  /** Redraws the terminal. Call once per frame. */
  render(): void {
    this.screen.render();
  }

  private refreshHeader(): void {
    if (this.currentMatch && (this.view === "MATCH" || this.view === "PITCH")) {
      this.updateScoreboard(this.currentMatch);
    }
    this.screen.render();
  }

  private updateScoreboard(match: Match): void {
    const { home, away } = match.statistics;

    const state = this.paused ? "  |  {bold}PAUSED{/bold}" : "";
    const time =
      match.clock.halfElapsedSeconds > 45 * 60
        ? `${match.clock.half * 45}+${Math.ceil(
            (match.clock.halfElapsedSeconds - 45 * 60) / 60,
          )}`
        : String(match.clock.minute);

    this.scoreboard.setContent(
      `{bold}${match.homeTeam.name}{/bold} ` +
        `${home.goals} - ${away.goals} ` +
        `{bold}${match.awayTeam.name}{/bold}\n` +
        `Minute ${time}' | ` +
        `Half ${match.clock.half} | ` +
        `Ref ${match.referee.personality} | ` +
        `Speed x${this.getSpeed()}${state}`,
    );
  }

  private updatePossession(match: Match): void {
    const possession = MatchStatisticsService.getPossessionPercentage(match);

    this.possession.setContent(
      `Possession\n\n` +
        `${match.homeTeam.name}  ${this.progressBar(possession.home)} ${possession.home}%\n` +
        `${match.awayTeam.name}  ${this.progressBar(possession.away)} ${possession.away}%`,
    );
  }

  private updateStats(match: Match): void {
    const { home, away } = match.statistics;
    const passingAccuracy = MatchStatisticsService.getPassingAccuracy(match);

    this.stats.setContent(
      `MATCH STATISTICS\n\n` +
        `Shots:              ${home.shots} - ${away.shots}\n` +
        `Shots on Target:    ${home.shotsOnTarget} - ${away.shotsOnTarget}\n` +
        `xG:                 ${home.xg.toFixed(2)} - ${away.xg.toFixed(2)}\n` +
        `Penalty xG:         ${home.penaltyXg.toFixed(2)} - ${away.penaltyXg.toFixed(2)}\n` +
        `Passes Attempted:  ${home.passesAttempted} - ${away.passesAttempted}\n` +
        `Passes Completed:  ${home.passesCompleted} - ${away.passesCompleted}\n` +
        `Passing Accuracy:  ${passingAccuracy.home}% - ${passingAccuracy.away}%\n` +
        `Tackles Attempted: ${home.tacklesAttempted} - ${away.tacklesAttempted}\n` +
        `Tackles Won:       ${home.tacklesWon} - ${away.tacklesWon}\n` +
        `Fouls:             ${home.foulsCommitted} - ${away.foulsCommitted}\n` +
        `Yellow Cards:      ${home.yellowCards} - ${away.yellowCards}\n` +
        `Red Cards:         ${home.redCards} - ${away.redCards}\n` +
        `Offsides:          ${home.offsides} - ${away.offsides}\n` +
        `Interceptions:     ${home.interceptions} - ${away.interceptions}\n` +
        `Saves:             ${home.saves} - ${away.saves}`,
    );
  }

  private updateEvents(match: Match): void {
    const teams = [match.homeTeam, match.awayTeam];
    const recentEvents = [...match.events].reverse();

    if (recentEvents.length === 0) {
      this.events.setContent("No match events yet.");
      return;
    }

    this.events.setContent(
      recentEvents.map((event) => {
        const time =
          `${event.minute}:${String(event.second).padStart(2, "0")}`;
        if (event.type === "GOAL") {
          const team = teams.find((candidate) => candidate.id === event.teamId);
          const scorerName = event.scorerId === null
            ? "Uncredited"
            : this.playerNames.get(event.scorerId) ?? "Unknown scorer";
          const assisterName = event.assistPlayerId
            ? this.playerNames.get(event.assistPlayerId)
            : undefined;
          const assistText = assisterName
            ? ` (assist: ${assisterName})`
            : " (unassisted)";
          return `${time}  GOAL - ${team?.name ?? "Unknown team"}: ${scorerName}${assistText}`;
        }
        if (event.type === "SUBSTITUTION") {
          const team = teams.find((candidate) => candidate.id === event.teamId);
          const playerOff = this.playerNames.get(event.playerOffId) ?? "Unknown player";
          const playerOn = this.playerNames.get(event.playerOnId) ?? "Unknown player";
          return `${time}  SUBSTITUTION - ${team?.name ?? "Unknown team"}: ${playerOff} off, ${playerOn} on`;
        }
        if (event.type === "FOUL") {
          const fouler = this.playerNames.get(event.foulerId) ?? "Unknown player";
          return `${time}  FOUL - ${fouler} (${event.restartType.toLowerCase().replace("_", " ")})`;
        }
        if (event.type === "PENALTY") {
          const takerText = event.takerId
            ? ` - ${this.playerNames.get(event.takerId) ?? "Unknown player"}`
            : "";
          return `${time}  PENALTY ${event.outcome}${takerText}`;
        }
        if (event.type === "OFFSIDE") {
          const team = teams.find((candidate) => candidate.id === event.teamId);
          const player = this.playerNames.get(event.playerId) ?? "Unknown player";
          return `${time}  OFFSIDE - ${player} (${team?.name ?? "Unknown team"})`;
        }
        const player = this.playerNames.get(event.playerId) ?? "Unknown player";
        return `${time}  ${event.card} CARD - ${player}`;
      }).join("\n"),
    );
  }

  private progressBar(value: number): string {
    const width = 25;
    const filled = Math.round((value / 100) * width);

    return "[" + "█".repeat(filled) + "░".repeat(width - filled) + "]";
  }

  private hideAllViews(): void {
    this.lineup.hide();
    this.playerStatistics.hide();
    this.pitch.hide();

    this.scoreboard.hide();
    this.possession.hide();
    this.stats.hide();
    this.events.hide();
  }

  private showMatchScreen(): void {
    this.view = "MATCH";
    this.hideAllViews();

    this.scoreboard.show();
    this.possession.show();
    this.stats.show();
    this.events.show();

    if (this.currentMatch) {
      this.update(this.currentMatch);
    }

    this.screen.render();
  }

  private showLineupScreen(side: "HOME" | "AWAY"): void {
    this.view = "LINEUP";
    this.hideAllViews();

    if (this.currentMatch) {
      this.lineup.update(this.currentMatch, side);
    }
  }

  private showStatsScreen(): void {
    this.view = "STATS";
    this.hideAllViews();

    if (this.currentMatch) {
      this.playerStatistics.update(this.currentMatch, this.benches);
    }

    this.playerStatistics.show();
    this.screen.render();
  }

  private showPitchScreen(): void {
    this.view = "PITCH";
    this.hideAllViews();

    this.scoreboard.show();

    if (this.currentMatch) {
      this.update(this.currentMatch);
    }

    this.pitch.show();
    this.screen.render();
  }

  destroy(): void {
    this.replays.clear();
    this.screen.destroy();
  }
}