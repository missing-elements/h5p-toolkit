// Written by scripts/parts.mjs. Do not edit; run `pnpm parts` in packages/libraries.

/** A library's steps, by major and then by the minor each moves content to: `(params, finished, extras)`, or `{ contentUpgrade }`. */
export type UpgradeSteps = Record<string, Record<string, unknown>>

/** Each part's `upgrades.js` by folder: a function that runs it, given what it takes of `H5P`; `null` where a part has none. */
export declare const upgrades: Record<string, ((H5P: object) => UpgradeSteps | undefined) | null>
