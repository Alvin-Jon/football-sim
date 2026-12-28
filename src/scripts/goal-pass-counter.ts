import { availableParallelism } from "node:os";
import { Worker } from "node:worker_threads";

interface GoalSummary {
  minute: number;
  second: number;
  teamName: string;
  scorerName: string;
  assistName: string | null;
  passesBeforeGoal: number;
}

interface MatchSummary {
  matchNumber: number;
  homeTeamName: string;
  awayTeamName: string;
  homeScore: number;
  awayScore: number;
  goals: GoalSummary[];
}

interface MatchJob {
  matchNumber: number;
  seed: number;
}

const MATCH_COUNT = Number(process.argv[2] ?? 15);
const BASE_SEED = Number(process.argv[3] ?? 1);
const WORKER_URL = new URL(
  import.meta.url.endsWith(".ts")
    ? "./goal-pass-counter.boot.mjs"
    : "./goal-pass-counter.worker.js",
  import.meta.url,
);

function runMatches(
  jobs: MatchJob[],
  workerCount: number,
): Promise<MatchSummary[]> {
  return new Promise((resolve, reject) => {
    const results = new Array<MatchSummary>(jobs.length);
    const workers: Worker[] = [];
    let nextJob = 0;
    let completed = 0;
    let settled = false;

    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      void Promise.all(workers.map((worker) => worker.terminate())).then(() => {
        if (error) reject(error);
        else resolve(results);
      });
    };

    const dispatch = (worker: Worker, activeMatch: { number: number | null }) => {
      if (nextJob >= jobs.length) return;
      const job = jobs[nextJob];
      if (!job) return;
      nextJob++;
      activeMatch.number = job.matchNumber;
      worker.postMessage(job);
    };

    for (let index = 0; index < workerCount; index++) {
      const worker = new Worker(WORKER_URL);
      workers.push(worker);
      const activeMatch = { number: null as number | null };

      worker.on("message", (result: MatchSummary) => {
        activeMatch.number = null;
        results[result.matchNumber - 1] = result;
        completed++;

        if (completed === jobs.length) finish();
        else dispatch(worker, activeMatch);
      });

      worker.on("error", (error) => {
        finish(
          new Error(
            `Goal-pass worker failed on match ${activeMatch.number ?? "startup"}`,
            { cause: error },
          ),
        );
      });

      worker.on("exit", (code) => {
        if (!settled) {
          finish(
            new Error(
              `Goal-pass worker exited unexpectedly with code ${code}`,
            ),
          );
        }
      });

      dispatch(worker, activeMatch);
    }
  });
}

async function main(): Promise<void> {
  if (!Number.isInteger(MATCH_COUNT) || MATCH_COUNT <= 0) {
    throw new Error("Match count must be a positive integer");
  }
  if (!Number.isInteger(BASE_SEED)) {
    throw new Error("Base seed must be an integer");
  }

  const jobs = Array.from({ length: MATCH_COUNT }, (_, index) => ({
    matchNumber: index + 1,
    seed: BASE_SEED + index,
  }));
  const workerCount = Math.max(
    1,
    Math.min(availableParallelism() - 1, jobs.length),
  );
  const results = await runMatches(jobs, workerCount);
  let totalGoals = 0;
  let totalPassesBeforeGoals = 0;

  console.log(
    `Goal pass counter: ${MATCH_COUNT} Bayview vs Manfield matches (${workerCount} workers)`,
  );

  for (const result of results) {
    console.log(
      `\nMatch ${result.matchNumber}: ${result.homeTeamName} ${result.homeScore}-${result.awayScore} ${result.awayTeamName}`,
    );

    if (result.goals.length === 0) {
      console.log("  No goals");
      continue;
    }

    for (const goal of result.goals) {
      const time = `${goal.minute}:${String(goal.second).padStart(2, "0")}`;
      const assist = goal.assistName ? ` (assist: ${goal.assistName})` : "";
      console.log(
        `  ${time} ${goal.teamName} - ${goal.scorerName}${assist} - shared counter at goal: ${goal.passesBeforeGoal}`,
      );
      totalGoals++;
      totalPassesBeforeGoals += goal.passesBeforeGoal;
    }
  }

  console.log(
    `\nTotal: ${MATCH_COUNT} matches, ${totalGoals} goals; sum of counter snapshots at goals: ${totalPassesBeforeGoals}`,
  );
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
