# H5P in Vue

Play a `.h5p` file in a Vue app with Vite: no H5P server, no extraction step.

```bash
npm install @missing-elements/h5p-offline-player @missing-elements/h5p-runtime
```

Tell Vue the tag is a custom element, not a component:

```ts
// vite.config.ts
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue({ template: { compilerOptions: { isCustomElement: (tag) => tag === 'h5p-player' } } })],
})
```

Then bind the runtime ahead of `src`, so it is set first:

```vue
<script setup lang="ts">
import '@missing-elements/h5p-offline-player'
import { runtime } from '@missing-elements/h5p-runtime'
</script>

<template>
  <h5p-player :runtime="runtime" src="/course.h5p" @finished="console.log($event.detail)" />
</template>
```

Vue binds `:runtime` as a property and `@finished`, `@xapi` and `@statechange` as listeners
([API](../api.md)). Vite emits the Service Worker, the runtime and its fonts as assets; there is
nothing to copy. The page must be served over `https://` or from `localhost`.

Checked with Vue 3.5 and Vite 8.4, in `vite` and in a `vite build` served by `vite preview`.
