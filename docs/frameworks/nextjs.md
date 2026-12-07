# H5P in Next.js

Play a `.h5p` file in a Next.js app: no H5P server, no extraction step.

```bash
npm install @missing-elements/h5p-offline-player @missing-elements/h5p-runtime
```

The element is a browser class, so it is imported in an effect of a client component, never on
the server. The runtime is set before the package:

```tsx
// app/H5P.tsx
'use client'

import { useEffect, useRef } from 'react'
import type { H5PPlayerElement } from '@missing-elements/h5p-offline-player'

export function H5P({ src }: { src: string }) {
  const ref = useRef<H5PPlayerElement>(null)

  useEffect(() => {
    let current = true
    Promise.all([
      import('@missing-elements/h5p-offline-player'),
      import('@missing-elements/h5p-runtime'),
    ]).then(([, { runtime }]) => {
      if (!current || !ref.current) return
      ref.current.runtime = runtime
      ref.current.src = src
    })
    return () => {
      current = false
    }
  }, [src])

  return <h5p-player ref={ref} />
}
```

```tsx
// app/page.tsx
import { H5P } from './H5P'

export default function Page() {
  return <H5P src="/course.h5p" />
}
```

Declare the tag for TypeScript as in [React](react.md). Next emits the Service Worker, the runtime
and its fonts under `/_next/static/media/`, with Turbopack, its default bundler, and with
`--webpack` alike; there is nothing to copy and nothing to add to `next.config`. Listen for
`finished` and `xapi` on `ref.current` for the results ([API](../api.md)).

Checked with Next.js 16.5, with Turbopack and with `--webpack`, in `next dev` and in `next build`
run by `next start`.
