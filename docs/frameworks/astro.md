# H5P in Astro

Play a `.h5p` file on an Astro site, Starlight included: no H5P server, no extraction step, and
the output stays static.

```bash
npm install @missing-elements/h5p-offline-player @missing-elements/h5p-runtime
```

Astro bundles a page's `<script>` for the browser. The package goes in `data-src`, so the runtime
is set before it:

```astro
<h5p-player data-src="/course.h5p"></h5p-player>

<script>
  import '@missing-elements/h5p-offline-player'
  import { runtime } from '@missing-elements/h5p-runtime'

  for (const player of document.querySelectorAll('h5p-player')) {
    player.runtime = runtime
    player.src = player.dataset.src
  }
</script>
```

Put the two in a component to use it on many pages; the script runs once per page whatever the
number of players. Astro emits the Service Worker, the runtime and its fonts under `/_astro/`;
there is nothing to copy. Listen for `finished` and `xapi` on each player for the results
([API](../api.md)).

Checked with Astro 7.4, in `astro dev` and in `astro build` served by `astro preview`.
