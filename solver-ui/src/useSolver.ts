import { useCallback, useEffect, useRef, useState } from "react";
import type { Problem } from "../../src/solver/solver";
import type { Reply } from "./runSolve";
import { runSolve } from "./runSolve";

/** Runs solves off the main thread, one at a time. */
export function useSolver(onReply: (reply: Reply) => void) {
  const worker = useRef<Worker | null>(null);
  const reply = useRef(onReply);
  reply.current = onReply;
  const [solving, setSolving] = useState(false);

  const cancel = useCallback(() => {
    worker.current?.terminate();
    worker.current = null;
    setSolving(false);
  }, []);
  useEffect(() => cancel, [cancel]);

  const start = useCallback((problem: Problem) => {
    setSolving(true);
    const finish = (result: Reply) => {
      setSolving(false);
      reply.current(result);
    };
    // Where workers are not allowed, solve here instead: the page freezes meanwhile but it still works.
    const solveHere = () => {
      worker.current = null;
      setTimeout(() => finish(runSolve(problem)), 50);
    };
    try {
      // Kept between solves, because building the arena's path tables takes a moment.
      worker.current ??= new Worker(new URL("./solver.worker.ts", import.meta.url), { type: "module" });
      worker.current.onmessage = ({ data }: MessageEvent<Reply>) => finish(data);
      worker.current.onerror = solveHere;
      worker.current.postMessage(problem);
    } catch {
      solveHere();
    }
  }, []);

  return { solving, start, cancel };
}
