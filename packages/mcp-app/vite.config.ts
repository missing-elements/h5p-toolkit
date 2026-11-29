import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'

// The play page, built into dist/play/ with the player, its runtime and the library pack beside it,
// at relative addresses, so a host serves the folder at any path (design/mcp.md, *The play page*).

const ASSETS = 'assets'
const runtime = new URL('./node_modules/@missing-elements/h5p-runtime/', import.meta.url)
const libraries = new URL('./node_modules/@missing-elements/h5p-libraries/', import.meta.url)
const version = (folder: URL): string => (JSON.parse(readFileSync(new URL('package.json', folder), 'utf8')) as { version: string }).version

/** The page's one inline script, the theme's, allowed by its hash: the policy has no 'unsafe-inline'. */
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
          'The play page of @missing-elements/h5p-mcp-app, MIT. Beside it, as separate files:',
          `- the H5P core runtime, @missing-elements/h5p-runtime ${version(runtime)}, GPL-3.0-only: ${ASSETS}/runtime-LICENSE.txt and ${ASSETS}/runtime-NOTICE.txt;`,
          `- the H5P libraries (the .h5p parts), @missing-elements/h5p-libraries ${version(libraries)}, each under its own licence: ${ASSETS}/libraries-LICENSES.txt;`,
          `- the packages bundled into the page's script, with their licences: ${ASSETS}/play-page-LICENSES.txt.`,
          ''
        ].join('\n')
      })
    }
  }
}

export default defineConfig({
  root: 'play',
  base: './',
  publicDir: false,
  appType: 'mpa',
  plugins: [inlineScriptHashes(), licenceFiles()],
  build: {
    outDir: '../dist/play',
    emptyOutDir: true,
    assetsDir: ASSETS,
    // The stylesheet as the site serves it: the minifier rewrites rules, as `background: transparent`.
    cssMinify: false,
    // MIT and BSD-3-Clause ask that their licences travel with the code bundled into the page.
    license: { fileName: `${ASSETS}/play-page-LICENSES.txt` }
  }
})
