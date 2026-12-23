# Wallshader, stop anywhere: the alternate version

An alternate to the studio in `docs/wallshader.md`, at `/alt`. The studio is untouched: this adds `src/pages/alt.astro`
and `src/alt/`, and reuses the engine, the twenty pieces and the still export without editing them.

## The reading behind it

The request was to find the "10x improvement" a designer friend saw. Their notes were not shared, so this is our
interpretation, not theirs.

> In the studio, the best idea in the product, stopping time, is a button called Freeze.
> Everyone who scrolls already stops. So let scrolling move time, and let stopping make the wallpaper.

| Area | Studio | Alternate |
|---|---|---|
| Memorability | A dial that browses, and a Freeze button to discover | One rule: scroll moves time, stopping makes a wallpaper |
| Grid and space | All twenty pieces share one template: title lower left, dial in the bottom 160 px | Five layouts, from a full-bleed picture to a phone on an empty field of colour |
| Hierarchy | Save, menu, title, dial, Customise, Freeze and Preview on the first screen | One picture and one sentence. The clock and one button arrive on stopping |
| Narrative | The wheel changes artwork; there is no beginning or end | Time, rewind, colour, two screens, twenty fast cuts, then your own frames |
| Motion | The same tumbler turn joins every pair | Each join comes from the artwork: a moon, petals, a dune |

## How it works

- One number, screens scrolled, decides everything (`scene()` in `src/alt/main.ts`). Scrolling back is exact, and native
  scrolling is kept, so wheel, touch and keyboard all work.
- About 170 ms after the last movement the frame holds, its clock appears, and the ink is measured from the picture.
  Resting a little longer keeps the frame, up to twelve. The last page is made of those frames.
- A kept frame opens alone, where its colours, moment, screen and size can change before saving a PNG.
- Headline letters smear sideways with scroll speed. With reduced motion they do not, and nothing drifts or flashes.

## No reflows, no repaints

Scrolling, stopping, pointing and scrubbing never lay out or repaint the page. Everything that moves is a composited layer that
only changes `transform`, `opacity` or `filter`. Rules to keep when adding to it:

- **Text that changes is a strip that slides** (`src/alt/reel.ts`). Every value is written once, behind a one-line window.
- **Ink turns black with `filter: invert(1)`** (`.dark`), not `color`. Shadows on hover are a second box that fades in.
- **Letters smear with `scaleX`.** Changing `font-stretch` laid out every headline on every frame.
- **One clock per place it can stand**, five in all, faded in and out rather than moved.
- **`inert` and `pointer-events` repaint everything inside them** when they switch. `reach()` uses `tabindex` and `aria-hidden`
  instead, the list of twenty ignores the pointer in script, and a closed frame waits under the film with `z-index`.
- **Rest at `scaleX(.001)`, not `scaleX(0)`**, which Chrome throws away and paints again.

Chrome timeline traces of the same scripted visit, before and after (13 parts on desktop, 10 on phone):

| | Reflows | Repaints | Layout shifts | Style, layout and paint time |
|---|---|---|---|---|
| Desktop, 1280 × 720 | 536 → 2 | 1,270 → 31 | 44 → 0 | 1,821 → 291 ms |
| Phone, 390 × 844 | 465 → 2 | 961 → 30 | 13 → 0 | 1,178 → 272 ms |

The times come from a slow software renderer, so only their ratio means anything. What is left, on purpose:

- One small layout when a frame is kept, while the film stands still, because a print is added to the last page.
- One when the clock's minute changes.
- Chrome repainting the empty page behind the film about once a screen of scrolling, as it does on any long page.
- The colour swatches when a frame is opened, the thumbnail when one is kept, and focus rings.
- Loading, resizing and turning the sound on, which are not animated.

## What it leaves out

Sliders, individual colour stops, crops, Home Screen icons, iPhone Duo, video loops, Live Photos, undo, favourites and share links
exist only in the studio. Kept frames live until the page is reloaded.

## What was tested

Chromium with a software renderer, at 1440 × 900 and 390 × 844: every scene, scroll and rewind, hover and click in the
list, opening a frame, changing colour and screen, a saved 1260 × 2736 PNG, reduced motion, WebGL 2, and WebGPU for the
main scenes. **Not tested:** frame rate on real hardware, Safari, Firefox, a real phone, or anyone's first visit.
