import { availableParallelism } from "node:os";
import { Worker } from "node:worker_threads";
import type { MatchRatingService } from "../../modules/football-simulation/services/match-rating.service.js";
import type { MatchState } from "../../modules/football-simulation/types/match.types.js";
import type { Team } from "../../modules/football-simulation/types/team.types.js";
import type { PlayerConditioningUpdate } from "../../modules/football-simulation/services/player-conditioning.service.js";
import type { ImportedPlayer } from "../../db/real_players/import-players.js";

export interface MatchJob {
  matchId: string;
  seed: number;
  home: Team;
  away: Team;
  neutralVenue?: boolean;
  managerBrain?: boolean;
  homeSquad?: ImportedPlayer[];
  awaySquad?: ImportedPlayer[];
}

// Only plain data crosses the thread boundary.
export interface MatchResult {
  matchId: string;
  statistics: MatchState["statistics"];
  events: MatchState["events"];
  referee: MatchState["referee"];
  sentOffPlayerIds: string[];
  startingPlayerIds: string[];
  benchPlayerIds: string[];
  ratings: ReturnType<typeof MatchRatingService.rateAll>;
  conditioningByPlayer: Record<string, PlayerConditioningUpdate>;
}

interface RunOptions {
  workers?: number | undefined;
  onResult?: (result: MatchResult, done: number, total: number) => void;
}

// Under tsx the worker is loaded through a small .mjs file; compiled, directly.
const WORKER_URL = new URL(
  import.meta.url.endsWith(".ts")
    ? "./match-worker.boot.mjs"
    : "./match.worker.js",
  import.meta.url,
);

/** Plays all jobs in parallel. Results come back in the same order as the jobs. */
export function runFixtures(
  jobs: MatchJob[],
  options: RunOptions = {},
): Promise<MatchResult[]> {
  if (jobs.length === 0) return Promise.resolve([]);

  // Leave one core free for the main thread.
  const size = Math.max(
    1,
    Math.min(options.workers ?? availableParallelism() - 1, jobs.length),
  );

  return new Promise((resolve, reject) => {
    const results = new Array<MatchResult>(jobs.length);
    const workers: Worker[] = [];
    let next = 0;
    let done = 0;
    let settled = false;

    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      void Promise.all(workers.map((worker) => worker.terminate())).then(() =>
        error ? reject(error) : resolve(results),
      );
    };

    for (let i = 0; i < size; i++) {
      const worker = new Worker(WORKER_URL);
      workers.push(worker);
      let current = -1;

      const dispatch = () => {
        if (next >= jobs.length) return;
        current = next++;
        worker.postMessage(jobs[current]);
      };

      worker.on("message", (result: MatchResult) => {
        results[current] = result;
        done++;
        options.onResult?.(result, done, jobs.length);
        if (done === jobs.length) finish();
        else dispatch();
      });
      worker.on("error", (error) =>
        finish(
          new Error(`Match ${jobs[current]?.matchId} failed`, { cause: error }),
        ),
      );
      worker.on("exit", (code) =>
        finish(new Error(`Worker stopped unexpectedly (code ${code})`)),
      );

      dispatch();
    }
  });
}