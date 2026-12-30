import blessed from "blessed";

import type { MatchInitializationService } from "../../modules/football-simulation/services/match-initialization.service.js";
import { MatchRatingService } from "../../modules/football-simulation/services/match-rating.service.js";
import { createPlayerStatistics } from "../../modules/football-simulation/types/statistics.types.js";

type Match = ReturnType<typeof MatchInitializationService.initialize>;

type BenchPlayer = {
  id: string;
  name: string;
  position: Match["homeTeam"]["players"][number]["position"];
  available?: boolean;
};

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

  update(
    match: Match,
    benches: { home: BenchPlayer[]; away: BenchPlayer[] } = {
      home: [],
      away: [],
    },
  ): void {
    const { players } = match.statistics;
    const ratings = new Map(
      MatchRatingService.rateAll(match).map((rating) => [
        rating.playerId,
        rating.rating,
      ]),
    );

    this.homePanel.setLabel(` ${match.homeTeam.name} `);
    this.awayPanel.setLabel(` ${match.awayTeam.name} `);

    const homeScroll = this.homePanel.getScroll();
    const awayScroll = this.awayPanel.getScroll();
    this.homePanel.setContent(
      this.renderTeamPlayers(
        match.homeTeam.players,
        match.homeTeam.formation.slots,
        match.homeTeamState.playerStates,
        players,
        ratings,
        benches.home,
      ),
    );

    this.awayPanel.setContent(
      this.renderTeamPlayers(
        match.awayTeam.players,
        match.awayTeam.formation.slots,
        match.awayTeamState.playerStates,
        players,
        ratings,
        benches.away,
      ),
    );
    this.homePanel.scrollTo(homeScroll);
    this.awayPanel.scrollTo(awayScroll);

    this.screen.render();
  }

  private renderTeamPlayers(
    teamPlayers: Match["homeTeam"]["players"],
    formationSlots: Match["homeTeam"]["formation"]["slots"],
    playerStates: Match["homeTeamState"]["playerStates"],
    statistics: Match["statistics"]["players"],
    ratings: ReadonlyMap<string, number>,
    bench: BenchPlayer[],
  ): string {
    const columns = [
      this.pad("PLAYER", 22),
      this.pad("G", 3),
      this.pad("A", 3),
      this.pad("CC", 4),
      this.pad("SH", 4),
      this.pad("SOT", 4),
      this.pad("xG", 5),
      this.pad("PASS", 4),
      this.pad("CLR", 4),
      this.pad("TKL", 4),
      this.pad("INT", 4),
      this.pad("DRI", 4),
      this.pad("BL", 3),
      this.pad("SV", 4),
      this.pad("FC/FS", 6),
      this.pad("YC/RC", 5),
      this.pad("OFF", 3),
      this.pad("Mins", 5),
      this.pad("STA", 4),
      this.pad("RAT", 4),
    ].join(" ");

    const separator = "─".repeat(columns.length);

    const renderRow = (player: BenchPlayer): string => {
      const stats = statistics[player.id] ?? this.emptyStats();
      const playerState = playerStates[player.id];
      const rating = ratings.get(player.id);

      return [
        this.pad(
          `${player.available === false ? "OUT " : ""}${player.position} ${player.name}`,
          22,
        ),
        this.pad(String(stats.goals), 3),
        this.pad(String(stats.assists), 3),
        this.pad(String(stats.chancesCreated), 4),
        this.pad(String(stats.shots), 4),
        this.pad(String(stats.shotsOnTarget), 4),
        this.pad(stats.xg.toFixed(2), 5),
        this.pad(String(stats.passesCompleted), 4),
        this.pad(String(stats.clearancesWon), 4),
        this.pad(String(stats.tacklesWon), 4),
        this.pad(String(stats.interceptions), 4),
        this.pad(String(stats.dribblesWon), 4),
        this.pad(String(stats.blocks), 3),
        this.pad(String(stats.saves), 4),
        this.pad(`${stats.foulsCommitted}/${stats.foulsSuffered}`, 6),
        this.pad(`${stats.yellowCards}/${stats.redCards}`, 5),
        this.pad(String(stats.offsides), 3),
        this.pad(String(Math.round(stats.minutesPlayed)), 5),
        this.pad(playerState ? `${Math.round(playerState.stamina)}%` : "-", 4),
        rating === undefined ? this.pad("-", 4) : this.colorRating(rating),
      ].join(" ");
    };

    const playersByPosition = new Map<string, (typeof teamPlayers)[number][]>();
    for (const player of teamPlayers) {
      const players = playersByPosition.get(player.position) ?? [];
      players.push(player);
      playersByPosition.set(player.position, players);
    }

    const orderedPlayers = formationSlots.flatMap((slot) => {
      const player = playersByPosition.get(slot.position)?.shift();
      return player ? [player] : [];
    });
    const orderedIds = new Set(orderedPlayers.map((player) => player.id));
    const rows = [
      ...orderedPlayers,
      ...teamPlayers.filter((player) => !orderedIds.has(player.id)),
    ].map((player) => {
      const playerState = playerStates[player.id];
      if (!playerState) {
        throw new Error(`Missing match state for player: ${player.id}`);
      }
      return renderRow(player);
    });

    if (bench.length > 0) {
      rows.push(this.pad("BENCH", columns.length));
      rows.push(...bench.map(renderRow));
    }

    return [columns, separator, ...rows].join("\n");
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