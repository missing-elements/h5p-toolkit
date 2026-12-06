#!/usr/bin/env node
import { createServer } from 'node:http'
import { createReadStream } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { extname } from 'node:path'
import { Readable } from 'node:stream'
import { parseArgs } from 'node:util'

const HELP = `Usage: h5p-mcp-app [--port <number>] [--host <address>] [--site <origin>] [--build <url>] [--title <name>] [--domain <origin>]

The app server of H5P Author MCP by Missing Elements: an MCP server over HTTP for a chat app
that shows a card in its reply. Its endpoint is /mcp; the play page the card frames is at
/h5p/play/ on the same origin, and the build page beside it at /h5p/build/. It checks an
activity's source, and the card builds and plays the activity in the person's browser. It
stores nothing, logs nothing of a request, and never asks for a file a person attached in
the chat.

Options:
  --port <number>   the port to listen on; 8787 by default, or PORT from the environment
  --host <address>  the address to listen on; 127.0.0.1 by default, 0.0.0.0 for every interface
  --site <origin>   the site whose play page the card frames; by default the origin each
                    request was sent to, as a proxy's X-Forwarded-Proto and Host say it
  --build <url>     the build page a chat with no card hands the source to; by default
                    /h5p/build/ on the site whose play page the card frames
  --title <name>    the name the server gives itself in a chat;
                    H5P Author MCP by Missing Elements by default
  --domain <origin> the card's own origin in ChatGPT, as https://example.org, which it asks
                    for to submit an app; none by default. Claude's is computed from the
                    address it calls
  --version
  -h, --help
`

let values
try {
  ;({ values } = parseArgs({
    options: {
      port: { type: 'string' },
      host: { type: 'string' },
      site: { type: 'string' },
      build: { type: 'string' },
      title: { type: 'string' },
      domain: { type: 'string' },
      version: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' }
    }
  }))
} catch (error) {
  console.error(`h5p-mcp-app: ${error instanceof Error ? error.message : error}\n\n${HELP}`)
  process.exit(2)
}
if (values.help) {
  process.stdout.write(HELP)
  process.exit(0)
}
if (values.version) {
  const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
  process.stdout.write(`@missing-elements/h5p-mcp-app ${version}\n`)
  process.exit(0)
}
const port = Number(values.port ?? process.env.PORT ?? 8787)
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  console.error(`h5p-mcp-app: ${values.port ?? process.env.PORT} is not a port`)
  process.exit(2)
}
const web = (/** @type {string} */ address) => URL.canParse(address) && /^https?:$/.test(new URL(address).protocol)
if (values.site !== undefined && !web(values.site)) {
  console.error(`h5p-mcp-app: ${values.site} is not an origin, as https://example.org`)
  process.exit(2)
}
if (values.build !== undefined && !web(values.build)) {
  console.error(`h5p-mcp-app: ${values.build} is not an address, as https://example.org/h5p/build/`)
  process.exit(2)
}
const host = values.host ?? '127.0.0.1'

// Loaded only now, so that --help and --version answer without loading the pack.
const { createApp } = await import('../lib/app.mjs')
const app = await createApp({ site: values.site, build: values.build, title: values.title, domain: values.domain })

const PAGES = '/h5p/'
const DIST = new URL('../dist/', import.meta.url)
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.json': 'application/json; charset=utf-8', '.md': 'text/markdown; charset=utf-8', '.h5p': 'application/zip' }

/**
 * Answers a GET or HEAD of the pages this package ships (dist/: play/, build/ and their assets/)
 * and says whether it did. The assets are hashed, so they alone are kept for a year.
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 */
async function servePages(req, res) {
  const { pathname, search } = new URL(req.url ?? '/', 'http://localhost')
  if (pathname === '/h5p/play' || pathname === '/h5p/build') return void res.writeHead(301, { location: `${pathname}/${search}` }).end(), true
  if (!pathname.startsWith(PAGES)) return false
  let file
  try {
    const path = decodeURIComponent(pathname.slice(PAGES.length))
    file = new URL(path.endsWith('/') ? `${path}index.html` : path, DIST)
  } catch {
    return false
  }
  // A path that leaves the folder, as ../ does once resolved, is none of the pages'.
  const size = file.href.startsWith(DIST.href) ? await stat(file).then((found) => (found.isFile() ? found.size : null), () => null) : null
  if (size === null) return false
  const hashed = file.href.startsWith(new URL('assets/', DIST).href)
  res.writeHead(200, { 'content-type': TYPES[/** @type {keyof typeof TYPES} */ (extname(file.pathname))] ?? 'application/octet-stream', 'content-length': size, 'cache-control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache' })
  if (req.method === 'HEAD') return void res.end(), true
  createReadStream(file).pipe(res)
  return true
}

// One HTTP request, as the web's Request and Response, to the app and back. Nothing of it is
// written anywhere: not its address, not its body, not how it was answered.
const listening = createServer(async (req, res) => {
  try {
    if ((req.method === 'GET' || req.method === 'HEAD') && await servePages(req, res)) return
    const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : /** @type {ReadableStream<Uint8Array>} */ (Readable.toWeb(req))
    const headers = new Headers()
    for (const [name, value] of Object.entries(req.headers)) if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(', ') : value)
    // Behind a proxy that ends TLS the scheme is the proxy's to say: the card frames this origin.
    const scheme = String(req.headers['x-forwarded-proto'] ?? '').split(',')[0]?.trim() === 'https' ? 'https' : 'http'
    const request = new Request(new URL(req.url ?? '/', `${scheme}://${req.headers.host ?? 'localhost'}`), { method: req.method, headers, body, duplex: 'half' })
    const response = await app.fetch(request)
    res.writeHead(response.status, Object.fromEntries(response.headers))
    if (!response.body) return void res.end()
    // A stream that is given up on, by either end, ends the other.
    res.on('close', () => { void response.body?.cancel().catch(() => {}) })
    for await (const chunk of response.body) res.write(chunk)
    res.end()
  } catch {
    if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' })
    res.end(res.writableEnded ? undefined : 'The request could not be answered\n')
  }
})
listening.listen(port, host, () => {
  const at = /** @type {import('node:net').AddressInfo} */ (listening.address())
  console.log(`h5p-mcp-app ${app.version} on http://${at.address.includes(':') ? `[${at.address}]` : at.address}:${at.port}/mcp, framing ${values.site ?? 'its own /h5p/play/'}`)
})
const stop = () => {
  listening.close()
  void app.close().finally(() => process.exit(0))
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
