# H5P in SvelteKit

Play a `.h5p` file in a SvelteKit app: no H5P server, no extraction step.

```bash
npm install @missing-elements/h5p-offline-player @missing-elements/h5p-runtime
```

The element is a browser class, so it is imported in `onMount`, which never runs during server
rendering. The runtime is set before the package:

```svelte
<!-- src/routes/+page.svelte -->
<script>
  import { onMount } from 'svelte'

  let player

  onMount(async () => {
    await import('@missing-elements/h5p-offline-player')
    const { runtime } = await import('@missing-elements/h5p-runtime')
    if (!player) return // the page was left while the imports loaded
    player.runtime = runtime
    player.src = '/course.h5p'
  })
</script>

<h5p-player bind:this={player} onfinished={(event) => console.log(event.detail)}></h5p-player>
```

Svelte listens for `onfinished`, `onxapi` and `onstatechange` on the tag ([API](../api.md)).
Vite emits the Service Worker, the runtime and its fonts under `/_app/immutable/assets/`; there
is nothing to copy.

Checked with SvelteKit 3.5 and Svelte 5.60, in `vite dev` and in a `vite build` served by
`vite preview`.
