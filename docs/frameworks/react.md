# H5P in React

Play a `.h5p` file in a React app with Vite: no H5P server, no extraction step.

```bash
npm install @missing-elements/h5p-offline-player @missing-elements/h5p-runtime
```

A component that sets the runtime before the package, then listens for the result:

```tsx
// src/H5P.tsx
import { useEffect, useRef } from 'react'
import '@missing-elements/h5p-offline-player'
import { runtime } from '@missing-elements/h5p-runtime'
import type { H5PPlayerElement } from '@missing-elements/h5p-offline-player'

export function H5P({ src, onFinished }: { src: string; onFinished?: (event: Event) => void }) {
  const ref = useRef<H5PPlayerElement>(null)

  useEffect(() => {
    const player = ref.current!
    player.runtime = runtime
    player.src = src
    if (!onFinished) return
    player.addEventListener('finished', onFinished)
    return () => player.removeEventListener('finished', onFinished)
  }, [src, onFinished])

  return <h5p-player ref={ref} />
}
```

```tsx
<H5P src="/course.h5p" onFinished={(event) => console.log(event)} />
```

TypeScript does not know the tag in JSX until it is declared:

```ts
// src/h5p-player.d.ts
import type { DetailedHTMLProps, HTMLAttributes } from 'react'
import type { H5PPlayerElement } from '@missing-elements/h5p-offline-player'

declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      'h5p-player': DetailedHTMLProps<HTMLAttributes<H5PPlayerElement>, H5PPlayerElement>
    }
  }
}
```

Vite emits the Service Worker, the runtime and its fonts as assets in both `vite` and
`vite build`; there is nothing to copy. The page must be served over `https://` or from
`localhost`. Every attribute and event is in the [API](../api.md); `finished` and `xapi` carry
the results.

Checked with React 19.3 and Vite 8.4, in `vite` and in a `vite build` served by `vite preview`.
