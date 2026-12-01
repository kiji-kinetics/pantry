# Mark assets

The Portal shows the Kiji cat mark (the owner chose it on 19 November 2026).
`PantryMark` in `foundation/ui` draws it as inline SVG, so this folder holds
only the icons that a browser loads by address:

- `favicon.svg` and `favicon.ico`: the browser tab.
- `apple-touch-icon.png`: the iOS home screen.

`scripts/brand/build-kiji-logo.mjs` copies them from the icon pack in
`docs/brand/kiji-mark`. Do not edit them here: change the script, then run it.
