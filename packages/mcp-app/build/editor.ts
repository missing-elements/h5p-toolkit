import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { json } from '@codemirror/lang-json'
import { bracketMatching, HighlightStyle, indentOnInput, syntaxHighlighting } from '@codemirror/language'
import { type Diagnostic, linter, lintGutter, setDiagnostics } from '@codemirror/lint'
import { EditorState } from '@codemirror/state'
import { drawSelection, EditorView, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers, placeholder } from '@codemirror/view'
import { tags } from '@lezer/highlight'
import { formatSource, jsonProblem, place, type Target, wholeSource } from '../play/json-scan'

// The build page's source editor, CodeMirror 6, loaded apart so the textarea works where it cannot
// load: design/mcp.md, *The build page*. In a shadow root: the policy refuses an added <style>.
export interface SourceEditor {
  /** Replaces the whole text. */
  set(text: string): void
  focus(): void
  /** Selects where a target is and shows it; `false` where the text has no such place. */
  goTo(target: Target): boolean
  /** Marks where each problem is, until the text changes; none clears the marks. */
  mark(problems: { path: string; message: string; at?: number }[]): void
}

const highlight = HighlightStyle.define([
  { tag: tags.propertyName, color: 'var(--t-attr)' },
  { tag: tags.string, color: 'var(--t-string)' },
  { tag: tags.number, color: 'var(--t-number)' },
  { tag: [tags.bool, tags.null], color: 'var(--t-keyword)' },
  { tag: [tags.brace, tags.squareBracket, tags.separator], color: 'var(--muted)' }
])

const theme = EditorView.theme({
  '&': {
    height: '20rem',
    minHeight: '8rem',
    maxHeight: '80vh',
    resize: 'vertical',
    overflow: 'hidden',
    color: 'var(--text)',
    backgroundColor: 'var(--raised)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius)',
    fontSize: '0.875rem'
  },
  '&:hover': { borderColor: 'var(--text)' },
  '&.cm-focused': { outline: '2px solid var(--focus)', outlineOffset: '1px' },
  '.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: '1.55' },
  '.cm-content': { caretColor: 'var(--text)', padding: '0.5rem 0' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--text)' },
  '.cm-gutters': { backgroundColor: 'var(--surface)', color: 'var(--muted)', border: 'none', borderRight: '1px solid var(--border)' },
  '.cm-activeLine': { backgroundColor: 'var(--tint)' },
  '.cm-activeLineGutter': { backgroundColor: 'var(--tint)' },
  '.cm-selectionBackground, &.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground': {
    backgroundColor: 'color-mix(in srgb, var(--accent) 30%, transparent)'
  },
  '&.cm-focused .cm-matchingBracket': { backgroundColor: 'var(--tint)', outline: '1px solid var(--control)' },
  '.cm-placeholder': { color: 'var(--muted)' },
  '.cm-tooltip': { backgroundColor: 'var(--raised)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 'var(--radius)' },
  '.cm-diagnostic': { fontFamily: 'var(--font)' },
  '.cm-diagnostic-error': { borderLeft: '3px solid var(--bad)' }
})

/** Text typed over a selection is put in by the editor: Chrome's own gives it a `style` attribute,
 * which the policy refuses. Input handlers still see it, so a bracket typed over one wraps it. */
const typeOverSelection = EditorView.domEventHandlers({
  beforeinput(event, view) {
    if (event.inputType !== 'insertText' || event.data === null || event.isComposing || view.state.selection.main.empty) return false
    event.preventDefault()
    const text = event.data
    const { from, to } = view.state.selection.main
    const insert = () => view.state.update({ changes: { from, to, insert: text }, selection: { anchor: from + text.length }, userEvent: 'input.type', scrollIntoView: true })
    if (!view.state.facet(EditorView.inputHandler).some((handler) => handler(view, from, to, text, insert))) view.dispatch(insert())
    return true
  }
})

/** A source pasted over all the text goes in laid out and out of its fence; over the page's sample
 * (`over`) or as a whole source, a paste anywhere replaces it all. Undo brings the old text back. */
function pasteLaidOut(over: () => boolean) {
  return EditorView.domEventHandlers({
    paste(event, view) {
      const text = event.clipboardData?.getData('text/plain')
      if (!text) return false
      const { from, to } = view.state.selection.main
      const replaced = over() || wholeSource(text)
      if (!replaced && (from !== 0 || to !== view.state.doc.length)) return false
      const insert = formatSource(text) ?? (replaced ? text : null)
      if (insert === null) return false
      event.preventDefault()
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert }, selection: { anchor: 0 }, userEvent: 'input.paste', scrollIntoView: true })
      return true
    }
  })
}

/** The mistake in the text, as the editor marks it while the text is typed. */
const mistakes = linter((view): Diagnostic[] => {
  const text = view.state.doc.toString()
  const problem = jsonProblem(text)
  if (!problem) return []
  const from = Math.min(problem.at ?? 0, Math.max(0, text.length - 1))
  return [{ from, to: Math.min(from + 1, text.length), severity: 'error', message: `Not valid JSON ${problem.message}` }]
}, { delay: 300 })

/** The editor in the textarea's place, writing each change into it and calling `onChange`;
 * `pastedOver` says whether the text is the sample, which the next paste replaces. */
export function mountEditor(textarea: HTMLTextAreaElement, onChange: (text: string) => void, pastedOver: () => boolean = () => false): SourceEditor {
  const host = document.createElement('div')
  host.className = 'source-editor'
  const shadow = host.attachShadow({ mode: 'open' })
  const parent = shadow.appendChild(document.createElement('div'))
  textarea.after(host)

  const view = new EditorView({
    parent,
    root: shadow,
    state: EditorState.create({
      doc: textarea.value,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        history(),
        drawSelection(),
        indentOnInput(),
        bracketMatching(),
        closeBrackets(),
        highlightActiveLine(),
        EditorView.lineWrapping,
        keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...historyKeymap]),
        json(),
        syntaxHighlighting(highlight),
        mistakes,
        lintGutter(),
        placeholder(textarea.placeholder),
        theme,
        EditorView.contentAttributes.of({
          'aria-label': 'The source, as JSON',
          spellcheck: 'false',
          autocapitalize: 'off',
          autocorrect: 'off'
        }),
        typeOverSelection,
        pasteLaidOut(pastedOver),
        EditorView.updateListener.of((update) => {
          if (!update.docChanged) return
          const text = update.state.doc.toString()
          textarea.value = text
          onChange(text)
        })
      ]
    })
  })
  textarea.hidden = true

  return {
    set(text) {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text }, selection: { anchor: 0 }, scrollIntoView: true })
    },
    focus() {
      view.focus()
    },
    goTo(target) {
      const range = place(view.state.doc.toString(), target)
      if (!range) return false
      view.dispatch({ selection: { anchor: range.from, head: range.to }, effects: EditorView.scrollIntoView(range.from, { y: 'center' }) })
      view.focus()
      return true
    },
    mark(problems) {
      const text = view.state.doc.toString()
      const diagnostics: Diagnostic[] = []
      for (const { path, message, at } of problems) {
        const range = place(text, at === undefined ? { path } : { at })
        if (!range || !text) continue
        // At least a character is marked, and one that is in the text: a mistake at its very end marks the last.
        const from = Math.min(range.from, text.length - 1)
        diagnostics.push({ from, to: Math.min(Math.max(range.to, from + 1), text.length), severity: 'error', message: `${path}: ${message}` })
      }
      view.dispatch(setDiagnostics(view.state, diagnostics))
    }
  }
}
