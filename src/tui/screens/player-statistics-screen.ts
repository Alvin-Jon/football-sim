import blessed from "blessed";

import type { MatchInitializationService } from "../../modules/football-simulation/services/match-initialization.service.js";
import { MatchRatingService } from "../../modules/football-simulation/services/match-rating.service.js";
import { createPlayerStatistics } from "../../modules/football-simulation/types/statistics.types.js";

type Match = ReturnType<typeof MatchInitializationService.initialize>;

export class PlayerStatisticsScreen {
  private homePanel: blessed.Widgets.BoxElement;
private awayPanel: blessed.Widgets.BoxElement;

constructor(private screen: blessed.Widgets.Screen) {
  this.homePanel = blessed.box({
    top: 0,
    left: 0,
    width: "100%",
    height: "50%-2",
    border: "line",
    label: " HOME PLAYER STATISTICS ",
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
    tags: true
  });

  this.awayPanel = blessed.box({
    top: "50%-1",
    left: 0,
    width: "100%",
    height: "50%-2",
    border: "line",
    label: " AWAY PLAYER STATISTICS ",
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
    tags: true
  });

  this.screen.append(this.homePanel);
  this.screen.append(this.awayPanel);

  this.homePanel.key(["up", "k"], () => {
  this.homePanel.scroll(-1);
  this.screen.render();
});

this.homePanel.key(["down", "j"], () => {
  this.homePanel.scroll(1);
  this.screen.render();
});

this.awayPanel.key(["up", "k"], () => {
  this.awayPanel.scroll(-1);
  this.screen.render();
});

this.awayPanel.key(["down", "j"], () => {
  this.awayPanel.scroll(1);
  this.screen.render();
});

  this.hide();
}

  update(match: Match): void {
    const { players } = match.statistics;
    const ratings = new Map(
      MatchRatingService.rateAll(match).map((rating) => [
        rating.playerId,
        rating.rating,
      ]),
    );

    this.homePanel.setLabel(` ${match.homeTeam.name} `);
    this.awayPanel.setLabel(` ${match.awayTeam.name} `);

    this.homePanel.setContent(
      this.renderTeamPlayers(
        match.homeTeam.players,
        match.homeTeamState.playerStates,
        players,
        ratings,
      ),
    );

    this.awayPanel.setContent(
      this.renderTeamPlayers(
        match.awayTeam.players,
        match.awayTeamState.playerStates,
        players,
        ratings,
      ),
    );

    this.screen.render();
  }

  private renderTeamPlayers(
    teamPlayers: Match["homeTeam"]["players"],
    playerStates: Match["homeTeamState"]["playerStates"],
    statistics: Match["statistics"]["players"],
    ratings: ReadonlyMap<string, number>,
  ): string {
    const columns = [
      this.pad("PLAYER", 22),
      this.pad("G", 3),
      this.pad("A", 3),
      this.pad("CC", 4),
      this.pad("SH", 4),
      this.pad("SOT", 4),
      this.pad("xG", 5),
      this.pad("PASS", 9),
      this.pad("CLR", 5),
      this.pad("TKL", 9),
      this.pad("INT", 5),
      this.pad("DRI", 5),
      this.pad("BL", 3),
      this.pad("SV", 5),
      this.pad("FC/FS", 6),
      this.pad("YC/RC", 5),
      this.pad("OFF", 3),
      this.pad("STA", 4),
      this.pad("RAT", 4),
    ].join(" ");

    const separator = "─".repeat(columns.length);

    const rows = teamPlayers.map((player) => {
      const stats = statistics[player.id] ?? this.emptyStats();
      const playerState = playerStates[player.id];
      if (!playerState) {
        throw new Error(`Missing match state for player: ${player.id}`);
      }
      const rating = ratings.get(player.id);
      if (rating === undefined) {
        throw new Error(`Missing match rating for player: ${player.id}`);
      }

      const playerRow = [
          this.pad(`${player.position} ${player.name}`, 22),
          this.pad(String(stats.goals), 3),
          this.pad(String(stats.assists), 3),
          this.pad(String(stats.chancesCreated), 4),
          this.pad(String(stats.shots), 4),
          this.pad(String(stats.shotsOnTarget), 4),
          this.pad(stats.xg.toFixed(2), 5),
          this.pad(`${stats.passesCompleted}/${stats.passesAttempted}`, 9),
          this.pad(`${stats.clearancesWon}/${stats.clearances}`, 5),
          this.pad(`${stats.tacklesWon}/${stats.tacklesAttempted}`, 9),
          this.pad(String(stats.interceptions), 5),
          this.pad(String(stats.dribblesWon), 5),
          this.pad(String(stats.blocks), 2),
          this.pad(String(stats.saves), 5),
          this.pad(`${stats.foulsCommitted}/${stats.foulsSuffered}`, 6),
          this.pad(`${stats.yellowCards}/${stats.redCards}`, 5),
          this.pad(String(stats.offsides), 3),
          this.pad(`${Math.round(playerState.stamina)}%`, 4),
          this.colorRating(rating),
        ].join(" ");
      return playerRow;
    });

    return [
      columns,
      separator,
      ...rows,
    ].join("\n");
  }

  private emptyStats() {
    return createPlayerStatistics();
  }

  private colorRating(rating: number): string {
  const text = this.pad(rating.toFixed(1), 4);

  if (rating < 3) return `{#ff0000-fg}${text}{/#ff0000-fg}`; // Dark red
  if (rating < 4) return `{#ff3333-fg}${text}{/#ff3333-fg}`; // Red
  if (rating < 5) return `{#ff5555-fg}${text}{/#ff5555-fg}`; // Light red
  if (rating < 5.5) return `{#ff8844-fg}${text}{/#ff8844-fg}`; // Red-orange
  if (rating < 6) return `{#ff9933-fg}${text}{/#ff9933-fg}`; // Orange
  if (rating < 6.5) return `{#ffcc33-fg}${text}{/#ffcc33-fg}`; // Golden
  if (rating < 7) return `{#e6e64c-fg}${text}{/#e6e64c-fg}`; // Yellow
  if (rating < 7.5) return `{#b5e550-fg}${text}{/#b5e550-fg}`; // Yellow-green
  if (rating < 8) return `{#80d65b-fg}${text}{/#80d65b-fg}`; // Light green
  if (rating < 8.5) return `{#4dcc70-fg}${text}{/#4dcc70-fg}`; // Green
  if (rating < 9) return `{#33cc99-fg}${text}{/#33cc99-fg}`; // Emerald
  if (rating < 9.5) return `{#33ccbb-fg}${text}{/#33ccbb-fg}`; // Teal
  return `{#33ccff-fg}${text}{/#33ccff-fg}`; // Cyan
}

  private pad(value: string, width: number): string {
    return value.length > width
      ? value.slice(0, width)
      : value.padEnd(width);
  }

  show(): void {
    this.homePanel.show();
    this.awayPanel.show(); 1122
    this.screen.render();
  }

  hide(): void {
    this.homePanel.hide();
    this.awayPanel.hide();
  }
}