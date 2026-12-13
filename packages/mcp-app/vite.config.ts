import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'

// The play page and the build page, built into dist/play/ and dist/build/ with one assets/ beside
// them, at relative addresses, so a host serves dist/ at any path (design/mcp.md).

const ASSETS = 'assets'
const runtime = new URL('./node_modules/@missing-elements/h5p-runtime/', import.meta.url)
const libraries = new URL('./node_modules/@missing-elements/h5p-libraries/', import.meta.url)
const author = new URL('./node_modules/@missing-elements/h5p-author/', import.meta.url)
const version = (folder: URL): string => (JSON.parse(readFileSync(new URL('package.json', folder), 'utf8')) as { version: string }).version

/** The play page's one inline script, the theme's, allowed by its hash: the policy has no 'unsafe-inline'. */
function inlineScriptHashes(): Plugin {
  return {
    name: 'h5p-mcp:inline-script-hashes',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        const hashes = [...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)]
          .map(([, body]) => ` 'sha256-${createHash('sha256').update(body).digest('base64')}'`)
          .join('')
        return html.replace(/script-src 'self'/, (directive) => directive + hashes)
      }
    }
  }
}

/** The text files the runtime and the pack ask to travel with them, and a notice of which file is what. */
function licenceFiles(): Plugin {
  return {
    name: 'h5p-mcp:licence-files',
    apply: 'build',
    generateBundle() {
      for (const file of ['LICENSE.txt', 'NOTICE.txt']) {
        this.emitFile({ type: 'asset', fileName: `${ASSETS}/runtime-${file}`, source: readFileSync(new URL(`dist/${file}`, runtime)) })
      }
      this.emitFile({ type: 'asset', fileName: `${ASSETS}/libraries-LICENSES.txt`, source: readFileSync(new URL('libraries.txt', libraries)) })
      this.emitFile({
        type: 'asset',
        fileName: 'NOTICE.txt',
        source: [
          'The play page and the build page of @missing-elements/h5p-mcp-app, MIT. Beside them, as separate files:',
          `- the H5P core runtime, @missing-elements/h5p-runtime ${version(runtime)}, GPL-3.0-only: ${ASSETS}/runtime-LICENSE.txt and ${ASSETS}/runtime-NOTICE.txt;`,
          `- the H5P libraries (the .h5p parts, and their upgrade scripts in ${ASSETS}/upgrades-*.js), @missing-elements/h5p-libraries ${version(libraries)}, each under its own licence: ${ASSETS}/libraries-LICENSES.txt;`,
          `- the packages bundled into the pages' scripts, with their licences: ${ASSETS}/pages-LICENSES.txt.`,
          ''
        ].join('\n')
      })
    }
  }
}

/** The host's word to the pages, beside them: the package's names nothing, and a host serves its own in its place. */
function hostFile(): Plugin {
  return {
    name: 'h5p-mcp:host-file',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'host.json', source: '{}\n' })
    }
  }
}

/** The build page's files beside it: its first script, the sample's source, and the skill's type
 * files with their list, which it copies for the chat with a source's problems (#172). */
function buildPageFiles(): Plugin {
  const types = new URL('references/types/', author)
  return {
    name: 'h5p-mcp:build-page-files',
    apply: 'build',
    generateBundle(_options, bundle) {
      for (const name of ['start.js', 'sample.json']) this.emitFile({ type: 'asset', fileName: `build/${name}`, source: readFileSync(new URL(`build/${name}`, import.meta.url)) })
      // The page's script by a name that stays, for a site whose own page around it loads it: one
      // line that loads the hashed script, which a browser then keeps for good.
      const script = Object.values(bundle).find((file) => file.type === 'chunk' && file.isEntry && file.name === 'build')
      if (!script) throw new Error('The build page has no script')
      this.emitFile({ type: 'asset', fileName: 'build/build-page.js', source: `import '../${script.fileName}'\n` })
      const names = readdirSync(types).filter((name) => name.endsWith('.md')).sort()
      if (!names.length) throw new Error('@missing-elements/h5p-author has no type files: run its copy-skill script')
      for (const name of names) this.emitFile({ type: 'asset', fileName: `build/types/${name}`, source: readFileSync(new URL(name, types)) })
      const listing = { author: version(author), types: names.map((name) => name.slice(0, -'.md'.length)) }
      this.emitFile({ type: 'asset', fileName: 'build/types/index.json', source: `${JSON.stringify(listing, null, 2)}\n` })
    }
  }
}

export default defineConfig({
  base: './',
  publicDir: false,
  appType: 'mpa',
  plugins: [inlineScriptHashes(), licenceFiles(), hostFile(), buildPageFiles()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    assetsDir: ASSETS,
    // The stylesheets as the site serves them: the minifier rewrites rules, as `background: transparent`.
    cssMinify: false,
    // MIT and BSD-3-Clause ask that their licences travel with the code bundled into the pages.
    license: { fileName: `${ASSETS}/pages-LICENSES.txt` },
    rolldownOptions: { input: { play: 'play/index.html', build: 'build/index.html' } }
  }
})
