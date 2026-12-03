// The element, imported by name as a consuming app does: `vite.config.ts` points the name at the
// player's source, so no prebuilt `dist/` is taken.
import '@missing-elements/h5p-offline-player'
import { pack } from '@missing-elements/h5p-libraries'

// Every package plays untrusted, its libraries from this site's copy of the pack: set here, before a
// load reads it, as the element's own module has just upgraded the page's players.
for (const player of document.querySelectorAll('h5p-player')) player.pack = pack
