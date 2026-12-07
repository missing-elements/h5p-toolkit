# H5P in Angular

Play a `.h5p` file in an Angular app: no H5P server, no extraction step.

```bash
npm install @missing-elements/h5p-offline-player @missing-elements/h5p-runtime
```

Angular's builder bundles the element but emits none of the files it loads, so `angular.json`
copies both packages' `dist/` into the build, beside each other:

```json
"assets": [
  { "glob": "**/*", "input": "public" },
  { "glob": "**/*", "input": "node_modules/@missing-elements/h5p-offline-player/dist", "output": "h5p-player" },
  { "glob": "**/*", "input": "node_modules/@missing-elements/h5p-runtime/dist", "output": "h5p-player/frame-assets" }
]
```

The element then names where they are, with `sw` and `assets-base`. It is a browser class, so it
is imported in `afterNextRender`, which never runs during server rendering; the tag plays once
it has loaded:

```ts
import { CUSTOM_ELEMENTS_SCHEMA, Component, afterNextRender } from '@angular/core'

@Component({
  selector: 'app-course',
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  template: `
    <h5p-player
      sw="/h5p-player/h5p-sw.js"
      assets-base="/h5p-player/frame-assets/"
      src="/course.h5p"
      (finished)="onFinished($event)"
    ></h5p-player>`,
})
export class Course {
  constructor() {
    afterNextRender(() => import('@missing-elements/h5p-offline-player'))
  }

  onFinished(event: Event) {
    console.log(event)
  }
}
```

`(xapi)` and `(statechange)` listen the same way ([API](../api.md)). After upgrading the packages,
build again: the copies are taken from `node_modules` on every build.

Checked with Angular 22.3, in `ng serve` and in `ng build`, served as static files and, with
server rendering, by its Node server.
