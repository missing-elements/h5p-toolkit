/**
 * A load's awaits: `step(await promise)` hands the value on, or throws the signal's reason once it
 * has aborted. Checked in the turn the await resumes in, so no later abort slips between the two.
 */
export function abortable(signal: AbortSignal): <T>(value: T) => T {
  return (value) => {
    signal.throwIfAborted()
    return value
  }
}
