# Mark assets

The Portal shows the Kiji mark, the turned キ (the owner chose it on
2 December 2026, in place of the cat mark).
`PantryMark` in `foundation/ui` draws it as inline SVG, so this folder holds
only the icons that a browser loads by address:

- `favicon.svg` and `favicon.ico`: the browser tab.
- `apple-touch-icon.png`: the iOS home screen.

`scripts/brand/build-kiji-logo.mjs` copies them from the icon pack in
`docs/brand/kiji-mark`. Do not edit them here: change the script, then run it.
