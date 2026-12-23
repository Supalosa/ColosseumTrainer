import { frames } from "../../src/solver/frames";
import type { Frame } from "../../src/solver/frames";
import { solve } from "../../src/solver/solver";
import type { Problem, SolveResult } from "../../src/solver/solver";

export type Outcome = Pick<SolveResult, "status"> & {
  ms: number;
  ticks: number;
  clicks: number;
  /** Null when there is no solution. */
  frames: Frame[] | null;
};
export type Reply = { outcome: Outcome } | { error: string };

export function runSolve(problem: Problem): Reply {
  try {
    const { status, solution, stats } = solve(problem);
    return {
      outcome: {
        status,
        ms: stats.ms,
        ticks: solution?.ticks ?? 0,
        clicks: solution?.clicks ?? 0,
        frames: solution && frames(problem, solution),
      },
    };
  } catch (error) {
    return { error: (error as Error).message };
  }
}
