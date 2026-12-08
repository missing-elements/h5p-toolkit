# H5P in a framework

`<h5p-player>` is a custom element, so it plays in any framework. Each guide installs the same two
packages, `@missing-elements/h5p-offline-player` and `@missing-elements/h5p-runtime`, and shows
what its framework needs besides:

| Guide | What it adds |
|---|---|
| [React](react.md) | a component that sets the runtime in an effect, with Vite |
| [Next.js](nextjs.md) | a client component that imports the element in an effect, never on the server |
| [Vue](vue.md) | `isCustomElement` in the Vite config, so Vue leaves the tag alone |
| [Nuxt](nuxt.md) | a `.client.vue` component, which Nuxt never renders on the server |
| [SvelteKit](sveltekit.md) | the element imported in `onMount`, which never runs on the server |
| [Angular](angular.md) | `CUSTOM_ELEMENTS_SCHEMA`, and the element imported in `afterNextRender` |
| [Astro](astro.md) | a page script, Starlight and `<ClientRouter />` included; the output stays static |
| [WordPress](wordpress.md) | a one-file plugin whose shortcode plays a `.h5p` from the Media Library |

A page without a bundler, or another bundler: [Setting up the player](../setup.md).
