# H5P in Nuxt

Play a `.h5p` file in a Nuxt app: no H5P server, no extraction step.

```bash
npm install @missing-elements/h5p-offline-player @missing-elements/h5p-runtime
```

Tell Vue the tag is a custom element:

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  vue: { compilerOptions: { isCustomElement: (tag) => tag === 'h5p-player' } },
})
```

The element is a browser class, so it lives in a `.client.vue` component, which Nuxt never renders
on the server. The runtime is bound ahead of `src`:

```vue
<!-- app/components/H5P.client.vue -->
<script setup lang="ts">
import '@missing-elements/h5p-offline-player'
import { runtime } from '@missing-elements/h5p-runtime'

defineProps<{ src: string }>()
</script>

<template>
  <h5p-player :runtime="runtime" :src="src" @finished="console.log($event.detail)" />
</template>
```

```vue
<H5P src="/course.h5p" />
```

Nuxt's Vite build emits the Service Worker, the runtime and its fonts under `/_nuxt/`; there is
nothing to copy. `@xapi` and `@statechange` listen the same way ([API](../api.md)).

Checked with Nuxt 4.7, in `nuxt dev` and in `nuxt build` run with Node.
