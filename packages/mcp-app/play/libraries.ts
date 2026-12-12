// The libraries a card plays with: those it was made with, from the pack or from the folders earlier
// packs had, which the libraries package keeps (design/mcp.md, *The play page*). No DOM.

import type { PackLibrary } from '@missing-elements/h5p-libraries'

/** A pack as the player and h5p-author take it: what plays, and that with what an H5P site's upload check wants. */
export interface Packs {
  play: { libraries: PackLibrary[] }
  install: { libraries: PackLibrary[] }
}

/** A library folder, as a card names one: `H5P.QuestionSet-1.21`. */
export const FOLDER = /^[A-Za-z0-9._-]{1,64}-\d{1,4}\.\d{1,4}$/

/** The most folders a card names: a package plays with a few dozen at most. */
export const MOST_FOLDERS = 500

/**
 * What a card made before cards named their libraries was made with: pack 1.1.3's, the same minors as
 * 1.1.1's and 1.1.2's, which every such card had (h5p-mcp-app 0.1.0 to 0.5.6).
 */
export const MADE_BEFORE: readonly string[] = (
  "FontAwesome-4.5 H5P.AFrame-1.0 H5P.AFrameAR-3.1 H5P.AFrameOrbitControls-1.3 H5P.ARScavenger-1.4 " +
  "H5P.Accordion-1.0 H5P.AdvancedBlanks-1.2 H5P.AdvancedText-1.1 H5P.AdventCalendar-0.3 " +
  "H5P.Agamotto-1.6 H5P.ArithmeticQuiz-1.1 H5P.Audio-1.5 H5P.AudioRecorder-1.0 H5P.Blanks-1.14 " +
  "H5P.BranchingQuestion-1.0 H5P.BranchingScenario-1.11 H5P.CKEditor-1.0 H5P.Chart-1.2 " +
  "H5P.Collage-0.3 H5P.Column-1.22 H5P.Components-1.0 H5P.ContinuousText-1.2 H5P.Cornell-0.3 " +
  "H5P.CoursePresentation-1.27 H5P.Crossword-0.5 H5P.Dialogcards-1.9 H5P.Dictation-1.3 " +
  "H5P.DocumentExportPage-1.5 H5P.DocumentationTool-1.8 H5P.DragNBar-1.5 H5P.DragNDrop-1.1 " +
  "H5P.DragNResize-1.2 H5P.DragQuestion-1.15 H5P.DragText-1.10 H5P.Essay-1.5 " +
  "H5P.ExportableTextArea-1.3 H5P.FindTheWords-1.4 H5P.Flashcards-1.7 H5P.FontIcons-1.0 " +
  "H5P.FreeTextQuestion-1.0 H5P.GameMap-1.5 H5P.GoToQuestion-1.3 H5P.GoToScene-0.1 " +
  "H5P.GoalsAssessmentPage-1.4 H5P.GoalsPage-1.5 H5P.GuessTheAnswer-1.5 H5P.GuidedTour-1.0 " +
  "H5P.IFrameEmbed-1.0 H5P.IVHotspot-1.2 H5P.Image-1.1 H5P.ImageHotspotQuestion-1.8 " +
  "H5P.ImageHotspots-1.11 H5P.ImageJuxtaposition-1.5 H5P.ImageMultipleHotspotQuestion-1.0 " +
  "H5P.ImagePair-1.4 H5P.ImageSequencing-1.1 H5P.ImageSlide-1.1 H5P.ImageSlider-1.1 " +
  "H5P.InfoWall-0.4 H5P.InteractiveBook-1.15 H5P.InteractiveVideo-1.28 H5P.JoubelUI-1.3 " +
  "H5P.KewArCode-1.2 H5P.Link-1.3 H5P.MarkTheWords-1.11 H5P.MaterialDesignIcons-1.0 " +
  "H5P.MathDisplay-1.0 H5P.MemoryGame-1.3 H5P.MultiChoice-1.16 H5P.MultiMediaChoice-0.3 H5P.Nil-1.0 " +
  "H5P.OpenEndedQuestion-1.0 H5P.PersonalityQuiz-1.0 H5P.Question-1.5 H5P.QuestionSet-1.21 " +
  "H5P.Questionnaire-1.3 H5P.Row-1.3 H5P.RowColumn-1.3 H5P.Shape-1.0 H5P.SimpleMultiChoice-1.1 " +
  "H5P.SingleChoiceSet-1.11 H5P.SortParagraphs-0.11 H5P.SoundJS-1.0 H5P.SpeakTheWords-1.5 " +
  "H5P.SpeakTheWordsSet-1.3 H5P.StandardPage-1.5 H5P.StructureStrip-1.0 H5P.Summary-1.10 " +
  "H5P.Table-1.2 H5P.Text-1.1 H5P.TextInputField-1.2 H5P.TextUtilities-1.3 H5P.ThreeImage-0.5 " +
  "H5P.ThreeJS-1.0 H5P.ThreeSixty-0.3 H5P.Timeline-1.1 H5P.Timer-0.4 H5P.Transition-1.0 " +
  "H5P.TrueFalse-1.8 H5P.TwitterUserFeed-1.0 H5P.Video-1.6 Shepherd-1.0 TimelineJS-1.1 " +
  "flowplayer-1.0 jQuery.ui-1.10 "
).trim().split(' ')

const key = (library: PackLibrary): string => `${library.machineName} ${library.majorVersion}`

/**
 * The pack with each library the folders name at that minor, from `earlier` where the pack no longer
 * has it, and every earlier folder beside; `null` where the pack already plays each at its minor.
 */
export function pinned(install: readonly PackLibrary[], earlier: readonly PackLibrary[], folders: readonly string[]): Packs | null {
  const known = new Map<string, PackLibrary>()
  for (const library of [...earlier, ...install]) known.set(library.folder, library)
  // The newest minor named of each major, as a pack plays the newest of those it has.
  const wanted = new Map<string, number>()
  for (const folder of folders) {
    const library = known.get(folder)
    if (library) wanted.set(key(library), Math.max(wanted.get(key(library)) ?? -1, library.minorVersion))
  }
  const newest = newestOf(install)
  if ([...wanted].every(([name, minor]) => newest.get(name) === minor)) return null
  const all = [...install, ...earlier.filter((library) => !install.some(({ folder }) => folder === library.folder))]
  const kept = all.filter((library) => !(library.minorVersion > (wanted.get(key(library)) ?? Infinity)))
  // Carried for the upload check alone, as the libraries package marks it: an editor library or an older minor.
  const top = newestOf(kept)
  const marked = kept.map(({ installOnly: _, ...library }): PackLibrary => library.machineName.startsWith('H5PEditor.') || library.minorVersion < top.get(key(library))! ? { ...library, installOnly: true } : library)
  return { play: { libraries: marked.filter((library) => !library.installOnly) }, install: { libraries: marked } }
}

function newestOf(libraries: readonly PackLibrary[]): Map<string, number> {
  const newest = new Map<string, number>()
  for (const library of libraries) newest.set(key(library), Math.max(newest.get(key(library)) ?? -1, library.minorVersion))
  return newest
}
