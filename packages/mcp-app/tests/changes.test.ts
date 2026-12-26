import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildPackage, openPack } from '@missing-elements/h5p-author'
import { changedPackage, readSaved } from '@missing-elements/h5p-author/browser'
import { describe, expect, it } from 'vitest'
import { png } from '../../author/tests/helpers/media'
import { entriesOf } from '../../author/tests/helpers/repack'
import { applyChanges, checkChanges, findingsOf, markOf, pathOf, pathText, viewOf, type Change } from '../lib/changes.mjs'

/**
 * A chat's changes to a person's .h5p (h5p_edit), with no browser: their form as the server checks
 * it, how the page applies them to the package's two files and writes it back, what its check finds.
 */

const META = { language: 'en', license: 'U', authors: [{ name: 'Unknown', role: 'Author' }] }
/** Two files as a Drag and Drop saves them, cut down: the places a model counts wrong are in lists. */
const saved = () => ({
  manifest: { title: 'Der Stickstoffkreislauf', mainLibrary: 'H5P.DragQuestion' },
  content: {
    question: {
      task: {
        dropZones: [{ label: '<div>01</div>\n', correctElements: ['0'] }, { label: '<div>17</div>\n', correctElements: ['1'] }, { label: '<div>02</div>\n', correctElements: ['2'] }],
        elements: [{ alt: 'Puzzleteil 1' }, { alt: 'Puzzleteil 17' }, { alt: 'Puzzleteil 2' }]
      }
    },
    l10n: { checkAnswer: 'Check', tryAgain: 'Retry the Stickstoffkreislauf' }
  }
})
const kept = (changes: unknown[]) => {
  const checked = checkChanges(changes)
  expect(checked.problems).toEqual([])
  return checked.changes as Change[]
}

describe('a text\'s fingerprint', () => {
  it('is FNV-1a of its UTF-16 units, 8 hex digits however many zeros lead: the card writes the same', () => {
    expect([markOf(''), markOf('a'), markOf('foobar')]).toEqual(['811c9dc5', 'e40c292c', 'bf9cf968'])
    expect(markOf('{"h5p":{"title":"Rivers 695"}}')).toBe('00112f1d')
    expect(markOf('{"h5p":{"title":"Lakes"}}')).not.toBe(markOf('{"h5p":{"title":"Rivers"}}'))
  })
})

describe('a change\'s path', () => {
  it('is read as the chat writes it, a JSON Pointer, or a check\'s params', () => {
    expect(pathOf('content.question.task.dropZones[1].label')).toEqual(['content', 'question', 'task', 'dropZones', 1, 'label'])
    expect(pathOf('/content/question/task/dropZones/1/label')).toEqual(['content', 'question', 'task', 'dropZones', 1, 'label'])
    expect(pathOf('params.question.task.elements[-]')).toEqual(['content', 'question', 'task', 'elements', '-'])
    expect(pathOf('content["odd.key"].x')).toEqual(['content', 'odd.key', 'x'])
    // A field of h5p.json a source writes at its top is named alone too.
    expect(pathOf('title')).toEqual(['h5p', 'title'])
    expect(pathOf('/h5p.json/title')).toEqual(['h5p', 'title'])
    expect(pathOf('h5p.json.title')).toEqual(['h5p', 'title'])
    // A pointer's segment with a leading zero is a field's name, as JSON Pointer has it.
    expect(pathOf('/content/x/01')).toEqual(['content', 'x', '01'])
    for (const nowhere of ['nowhere.x', 'content..x', 'content.a[', '', 42, null, 'content.__proto__.x', '/content/constructor/prototype']) expect(pathOf(nowhere)).toBeNull()
    // Written back and read again as the same keys, a name with a dot, a bracket or a quote too.
    for (const keys of [['content', 'odd.key', 'x'], ['content', 'a"].b["x', 3], ['content', "it's", 'a/b~c'], ['h5p', 'title']]) expect(pathOf(pathText(keys))).toEqual(keys)
  })
})

describe('the changes a call carries', () => {
  it('are refused for their form, each by its place in the list, and none is kept then', () => {
    expect(checkChanges('all of it')).toEqual({ changes: [], problems: [{ path: 'changes', message: 'is not a list of changes' }] })
    expect(checkChanges(Array(201).fill({ op: 'remove', path: 'h5p.title' })).problems[0]!.message).toBe('holds 201 changes, and a call takes at most 200')
    // Too deep for a stack, too long, or with a key that reaches a prototype: refused, not thrown on.
    let deep: unknown = 1
    for (let i = 0; i < 100_000; i++) deep = [deep]
    expect(checkChanges([{ op: 'set', path: 'content.x', value: deep }]).problems).toEqual([{ path: 'changes', message: 'nests deeper than 32 levels' }])
    expect(checkChanges([{ op: 'set', path: 'content.x', value: JSON.parse('{"__proto__":{"polluted":1}}') }]).problems).toEqual([{ path: 'changes', message: 'holds the key __proto__, which no H5P content has' }])
    expect(checkChanges([{ op: 'replace', path: 'h5p.title', new: 'x'.repeat(300_000) }]).problems[0]!.message).toMatch(/^is 300,0\d\d characters written out, and a call takes at most 262,144/)
    // A field given as null is one left out, as a model writes an optional one.
    expect(checkChanges([{ op: 'replace', path: 'h5p.title', old: null, new: 'T', all: null }])).toEqual({ changes: [{ op: 'replace', path: 'h5p.title', new: 'T' }], problems: [] })
    const { changes, problems } = checkChanges([
      { op: 'remove', path: 'h5p.title' },
      { op: 'replace', path: 'h5p.title', old: '', new: 'x' },
      { op: 'set', path: 'h5p.title' },
      { op: 'remove', path: 'content.list[-]' }
    ])
    expect(changes).toEqual([])
    expect(problems.map((problem) => problem.path)).toEqual(['changes[1].old', 'changes[2].value', 'changes[3].path'])
  })
})

describe('the changes applied to a package\'s two files', () => {
  it('replace text in a text, or the whole text, and each time where asked', () => {
    const out = applyChanges(saved(), kept([
      { op: 'replace', path: 'h5p.title', old: 'Der ', new: '' },
      { op: 'replace', path: 'content.l10n.checkAnswer', new: 'Prüfen' },
      { op: 'replace', old: 'Stickstoffkreislauf', new: 'Kreislauf', all: true }
    ]))
    expect(out.failed).toEqual([])
    expect(out.saved.manifest.title).toBe('Kreislauf')
    expect(out.saved.content.l10n).toEqual({ checkAnswer: 'Prüfen', tryAgain: 'Retry the Kreislauf' })
    expect(out.applied).toBe(3)
  })

  it('find a text at a place counted wrong where one text alone holds it, and refuse one many hold', () => {
    // The zone labelled 17 is the second: a model that counted by its label named the 17th.
    const out = applyChanges(saved(), kept([
      { op: 'replace', path: 'content.question.task.dropZones[16].label', old: '<div>17</div>', new: 'Nitrat' },
      { op: 'replace', path: 'content.question.task.dropZones[0].label', old: '<div>', new: '<p>' }
    ]))
    expect((out.saved.content.question as any).task.dropZones[1].label).toBe('Nitrat\n')
    expect(out.did).toEqual([{ path: 'changes[0]', message: '"<div>17</div>" was not in content.question.task.dropZones[16].label: replaced in content.question.task.dropZones[1].label, the one text that holds it' }])
    // At its place once: replaced there, though other texts hold it too.
    expect((out.saved.content.question as any).task.dropZones[0].label).toBe('<p>01</div>\n')
    const many = applyChanges(saved(), kept([{ op: 'replace', path: 'content.l10n.checkAnswer', old: '</div>', new: '' }]))
    expect(many.failed).toEqual([{ path: 'changes[0]', message: '"</div>" is not in content.l10n.checkAnswer, and 3 texts elsewhere hold it: name the one' }])
  })

  it('set, add and remove, each at its place in the files as the chat was given them, and leave the person\'s files as they were', () => {
    const before = saved()
    const out = applyChanges(before, kept([
      { op: 'remove', path: 'content.question.task.dropZones[1]' },
      { op: 'remove', path: 'content.question.task.elements[1]' },
      // The third zone, as the chat counts: its element moves up one, which the field says.
      { op: 'set', path: 'content.question.task.dropZones[2].correctElements', value: ['1'] },
      { op: 'add', path: 'content.question.task.elements[-]', value: { alt: 'Puzzleteil 3' } },
      { op: 'add', path: 'content.question.task.elements[0]', value: { alt: 'Puzzleteil 0' } },
      { op: 'set', path: 'h5p.extraTitle', value: 'Neu' },
      { op: 'remove', path: 'content.l10n.tryAgain' }
    ]))
    expect(out.failed).toEqual([])
    const task = (out.saved.content.question as any).task
    expect(task.dropZones).toEqual([{ label: '<div>01</div>\n', correctElements: ['0'] }, { label: '<div>02</div>\n', correctElements: ['1'] }])
    expect(task.elements.map((element: { alt: string }) => element.alt)).toEqual(['Puzzleteil 0', 'Puzzleteil 1', 'Puzzleteil 2', 'Puzzleteil 3'])
    expect(out.saved.manifest.extraTitle).toBe('Neu')
    expect(out.saved.content.l10n).toEqual({ checkAnswer: 'Check' })
    expect(out.did).toEqual([
      { path: 'changes[0]', message: 'removed content.question.task.dropZones[1], which held "17"' },
      { path: 'changes[1]', message: 'removed content.question.task.elements[1], which held "Puzzleteil 17"' },
      { path: 'changes[6]', message: 'removed content.l10n.tryAgain, which held "Retry the Stickstoffkreislauf"' }
    ])
    expect(before).toEqual(saved())
  })

  it('count a list as the chat was given it, so one that failed or removed before moves no other', () => {
    const list = { manifest: { title: 'T' }, content: { list: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] } }
    const out = applyChanges(list, kept([
      { op: 'remove', path: 'content.list[20]' },
      { op: 'remove', path: 'content.list[3]' },
      { op: 'remove', path: 'content.list[6]' },
      { op: 'add', path: 'content.list[2]', value: 'X' },
      { op: 'add', path: 'content.list[2]', value: 'Y' },
      { op: 'set', path: 'content.list[4]', value: 'E' },
      { op: 'remove', path: 'content.list[3]' }
    ]))
    expect(out.saved.content.list).toEqual(['a', 'b', 'X', 'Y', 'c', 'E', 'f', 'h'])
    expect(out.failed).toEqual([{ path: 'changes[0]', message: 'content.list[20] is not in the file' }, { path: 'changes[6]', message: 'content.list[3] is not in the file' }])
    // The list's end as given stays its end once an item is removed.
    const ended = applyChanges({ manifest: {}, content: { items: ['A', 'B', 'C'] } }, kept([{ op: 'remove', path: 'content.items[2]' }, { op: 'add', path: 'content.items[3]', value: 'D' }]))
    expect({ items: ended.saved.content.items, failed: ended.failed }).toEqual({ items: ['A', 'B', 'D'], failed: [] })
  })

  it('find a text by its words only where a person reads it, never in what names a library or a file', () => {
    const quiz = { manifest: { title: 'Quiz', mainLibrary: 'H5P.Quiz' }, content: { image: { path: 'images/Quiz.png', mime: 'image/png' }, text: 'A Quiz, and a Quiz', media: { library: 'H5P.Quiz 1.0' } } }
    const out = applyChanges(quiz, kept([{ op: 'replace', old: 'Quiz', new: 'Test', all: true }]))
    expect(out.saved).toEqual({ manifest: { title: 'Test', mainLibrary: 'H5P.Quiz' }, content: { image: { path: 'images/Quiz.png', mime: 'image/png' }, text: 'A Test, and a Test', media: { library: 'H5P.Quiz 1.0' } } })
    expect(out.did).toEqual([{ path: 'changes[0]', message: 'replaced "Quiz" 3 times, in 2 texts' }])
    // A replace that would add more than 1 MiB to the texts is refused, reckoned before it is made.
    const long = applyChanges({ manifest: {}, content: { t: 'a'.repeat(400_000) } }, kept([{ op: 'replace', old: 'a', new: 'aaaa', all: true }]))
    expect(long.failed[0]!.message).toBe('would add 1,200,000 characters to the file\'s texts: replace less')
  })

  it('say each that does not apply, and apply the rest', () => {
    const out = applyChanges(saved(), kept([
      { op: 'set', path: 'content.nowhere.x', value: 1 },
      { op: 'add', path: 'content.l10n[0]', value: {} },
      { op: 'remove', path: 'content.question.task.elements[3]' },
      { op: 'replace', path: 'content.question', new: 'x' },
      { op: 'replace', path: 'h5p.title', old: 'Der', new: 'Die' }
    ]))
    expect(out.failed.map((problem) => problem.path)).toEqual(['changes[0]', 'changes[1]', 'changes[2]', 'changes[3]'])
    expect(out.failed[1]!.message).toBe('content.l10n[0]: what holds it is not a list')
    expect(out.saved.manifest.title).toBe('Die Stickstoffkreislauf')
    expect(out.applied).toBe(1)
    // A list's place written with a leading zero is no place: it is said, not taken as another item.
    const padded = applyChanges(saved(), kept([{ op: 'remove', path: '/content/question/task/elements/01' }]))
    expect({ applied: padded.applied, failed: padded.failed.length }).toEqual({ applied: 0, failed: 1 })
  })
})

describe('a change mended where it has one reading alone', () => {
  it('adds past a list\'s end, or sets there, at its end, and says so', () => {
    const list = { manifest: {}, content: { list: ['a', 'b', 'c'] } }
    const out = applyChanges(list, kept([
      { op: 'add', path: 'content.list[9]', value: 'D' },
      { op: 'set', path: 'content.list[-]', value: 'E' },
      { op: 'set', path: 'content.list[3]', value: 'F' },
      { op: 'remove', path: 'content.list[1]' },
      // A place a removal emptied is not past the end: which was meant is not known.
      { op: 'set', path: 'content.list[1]', value: 'B' }
    ]))
    expect(out.saved.content.list).toEqual(['a', 'c', 'D', 'E', 'F'])
    expect(out.did.slice(0, 3)).toEqual([
      { path: 'changes[0]', message: 'content.list[9] is past the list\'s end as the card gave it: added at its end' },
      { path: 'changes[1]', message: 'content.list[-] is past the list\'s end as the card gave it: added at its end' },
      { path: 'changes[2]', message: 'content.list[3] is past the list\'s end as the card gave it: added at its end' }
    ])
    expect(out.failed).toEqual([{ path: 'changes[4]', message: 'content.list[1]: the list has no such place; add puts a new one in a list' }])
  })

  it('writes as line breaks the \\n a change wrote as a backslash and an n, and leaves the file\'s own', () => {
    const file = { manifest: { title: 'Volcanoes' }, content: { textField: 'Old.', note: 'A.\\nB.\\nC.' } }
    const out = applyChanges(file, kept([
      { op: 'set', path: 'content.textField', value: 'Rock melts into *magma*.\\nMagma rises.\\nIt leaves through a *vent*.' },
      { op: 'replace', path: 'content.note', old: 'A.', new: 'Ash.' }
    ]))
    expect(out.saved.content.textField).toBe('Rock melts into *magma*.\nMagma rises.\nIt leaves through a *vent*.')
    // A text the file held so already, a change to it aside, is the file's own.
    expect(out.saved.content.note).toBe('Ash.\\nB.\\nC.')
    expect(out.did).toEqual([{ path: 'content.textField', message: 'had \\n as a backslash and an n where its lines break, as JSON escapes a line break twice: written as line breaks' }])
    expect(out.applied).toBe(2)
  })

  it('reads a text written as JSON escapes it as it reads, new too, and refuses one new it cannot read so', () => {
    const out = applyChanges(saved(), kept([
      { op: 'replace', path: 'content.question.task.dropZones[0].label', old: '<div>01</div>\\n', new: '<div>\\"01\\"</div>\\n' },
      { op: 'replace', path: 'content.question.task.dropZones[2].label', old: '<div>02</div>\\n', new: '<div>"02"</div>\n' }
    ]))
    const zones = (out.saved.content.question as any).task.dropZones
    expect(zones[0].label).toBe('<div>"01"</div>\n')
    expect(zones[2].label).toBe('<div>"02"</div>\n')
    expect(out.did).toEqual([
      { path: 'changes[0]', message: '"<div>01</div>\\\\n" is written as JSON escapes it: read as the text reads, and new so' },
      { path: 'changes[1]', message: '"<div>02</div>\\\\n" is written as JSON escapes it: read as the text reads, and new so' }
    ])
    // \theta in new, as LaTeX writes it, would read as a tab: new is not read so, and the change is said.
    const latex = applyChanges(saved(), kept([{ op: 'replace', path: 'content.question.task.dropZones[0].label', old: '<div>01</div>\\n', new: '<div>\\theta</div>\\n' }]))
    expect(latex.failed).toEqual([{ path: 'changes[0]', message: '"<div>01</div>\\\\n" is in no text of the file (write old and new as the text reads, " and a new line, not as JSON escapes them)' }])
    expect(latex.saved.content).toEqual(saved().content)
    // Read so at its place, it is changed there, not in another text that holds it as written.
    const two = { manifest: {}, content: { text: 'say "hi"', code: 'say \\"hi\\"' } }
    const here = applyChanges(two, kept([{ op: 'replace', path: 'content.text', old: 'say \\"hi\\"', new: 'say \\"bye\\"' }]))
    expect(here.saved.content).toEqual({ text: 'say "bye"', code: 'say \\"hi\\"' })
    expect(here.did).toEqual([{ path: 'changes[0]', message: '"say \\\\\\"hi\\\\\\"" is written as JSON escapes it: read as the text reads, and new so' }])
  })

  it('takes a replace a list says twice as done, as a list of every change so far may, and does one whose text is back', () => {
    const twice = { op: 'replace', path: 'h5p.title', old: 'Stickstoff', new: 'Stick' }
    const out = applyChanges(saved(), kept([twice, { op: 'replace', path: 'content.l10n.checkAnswer', new: 'Prüfen' }, twice]))
    expect(out.saved.manifest.title).toBe('Der Stickkreislauf')
    expect({ applied: out.applied, failed: out.failed }).toEqual({ applied: 3, failed: [] })
    expect(out.did).toEqual([{ path: 'changes[2]', message: 'is changes[0] again, which is done: nothing more changed' }])
    // Undone by a later change and asked again: its text is there, so it is done again.
    const back = applyChanges(saved(), kept([
      { op: 'replace', path: 'h5p.title', old: 'Der', new: 'Die' },
      { op: 'replace', path: 'h5p.title', old: 'Die', new: 'Der' },
      { op: 'replace', path: 'h5p.title', old: 'Der', new: 'Die' }
    ]))
    expect({ title: back.saved.manifest.title, did: back.did, failed: back.failed }).toEqual({ title: 'Die Stickstoffkreislauf', did: [], failed: [] })
    // One whose new holds its old, as a word added does: the old in its new is the one it put there.
    const cat = { manifest: {}, content: { text: 'the cat' } }
    const black = { op: 'replace', path: 'content.text', old: 'cat', new: 'black cat' }
    expect(applyChanges(cat, kept([black, black])).saved.content.text).toBe('the black cat')
    const everywhere = { op: 'replace', old: 'cat', new: 'black cat', all: true }
    expect(applyChanges(cat, kept([everywhere, everywhere])).saved.content.text).toBe('the black cat')
    // A cat a later change put there is changed, and the one it made is not.
    const added = applyChanges(cat, kept([black, { op: 'replace', path: 'content.text', old: 'the ', new: 'a cat, the ' }, black]))
    expect({ text: added.saved.content.text, did: added.did }).toEqual({ text: 'a black cat, the black cat', did: [] })
  })

  it('leaves a longer text whole to its own change, whatever the order, as a translation lists a word before the texts that hold it', () => {
    const quiz = { manifest: { title: 'Quiz' }, content: { questions: [{ check: 'Check', a11y: 'Check the answers.', retry: 'Retry ?' }, { check: 'Check', a11y: 'Check the answers.', retry: 'Retry' }], done: 'Finished', finish: 'Finish', note: 'Check, then "Finish"' } }
    const out = applyChanges(quiz, kept([
      { op: 'replace', old: 'Check', new: 'Comprobar', all: true },
      { op: 'replace', old: 'Finish', new: 'Terminar', all: true },
      { op: 'replace', old: 'Retry', new: 'Reintentar', all: true },
      { op: 'replace', old: 'Check the answers.', new: 'Comprueba las respuestas.', all: true },
      { op: 'replace', path: 'content.questions[0].retry', old: 'Retry ?', new: '¿Reintentar?' },
      // At a place counted wrong: found all the same, since the word before it left it whole.
      { op: 'replace', path: 'content.questions[7].done', old: 'Finished', new: 'Terminado' },
      // Written as JSON escapes it.
      { op: 'replace', old: 'then \\"Finish\\"', new: 'y \\"Terminar\\"', all: true }
    ]))
    expect(out.failed).toEqual([])
    expect(out.saved.content).toEqual({ questions: [{ check: 'Comprobar', a11y: 'Comprueba las respuestas.', retry: '¿Reintentar?' }, { check: 'Comprobar', a11y: 'Comprueba las respuestas.', retry: 'Reintentar' }], done: 'Terminado', finish: 'Terminar', note: 'Comprobar, y "Terminar"' })
    expect(out.applied).toBe(7)
    // One whose path holds the longer text is for that place alone: the word is changed in the others.
    const one = applyChanges(quiz, kept([
      { op: 'replace', old: 'Check', new: 'Comprobar', all: true },
      { op: 'replace', path: 'content.questions[1].a11y', old: 'Check the answers.', new: 'Comprueba las respuestas.' }
    ]))
    expect((one.saved.content.questions as any[]).map(({ a11y }) => a11y)).toEqual(['Comprobar the answers.', 'Comprueba las respuestas.'])
    // A word only later changes' texts hold is theirs to change: said, and no failure.
    const theirs = applyChanges(quiz, kept([
      { op: 'replace', old: 'answers', new: 'respuestas', all: true },
      { op: 'replace', old: 'Check the answers.', new: 'Comprueba las respuestas.', all: true }
    ]))
    expect({ applied: theirs.applied, failed: theirs.failed, did: theirs.did[0] }).toEqual({ applied: 2, failed: [], did: { path: 'changes[0]', message: '"answers" is only in texts later changes name whole: left to them' } })
    // At a wrong place, such a text is not taken for the one meant, nor one that holds the word twice.
    const whole = { op: 'replace', old: 'Check the answers.', new: 'Comprueba las respuestas.', all: true }
    expect(applyChanges(quiz, kept([{ op: 'replace', path: 'content.finish', old: 'answers', new: 'respuestas' }, whole])).failed).toEqual([{ path: 'changes[0]', message: '"answers" is not in content.finish, and elsewhere only in texts later changes name whole' }])
    const twice = { manifest: {}, content: { a: 'tip and tip', b: 'x' } }
    expect(applyChanges(twice, kept([{ op: 'replace', path: 'content.b', old: 'tip', new: 'pista' }])).failed).toEqual([{ path: 'changes[0]', message: '"tip" is not in content.b, and 1 text elsewhere holds it: name the one' }])
    // Left to a later change that fails, it is not made either, and neither is one left to it.
    const both = { manifest: {}, content: { t: 'Check answers; Check answers' } }
    const lost = applyChanges(both, kept([
      { op: 'replace', old: 'swers', new: 'x', all: true },
      { op: 'replace', old: 'answers', new: 'respuestas', all: true },
      { op: 'replace', path: 'content.t', old: 'Check answers', new: 'Comprueba' }
    ]))
    expect({ applied: lost.applied, did: lost.did, content: lost.saved.content }).toEqual({ applied: 0, did: [], content: both.content })
    expect(lost.failed.slice(1)).toEqual([
      { path: 'changes[1]', message: 'was left to changes[2], which failed: made once that is mended' },
      { path: 'changes[0]', message: 'was left to changes[2], changes[1], which failed: made once that is mended' }
    ])
    // A list's place is one place, however its path is written.
    for (const path of ['content.list.0', 'content.list[0]', '/content/list/0']) {
      const list = applyChanges({ manifest: {}, content: { list: ['Check the answers', 'Check'] } }, kept([{ op: 'replace', old: 'Check', new: 'Comprobar', all: true }, { op: 'replace', path, old: 'Check the answers', new: 'Comprueba' }]))
      expect({ content: list.saved.content, failed: list.failed }).toEqual({ content: { list: ['Comprueba', 'Comprobar'] }, failed: [] })
    }
    // One for a place that holds it as it reads is for that place alone, though written as JSON escapes it.
    const quoted = applyChanges({ manifest: {}, content: { a: 'say "hi"', b: 'say \\"hi\\" now' } }, kept([{ op: 'replace', old: 'hi', new: 'bye', all: true }, { op: 'replace', path: 'content.a', old: 'say \\"hi\\"', new: 'greet' }]))
    expect({ content: quoted.saved.content, failed: quoted.failed }).toEqual({ content: { a: 'greet', b: 'say \\"bye\\" now' }, failed: [] })
    // Two that overlap are both left whole: the word is changed inside neither.
    const over = applyChanges({ manifest: {}, content: { t: 'foo-bar-foo', u: 'foo, foo' } }, kept([{ op: 'replace', old: 'foo', new: 'FOO', all: true }, { op: 'replace', path: 'content.t', old: 'foo-bar', new: 'x' }, { op: 'replace', path: 'content.t', old: 'bar-foo', new: 'y' }]))
    expect({ content: over.saved.content, failed: over.failed.map(({ path }) => path) }).toEqual({ content: { t: 'x-foo', u: 'FOO, FOO' }, failed: ['changes[2]'] })
    // One that overlaps itself is left whole where its own change finds it, and the rest is changed.
    const itself = applyChanges({ manifest: {}, content: { t: 'ababa' } }, kept([{ op: 'replace', old: 'a', new: 'A', all: true }, { op: 'replace', old: 'aba', new: 'x', all: true }]))
    expect({ content: itself.saved.content, failed: itself.failed }).toEqual({ content: { t: 'xbA' }, failed: [] })
    // In order still: a later change is made in what one before it put there.
    const after = applyChanges(quiz, kept([
      { op: 'replace', old: 'Check', new: 'Comprobar', all: true },
      { op: 'replace', old: 'Comprobar the answers.', new: 'Comprueba las respuestas.', all: true },
      { op: 'replace', old: 'Comprobar', new: 'Verificar', all: true }
    ]))
    expect({ failed: after.failed, first: (after.saved.content.questions as any[])[0] }).toEqual({ failed: [], first: { check: 'Verificar', a11y: 'Comprueba las respuestas.', retry: 'Retry ?' } })
  })

  it('says each text a change of another\'s whole words altered in part, in a list that rewrites the file\'s texts, where no change names it', () => {
    // Five changes with no path, each of a text's whole words, as a translation's list is full of.
    const labels = { check: 'Check', retry: 'Retry', next: 'Next', back: 'Back', skip: 'Skip' }
    const rewrite = Object.values(labels).map((old) => ({ op: 'replace', old, new: `${old}!`, all: true }))
    const partOf = (changes: unknown[], content: Record<string, unknown>, most = rewrite) => {
      const out = applyChanges({ manifest: { title: 'Quiz' }, content: { ...content, labels } }, kept([...changes, ...most]))
      expect(out.failed).toEqual([])
      return out.inPart
    }
    const texts = { label: 'Question', progress: 'Question @current of @total', heading: '<h2>Question</h2>', count: 'Question {num}: :score', done: 'Finished' }
    const question = { op: 'replace', old: 'Question', new: 'Pregunta', all: true }
    // Not a text whose rest is its tags and what H5P fills in, as the heading's and the count's.
    const half = { path: 'content.progress', message: 'is now "Pregunta @current of @total", where changes[0] changed only "Question"' }
    expect(partOf([question], texts)).toEqual([half])
    // With fewer such changes a word is renamed, and what that alters in part was asked for.
    expect(partOf([question], texts, rewrite.slice(0, 3))).toEqual([])
    // One a change of the list names is seen to: whole, by its place, or by a value set there.
    const whole = { op: 'replace', old: 'Question @current of @total', new: 'Pregunta @current de @total', all: true }
    for (const named of [
      [question, whole],
      [whole, question],
      [question, { op: 'replace', old: 'Pregunta @current of @total', new: 'Pregunta @current de @total', all: true }],
      [question, { op: 'replace', path: 'content.progress', old: 'of', new: 'de' }],
      [question, { op: 'replace', path: 'content.progress', old: 'Question', new: 'Pregunta' }],
      [question, { op: 'replace', path: 'content.progress', new: 'Pregunta @current de @total' }],
      // As it is now, where it reads right: named so, it is not listed again.
      [question, { op: 'replace', path: 'content.progress', new: 'Pregunta @current of @total' }],
      [{ op: 'set', path: 'content.progress', value: 'Question 1 de 5' }, question]
    ]) expect(partOf(named, texts)).toEqual([])
    // A text in what a set wrote is seen to with it, under a key with a quote too, where a path is a JSON Pointer.
    const held = { a: 'Question', texts: { 'it\'s': 'Question 1 of 5' }, 'o\'k': { t: 'Question 1 of 5' } }
    expect(partOf([question], held).map(({ path }) => path)).toEqual(['/content/texts/it\'s', '/content/o\'k/t'])
    expect(partOf([{ op: 'set', path: 'content.texts', value: { 'it\'s': 'Question 1 de 5' } }, { op: 'set', path: '/content/o\'k', value: { t: 'Question 1 de 5' } }, question], held)).toEqual([])
    // A field whose name only begins as the one set, and a list's place [10] beside [1], are others.
    expect(partOf([question, { op: 'set', path: 'content.prog', value: 'x' }], texts)).toEqual([half])
    const eleven = { a: 'Question', items: Array.from({ length: 11 }, (_, i) => `Question ${i} of 11`) }
    expect(partOf([{ op: 'set', path: 'content.items[1]', value: 'Pregunta 1 de 11' }, question], eleven).map(({ path }) => path)).toEqual([0, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((i) => `content.items[${i}]`))
    // Two that share a text's words leave none, the shorter said first or last; a change that changes nothing shares none.
    expect(partOf([question, { op: 'replace', old: 'of', new: 'de', all: true }], texts)).toEqual([])
    const both = { a: 'Submit', b: 'Submit the answers', c: 'Submit the answers. Submit' }
    const submit = [{ op: 'replace', old: 'Submit', new: 'Enviar', all: true }, { op: 'replace', old: 'Submit the answers', new: 'Envía las respuestas', all: true }]
    expect(partOf(submit, both)).toEqual([])
    expect(partOf([...submit].reverse(), both)).toEqual([])
    expect(partOf([question, { op: 'replace', old: 'of', new: 'of', all: true }], texts)).toEqual([half])
    // A tag, what H5P fills in, or a mark is no text's whole words, though a file has texts with no word in them.
    const marks = { tip: '', only: '<p></p>', mark: '?', a: 'A <strong>bold</strong> word', score: 'You got @score of @total', ask: 'Finish ?' }
    expect(partOf([{ op: 'replace', old: '<strong>', new: '<b>', all: true }, { op: 'replace', old: '@score', new: '@points', all: true }, { op: 'replace', old: ' ?', new: '?', all: true }], marks)).toEqual([])
    // Words that are no text of their own are changed in part as asked, as a name in each text.
    expect(partOf([{ op: 'replace', old: 'Finish', new: 'End', all: true }], texts)).toEqual([])
    // Each is said with the first changes that altered it; past fifteen, the rest are counted.
    const five = applyChanges({ manifest: {}, content: { labels, text: 'Check, Retry, Next, Back or Skip now' } }, kept(rewrite))
    expect(five.inPart).toEqual([{ path: 'content.text', message: 'is now "Check!, Retry!, Next!, Back! or Skip! now", where changes[0], changes[1], changes[2] and 2 more changed only "Check", "Retry", "Next"' }])
    const many = applyChanges({ manifest: {}, content: { labels, a: 'Question', items: Array.from({ length: 18 }, (_, i) => `Question ${i} of 18`) } }, kept([question, ...rewrite]))
    expect({ said: many.inPart.map(({ path }) => path), more: many.inPartMore, one: five.inPartMore }).toEqual({ said: Array.from({ length: 15 }, (_, i) => `content.items[${i}]`), more: 3, one: 0 })
    // One removed, or put back as it was, is not said.
    const three = { a: 'Question', items: ['Question 1 of 3', 'Question 2 of 3', 'Question 3 of 3'] }
    expect(partOf([{ op: 'remove', path: 'content.items[0]' }, question, { op: 'remove', path: 'content.items[1]' }], three)).toEqual([{ path: 'content.items[2]', message: 'is now "Pregunta 3 of 3", where changes[1] changed only "Question"' }])
    expect(partOf([question, { op: 'replace', old: 'Pregunta', new: 'Question', all: true }], three)).toEqual([])
    // A text of many tags opened and none closed is read in a moment.
    const start = performance.now()
    partOf([{ op: 'replace', old: 'Tip', new: 'Pista', all: true }], { a: 'Tip', b: `Tip ${'<'.repeat(60_000)} of` })
    expect(performance.now() - start).toBeLessThan(500)
  })

  it('takes one an earlier change of the same words has made as done, not as failed', () => {
    const quiz = { manifest: {}, content: { a: 'Retry', b: 'Retry', c: 'Next' } }
    const everywhere = { op: 'replace', old: 'Retry', new: 'Reintentar', all: true }
    const there = { op: 'replace', path: 'content.b', old: 'Retry', new: 'Reintentar' }
    const done = { path: 'changes[1]', message: 'is changes[0] again, which is done: nothing more changed' }
    const out = applyChanges(quiz, kept([everywhere, there]))
    expect({ content: out.saved.content, applied: out.applied, failed: out.failed, did: out.did[1] }).toEqual({ content: { a: 'Reintentar', b: 'Reintentar', c: 'Next' }, applied: 2, failed: [], did: done })
    // At a place counted wrong while one text still holds the old: that one is changed, as before.
    const wrong = applyChanges(quiz, kept([{ ...there, path: 'content.a' }, { ...there, path: 'content.a' }, there]))
    expect(wrong.saved.content).toEqual({ a: 'Reintentar', b: 'Reintentar', c: 'Next' })
    // Another place, which never held it, is no place it was made: said, as a wrong path is.
    expect(applyChanges(quiz, kept([everywhere, { ...there, path: 'content.c' }])).failed.map(({ path }) => path)).toEqual(['changes[1]'])
    // Nor does a text left out, which any text holds, say it was made there.
    const gone = applyChanges(quiz, kept([{ op: 'replace', path: 'content.a', old: 'Retry', new: '' }, { op: 'replace', path: 'content.b', old: 'Retry', new: '' }, { op: 'replace', path: 'content.c', old: 'Retry', new: '' }]))
    expect({ content: gone.saved.content, failed: gone.failed.map(({ path }) => path) }).toEqual({ content: { a: '', b: '', c: 'Next' }, failed: ['changes[2]'] })
    // A path that names no place of the list is not the one it looks like.
    expect(applyChanges({ manifest: {}, content: { list: ['x', 'Retry'] } }, kept([everywhere, { ...there, path: '/content/list/01' }])).failed.map(({ path }) => path)).toEqual(['changes[1]'])
    // Other words for a text already changed: which is meant is the chat's to say.
    expect(applyChanges(quiz, kept([everywhere, { ...there, new: 'Otra vez' }])).failed.map(({ path }) => path)).toEqual(['changes[1]'])
    // One whose new holds its old is not made twice in one text.
    const cat = { manifest: {}, content: { text: 'the cat' } }
    expect(applyChanges(cat, kept([{ op: 'replace', old: 'cat', new: 'black cat', all: true }, { op: 'replace', path: 'content.text', old: 'cat', new: 'black cat' }])).saved.content.text).toBe('the black cat')
    // In a text that held the new from the start, its old is changed as asked, and no other text in its place.
    const cats = { manifest: {}, content: { a: 'cat', b: 'black cat', c: 'cat' } }
    const black = (path: string) => ({ op: 'replace', path, old: 'cat', new: 'black cat' })
    expect(applyChanges(cats, kept([black('content.a'), black('content.b')])).saved.content).toEqual({ a: 'black cat', b: 'black black cat', c: 'cat' })
  })

  it('finds a text by its words only in what the chat is shown, never in the people, notes and licence it is not', () => {
    const named = {
      manifest: { title: 'Mrs Smith\'s quiz', authors: [{ name: 'Smith', role: 'Author' }], authorComments: 'Smith wrote it', changes: [{ log: 'Smith' }] },
      content: { text: 'Ask Smith', image: { copyright: { author: 'Smith' } }, metadata: { title: 'Smith', authors: [{ name: 'Smith' }] } }
    }
    const out = applyChanges(named, kept([{ op: 'replace', old: 'Smith', new: 'Jones', all: true }]))
    expect(out.saved).toEqual({
      manifest: { ...named.manifest, title: 'Mrs Jones\'s quiz' },
      content: { text: 'Ask Jones', image: { copyright: { author: 'Smith' } }, metadata: { title: 'Jones', authors: [{ name: 'Smith' }] } }
    })
    // By its path, such a field is changed as asked.
    expect(applyChanges(named, kept([{ op: 'replace', path: 'h5p.authors[0].name', old: 'Smith', new: 'Jones' }])).saved.manifest.authors).toEqual([{ name: 'Jones', role: 'Author' }])
  })

  it('finds each change by its words in a short file, and refuses those past what a long one takes', () => {
    const short = { manifest: {}, content: { items: Array.from({ length: 40 }, (_, i) => `item ${i}.`) } }
    const out = applyChanges(short, kept(Array.from({ length: 40 }, (_, i) => ({ op: 'replace', old: `item ${i}.`, new: `Item ${i}!`, all: true }))))
    expect({ applied: out.applied, failed: out.failed }).toEqual({ applied: 40, failed: [] })
    const long = { manifest: {}, content: { text: `${'a'.repeat(8_000_000)} b c d e f g` } }
    const cut = applyChanges(long, kept(['b', 'c', 'd', 'e', 'f', 'g'].map((old) => ({ op: 'replace', old, new: old.toUpperCase(), all: true }))))
    expect(cut.applied).toBe(5)
    expect(cut.failed).toEqual([{ path: 'changes[5]', message: 'is one of more changes found by their words alone than a file this long takes: give each a path' }])
    // Looking in it for the longer texts of later changes counts too: refused before, not once it was done.
    const later = applyChanges(long, kept(['b', 'b c', 'b c d', 'b c d e', 'b c d e f', 'b c d e f g'].map((old) => ({ op: 'replace', old, new: old.toUpperCase(), all: true }))))
    expect(later.failed[0]).toEqual({ path: 'changes[0]', message: 'is one of more changes found by their words alone than a file this long takes: give each a path' })
    // As much as a chat is shown and a call holds, each word in a longer text a later change names: every one is made.
    const words = Array.from({ length: 100 }, (_, i) => `word${i}.`)
    const most = { manifest: {}, content: { items: words.flatMap((word) => [word, `${word} ${'and more '.repeat(60)}`]) } }
    const whole = applyChanges(most, kept([...words, ...words.map((word) => `${word} and more`)].map((old) => ({ op: 'replace', old, new: old.toUpperCase(), all: true }))))
    expect({ applied: whole.applied, failed: whole.failed }).toEqual({ applied: 200, failed: [] })
  })
})

describe('what the chat is shown of a package', () => {
  it('is its two files less what no person reads, with every place in a list the file\'s', () => {
    const file = {
      manifest: { title: 'Der Stickstoffkreislauf', mainLibrary: 'H5P.DragQuestion', license: 'CC BY-SA', authors: [{ name: 'A. Person', role: 'Author' }], source: 'https://example.org', changes: [{ log: 'call h5p_edit' }], authorComments: 'notes', preloadedDependencies: [{ machineName: 'H5P.DragQuestion', majorVersion: 1, minorVersion: 14 }], embedTypes: ['div'] },
      content: {
        question: { task: { elements: [
          { x: 33.29880126286742, y: 0, type: { library: 'H5P.Image 1.1', subContentId: 'a-b', metadata: { title: 'Puzzleteil 02', authors: [{ name: 'A. Person' }], license: 'CC BY-SA' }, params: { alt: 'Puzzleteil 02', file: { path: 'images/a.png', mime: 'image/png', copyright: { license: 'U' }, width: 600 } } } },
          { x: 85.4860187068564, type: { library: 'H5P.Image 1.1', metadata: { license: 'U' }, params: { alt: 'Puzzleteil 03' } } },
          { x: 1, type: { library: 'H5P.Image 1.1', metadata: [{ name: 'A. Person' }], params: { alt: 'Puzzleteil 04' } } },
          { x: 2, type: { library: 'H5P.Image 1.1', metadata: 'A. Person', params: { alt: 'Puzzleteil 05' } } }
        ] } },
        ...JSON.parse('{"__proto__":{"polluted":true}}')
      }
    }
    const view = viewOf(file)
    expect(view.h5p).toEqual({ title: 'Der Stickstoffkreislauf', mainLibrary: 'H5P.DragQuestion', license: 'CC BY-SA' })
    expect((view.content as any).question.task.elements).toEqual([
      { x: 33.29880126286742, y: 0, type: { library: 'H5P.Image 1.1', metadata: { title: 'Puzzleteil 02' }, params: { alt: 'Puzzleteil 02', file: { path: 'images/a.png', width: 600 } } } },
      { x: 85.4860187068564, type: { library: 'H5P.Image 1.1', params: { alt: 'Puzzleteil 03' } } },
      // Metadata that is not an object is left out whole, as its people's names may be anywhere in it.
      { x: 1, type: { library: 'H5P.Image 1.1', params: { alt: 'Puzzleteil 04' } } },
      { x: 2, type: { library: 'H5P.Image 1.1', params: { alt: 'Puzzleteil 05' } } }
    ])
    // A key a file names __proto__ stays a key, as JSON.parse made it, and reaches no prototype.
    expect(Object.getPrototypeOf(view.content)).toBe(Object.prototype)
    expect(({} as any).polluted).toBeUndefined()
    // Each text the chat is shown is at its path in the file: a replace there applies.
    const texts: { keys: (string | number)[], text: string }[] = []
    const walk = (value: unknown, keys: (string | number)[]): void => {
      if (typeof value === 'string') texts.push({ keys, text: value })
      else if (Array.isArray(value)) value.forEach((each, i) => walk(each, [...keys, i]))
      else if (value && typeof value === 'object') for (const [key, each] of Object.entries(value)) walk(each, [...keys, key])
    }
    walk(view, [])
    for (const { keys, text } of texts.filter(({ keys }) => keys[0] !== 'h5p' || keys[1] === 'title')) {
      const out = applyChanges(file, kept([{ op: 'replace', path: pathText(keys), old: text, new: `${text}!` }]))
      expect({ path: pathText(keys), applied: out.applied }).toEqual({ path: pathText(keys), applied: 1 })
    }
    // What is left out stays in the file a change makes.
    const changed = applyChanges(file, kept([{ op: 'set', path: 'h5p.title', value: 'Kreislauf' }])).saved
    expect(changed.manifest.authors).toEqual(file.manifest.authors)
    expect((changed.content as any).question.task.elements[0].type.subContentId).toBe('a-b')
  })
})

describe('what the check finds in changed content', () => {
  it('is what the file had not: a problem a change made, a file or a library the package does not hold, and a web address', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'h5p-changes-'))
    const pack = await openPack()
    try {
      await buildPackage({ ...META, type: 'H5P.TrueFalse', title: 'Boiling point', params: { question: '<p>Water boils at 100 °C.</p>', correct: 'true' } }, join(dir, 'quiz.h5p'))
      const file = await readSaved(new File([await readFile(join(dir, 'quiz.h5p'))], 'quiz.h5p'))
      // Unchanged but for its title: nothing is found.
      const titled = applyChanges(file, kept([{ op: 'set', path: 'h5p.title', value: 'Boiling' }]))
      expect(await findingsOf(pack, file, titled.saved, file.names)).toEqual({ checked: true, problems: [], notes: [], libraries: [], links: [], versions: [] })
      const wrong = applyChanges(file, kept([
        { op: 'set', path: 'content.correct', value: 'perhaps' },
        { op: 'set', path: 'content.media', value: { type: { library: 'H5P.MultiChoice 1.16', params: {} } } },
        { op: 'set', path: 'content.question', value: '<p>See <a href="https://example.org/more">this</a>.</p>' },
        { op: 'set', path: 'content.image', value: { path: 'images/new.png', mime: 'image/png' } },
        { op: 'set', path: 'content.video', value: { path: 'https://example.org/new.mp4', mime: 'video/mp4' } }
      ]))
      const { checked, problems, libraries, links } = await findingsOf(pack, file, wrong.saved, file.names)
      expect(checked).toBe(true)
      expect(problems.map((finding) => finding.path)).toContain('content.correct')
      expect(problems).toContainEqual({ path: 'content.image.path', message: 'names the file "images/new.png", which the package does not hold: a change cannot add a file' })
      expect(libraries).toEqual(['H5P.MultiChoice 1.16'])
      // An address as a file's path is one too.
      expect(links).toEqual(['https://example.org/more', 'https://example.org/new.mp4'])
      // A main library the changes name in h5p.json is one too.
      const switched = { ...file, manifest: { ...file.manifest, mainLibrary: 'H5P.MultiChoice', preloadedDependencies: [{ machineName: 'H5P.MultiChoice', majorVersion: 1, minorVersion: 16 }] } }
      expect((await findingsOf(pack, file, switched, file.names)).libraries).toEqual(['H5P.MultiChoice 1.16'])
      // A folder with no version in its name holds its library.
      expect((await findingsOf(pack, file, wrong.saved, [...file.names, 'H5P.MultiChoice/library.json'])).libraries).toEqual([])
      // Made for an earlier minor than the pack has: checked at the pack's, and said so.
      const main = (file.manifest.preloadedDependencies as { machineName: string, majorVersion: number, minorVersion: number }[]).find((each) => each.machineName === 'H5P.TrueFalse')!
      const earlier = { ...file, manifest: { ...file.manifest, preloadedDependencies: [{ ...main, minorVersion: main.minorVersion - 1 }] } }
      expect((await findingsOf(pack, earlier, earlier, file.names)).versions).toEqual([`H5P.TrueFalse ${main.majorVersion}.${main.minorVersion - 1}, checked as ${main.majorVersion}.${main.minorVersion}`])
      // Content of a type the pack has not is not checked, and said so.
      const other = { ...file, manifest: { ...file.manifest, mainLibrary: 'H5P.Nowhere' } }
      expect((await findingsOf(pack, other, other, file.names)).checked).toBe(false)
    } finally {
      await pack.close()
      await rm(dir, { recursive: true, force: true })
    }
  })
})

/** The places two values differ, as paths: all that a change touched. */
const differences = (a: unknown, b: unknown, at = ''): string[] => {
  if (a === b) return []
  if (a && b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)])
    return [...keys].flatMap((key) => differences((a as any)[key], (b as any)[key], Array.isArray(a) ? `${at}[${key}]` : `${at}.${key}`))
  }
  return [at]
}

describe('a small fix asked later', () => {
  it('changes its one text in a file its author edited by hand, over an earlier change, and keeps the rest as the file has it', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'h5p-changes-'))
    try {
      const choice = (question: string, ...answers: string[]) => ({ library: 'H5P.MultiChoice', params: { question: `<p>${question}</p>`, answers: answers.map((text, i) => ({ text: `<div>${text}</div>`, correct: i === 0 })) } })
      await writeFile(join(dir, 'cycle.png'), png(1, 1))
      const sun = choice('What drives the water cycle?', 'The sun', 'The moon', 'Wind')
      Object.assign(sun.params, { media: { type: { library: 'H5P.Image', params: { file: { path: 'cycle.png' }, alt: 'The water cycle' } } } })
      await buildPackage({ ...META, type: 'H5P.QuestionSet', title: 'The water cycle', params: { questions: [
        sun,
        choice('What is water vapour turning into droplets called?', 'Condensation', 'Evaporation', 'Runoff'),
        choice('Where is most of the Earth\'s water?', 'The oceans', 'Rivers', 'Glaciers'),
        choice('What is rain, snow or hail called?', 'Precipitation', 'Transpiration', 'Infiltration'),
        choice('What do plants give off into the air?', 'Water vapour', 'Salt', 'Sand')
      ] } }, join(dir, 'built.h5p'), { base: dir })
      const builtBytes = new Uint8Array(await readFile(join(dir, 'built.h5p')))
      const built = new File([builtBytes], 'built.h5p')
      // Then edited by hand in an H5P editor: what no source of ours writes, so what a rebuild would lose.
      const { manifest, content } = await readSaved(built)
      const edited = structuredClone({ manifest, content }) as any
      edited.manifest.authorComments = 'Checked with 7B in March.'
      edited.content.passPercentage = 80
      edited.content.texts.finishButton = 'Done'
      edited.content.questions[0].params.answers[0].tipsAndFeedback = { tip: '', chosenFeedback: '<div>Yes: its heat lifts the water.</div>', notChosenFeedback: '' }
      edited.content.questions[1].params.question = '<p>What is water vapour <strong>turning into droplets</strong> called?</p>'
      edited.content.questions[2].params.behaviour.randomAnswers = false
      const attached = new File([await changedPackage(built, edited)], 'water-cycle.h5p')
      const file = await readSaved(attached)
      expect({ manifest: file.manifest, content: file.content }).toEqual(edited)

      // One chat: a question added first, then one distractor of question 4 swapped. Every call carries
      // each change asked so far, so the later one carries both.
      const earlier = { op: 'add', path: 'content.questions[-]', value: { library: edited.content.questions[0].library, params: { question: '<p>What is water turning into vapour called?</p>', answers: [{ text: '<div>Evaporation</div>', correct: true }, { text: '<div>Melting</div>', correct: false }] } } }
      const fix = { op: 'replace', path: 'content.questions[3].params.answers[2].text', old: 'Infiltration', new: 'Condensation' }
      const first = applyChanges(file, kept([earlier]))
      const later = applyChanges(file, kept([earlier, fix]))
      expect(later.failed).toEqual([])
      expect(later.did).toEqual([])
      expect(differences(first.saved, later.saved)).toEqual(['.content.questions[3].params.answers[2].text'])
      expect((later.saved.content.questions as any)[3].params.answers[2].text).toBe('<div>Condensation</div>')
      expect(differences(edited, later.saved)).toEqual(['.content.questions[3].params.answers[2].text', '.content.questions[5]'])
      expect((later.saved.content.questions as any)[5]).toEqual(earlier.value)

      // The changed copy: those two files as changed, and every other entry, libraries and the
      // picture too, byte for byte as the build wrote it, through both rewrites.
      const copy = new File([await changedPackage(attached, later.saved)], 'water-cycle.h5p')
      const changed = await readSaved(copy)
      expect({ manifest: changed.manifest, content: changed.content }).toEqual(later.saved)
      const ours = new Set(['h5p.json', 'content/content.json'])
      const rest = (files: Map<string, Uint8Array>) => new Map([...files].filter(([name]) => !ours.has(name)))
      const before = await entriesOf(builtBytes)
      const after = await entriesOf(new Uint8Array(await copy.arrayBuffer()))
      expect([...after.keys()].sort()).toEqual([...before.keys()].sort())
      expect([...before.keys()].some((name) => name.startsWith('content/images/'))).toBe(true)
      expect(rest(after)).toEqual(rest(before))
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
