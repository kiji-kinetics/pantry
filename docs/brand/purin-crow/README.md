# Purin crow

The Purin crow is a dark crow that looks at a custard pudding. It is a second
mark beside the Purin cat ([the Purin logo](../purin-logo/README.md)). The
owner chose this image on 30 November 2026. The mark has six flat colours:

| Colour  | Value     | Use                                |
| ------- | --------- | ---------------------------------- |
| Ink     | `#301D17` | The crow                           |
| Beak    | `#5E4B41` | The beak                           |
| Feet    | `#A8978A` | The feet                           |
| Custard | `#F0B141` | The pudding body                   |
| Caramel | `#B54D1F` | The sauce                          |
| Cream   | `#FBF0DC` | The ring of the eye, the icon tile |

The ink, the custard, the caramel and the cream are the colours of the cat
mark. Nothing uses the crow yet.

## Files

| File                  | What it is                                                                                               |
| --------------------- | -------------------------------------------------------------------------------------------------------- |
| `source.jpg`          | The image that the owner chose, 1024 pixels wide                                                         |
| `paths.json`          | The traced curves, in the 1024 pixels of the image. `eye` holds the ring, then the ink in it, as `x y r` |
| `crow-mark.svg`       | The mark on a transparent ground                                                                         |
| `crow-mark-cream.svg` | The cream crow on a transparent ground, for a dark ground                                                |
| `crow-icon.svg`       | The mark on its cream tile                                                                               |
| `icon-pack/`          | Favicons, application icons and PNG marks                                                                |

The icon pack has the same files as the pack of the cat mark; the README of
the Purin logo lists each file and the lines for the page head.

The crow is dark, so the mark belongs on a light ground. On a dark ground the
crow vanishes, and only the eye, the beak, the feet and the pudding show. Use
the cream crow there, or the icon: its tile carries its own cream ground.

The cream crow has the same curves as the mark, with the colours swapped. The
owner chose it on 30 November 2026. Its body is cream. The ring of the eye
and the feather lines are cut-outs, so the ground shows through them. The
beak and the feet are one brown, `#8B7868`, which shows on the cream body and
on a dark ground. Below 48 px the ring of the eye is thin.

The mark on a favicon is larger than on the application icon, because a
favicon is small. Below 32 px the feet and the feather lines merge with the
crow, and at 16 px the mark is a bird shape with a pudding.

## The trace

The trace changes no shape of the image. It does three things:

- It makes the pixel wobble of each edge smooth. Corners and tips do not move.
- It draws the eye as two true circles. The ring of the image is less than
  one pixel from a circle.
- It sets each colour to its value in the table.

A pixel compare of the mark with the image shows a difference on 0.1% of the
pixels, all on thin edges.

## Rebuild

To use a new image, replace `source.jpg` and trace it. The trace script
expects six flat colours and the same layout: a dark crow with one eye ring,
a grey beak, pale feet and one pudding.

```bash
python3 scripts/brand/trace-purin-crow.py
node scripts/brand/build-purin-crow.mjs
```

The first command writes `paths.json`. It needs Pillow, numpy, scipy and
contourpy. The second command writes every other file in this folder. To
change a colour or a size, edit the constants at the top of
`build-purin-crow.mjs` and run it again.
