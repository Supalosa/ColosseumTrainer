import type { Problem } from "../../src/solver/solver";
import { runSolve } from "./runSolve";

self.onmessage = ({ data }: MessageEvent<Problem>) => self.postMessage(runSolve(data));
