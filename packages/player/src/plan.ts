/**
 * `@missing-elements/h5p-offline-player/plan`: the library rules for author (#106) and embed (#109), and
 * the JSON limit (#382), the theme colour (#379); free of zip.js. Not in docs/compatibility.md: depend on an exact version.
 */

export { addonPatterns, dependenciesIn, librariesNamedIn, textMatches, type LibraryDependency, type PackageManifest } from './shared/content-libraries.js'
export {
  findMissingLibraries,
  indexLibraryFolders,
  libraryFolderNames,
  olderThanAsked,
  parseLibraryFolder,
  reachableFolder,
  resolveLibraryFolder,
  walkDependencies,
  type LibraryFolder
} from './shared/library-folders.js'
export { PARSED_MAX_SIZE } from './shared/constants.js'
export { packLibrariesIn } from './shared/pack.js'
export { themeColor } from './shared/theme.js'
export { ownLibraries, planPack, type OwnLibrary, type PlanInput, type ProvidedLibrary } from './sw/pack-plan.js'
export type { DowngradedLibrary, PackDependency, PackLibrary, PackPart, PackPlan, RefreshedLibrary } from './shared/protocol.js'
