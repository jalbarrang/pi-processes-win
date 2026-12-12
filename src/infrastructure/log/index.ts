import { Effect, Layer } from "effect";

import { Logs } from "../../application/ports";
import { ProcessLogStore } from "./process-log-store";

export const logsLayer = (store: ProcessLogStore): Layer.Layer<Logs> =>
  Layer.succeed(Logs, store);

export const defaultLogsLayer: Layer.Layer<Logs> = Layer.effect(
  Logs,
  Effect.sync(() => new ProcessLogStore()),
);
