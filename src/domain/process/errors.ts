/**
 * Domain: failures the process lifecycle can produce.
 *
 * Plain `Error` subclasses with a `_tag`, so the application layer can lift
 * them into Effect failures without the domain depending on Effect.
 */

export abstract class ProcessDomainError extends Error {
  abstract readonly _tag: string;

  protected constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = new.target.name;
  }
}

export class ProcessNotFoundError extends ProcessDomainError {
  readonly _tag = "ProcessNotFound";

  constructor(readonly id: string) {
    super(`Process not found: ${id}`);
  }
}

export class ProcessNotRunningError extends ProcessDomainError {
  readonly _tag = "ProcessNotRunning";

  constructor(readonly id: string) {
    super(`Process is not running: ${id}`);
  }
}

export class SpawnFailedError extends ProcessDomainError {
  readonly _tag = "SpawnFailed";

  constructor(
    readonly command: string,
    options?: { cause?: unknown },
  ) {
    super(`Failed to spawn command: ${command}`, options);
  }
}

export class KillFailedError extends ProcessDomainError {
  readonly _tag = "KillFailed";

  constructor(
    readonly id: string,
    readonly reason: string,
    options?: { cause?: unknown },
  ) {
    super(`Failed to stop ${id}: ${reason}`, options);
  }
}
