# Cubo UI guidelines

How Cubo looks, reads and behaves on screen. Every screen of the app follows this page. The visual board
[cubo.html](cubo.html) shows the same identity with pictures; when the two disagree, this page wins.

## Name

- The product is **Cubo**. Write it with a capital C in sentences and in lower case only in the drawn wordmark.
- In Portuguese, *cubo* is a cube and the hub of a wheel, where the spokes meet. Both meanings fit: an office of
  agents in one block, and one centre that every harness plugs into.
- In Portuguese text Cubo is masculine: "o Cubo", "do Cubo".
- Never name another product in the UI, the docs or the code to describe Cubo.

## Mark

The **Hub mark**: a cube seen corner-on, its three faces meeting at a central hub.

| Part         | Light     | Dark      | Token           |
| ------------ | --------- | --------- | --------------- |
| Top face     | `#FFD3B0` | `#FFD9BD` | `--cubo-top`    |
| Left face    | `#FF8A3D` | `#FF9550` | `--cubo-side`   |
| Right face   | `#E2560B` | `#F06A1D` | `--cubo-shade`  |
| Hub          | `#231A14` | `#FFF4EA` | `--cubo-hub`    |
| Gaps and ring | the colour behind the mark | | `--cubo-cut` (defaults to `--background`) |

- In the app, use `CuboMark` (`src/web/ui/components/brand/CuboMark.tsx`). It reads the tokens above, so it follows
  the theme by itself. On a surface other than the page background, set `--cubo-cut` to that surface's colour.
- Files: [cubo-mark.svg](cubo-mark.svg) for light backgrounds, [cubo-icon.svg](cubo-icon.svg) for the app icon.
- The smallest size is 16 px. Below 24 px, show the mark without the wordmark.
- Do not recolour the faces, rotate the cube, add shadows or outlines, or put the mark on orange.

The other directions on the board (Room for one more, Open plan, Floors, Top view) are not logos. Room for one more
may be used as an illustration, for example on an empty floor, where the free seat stands for the next hire.

## Wordmark

- The wordmark "cubo" is drawn, not typed: four round letters with an 8-unit stroke on a 60-unit height. Use
  `CuboWordmark` in the app and [cubo-wordmark.svg](cubo-wordmark.svg) elsewhere. It takes the text colour
  (`currentColor`).
- Horizontal lockup: the mark, then the wordmark at about two thirds of the mark's height, with a gap of a third of
  the mark. This is the lockup in the app bar.
- Stacked lockup (splash, About): the mark above the wordmark, centred.
- Clear space around a lockup: half the height of the mark on every side. Smallest wordmark: 56 px wide.
- Never set "Cubo" in a font to stand in for the wordmark.

## App icon

- The Hub mark at 68% of a rounded tile (corner radius 22.5% of the side) in ink `#231A14`, with the hub in
  `#FFF4EA`: [cubo-icon.svg](cubo-icon.svg). The favicon in `src/web/index.html` is the same drawing.
- The orange tile on the board is an alternative for marketing only.

## Colour

All colours are CSS custom properties in `src/web/ui/styles/global.css`, exposed to Tailwind as `bg-*`, `text-*`
and `border-*` utilities. Use the tokens, never raw colour values, in components. The only exceptions are
illustrations (the office scene, avatars) and documents that render outside the theme (slides, apps).

| Token                  | Light     | Dark      | Use                                                    |
| ---------------------- | --------- | --------- | ------------------------------------------------------ |
| `--background`         | `#F7F4F1` | `#17120F` | Page (paper)                                           |
| `--card`, `--popover`  | `#FFFFFF` | `#221A15` | Panels, cards, menus, the app bar's surfaces           |
| `--foreground`         | `#231A14` | `#F8EEE7` | Text (ink)                                             |
| `--muted-foreground`   | `#6B5E55` | `#B8A79B` | Secondary text                                         |
| `--muted`, `--secondary` | `#F1EBE6` | `#2A201A`, `#2C221C` | Quiet fills                               |
| `--rail`               | `#F1EBE6` | `#120E0B` | The side rail                                          |
| `--border`             | `#E8DFD8` | `#3A2D25` | Borders and dividers                                   |
| `--primary`            | `#E2560B` | `#FF8A3D` | Primary buttons, selected states, focus ring, progress |
| `--primary-foreground` | `#1F140C` | `#1F140C` | Text on `--primary`                                    |
| `--brand`              | `#B8430A` | `#FF9550` | Orange text and links (`text-brand`)                   |
| `--accent`             | `#FFE9DA` | `#3A2A1F` | Hover and highlighted rows                             |

### Status

Status colours stay away from orange so they never read as the brand.

| Status    | Token           | Light     | Dark      | Use                                        |
| --------- | --------------- | --------- | --------- | ------------------------------------------ |
| Done      | `--success`     | `#1F8A5B` | `#3CC48A` | Finished, reviewed, online                 |
| Needs you | `--warning`     | `#6D4AE0` | `#A08CFF` | Waiting on a person, permissions, limits   |
| Blocked   | `--destructive` | `#C8323A` | `#FF6B70` | Failed, stuck, destructive actions         |

Text on a solid `--warning` fill uses `--warning-foreground` (`text-warning-foreground`).

### Contrast

- Body text meets WCAG AA (4.5:1) on its background in both themes; borders and icons meet 3:1.
- Orange is never a text colour through `--primary`: orange text uses `--brand`, which is darker in light and lighter
  in dark so it stays readable.
- Never put white text on orange. Buttons use ink on `--primary` in both themes.

## Type

- **Rubik** (variable, freely licensed, bundled with `@fontsource-variable/rubik`) for everything in the interface:
  headings, body, buttons, labels and numbers. Tailwind: `font-sans` and `font-display` both resolve to Rubik.
- **IBM Plex Mono** only for code, commands, paths, diffs and terminal output (`font-mono`).
- Weights: 400 for body, 500 for emphasis and names, 600 to 700 for headings and buttons.
- Headings use sentence case and tight tracking (`tracking-tight`). No all-caps labels.

## Shape and layout

- Radius: `--radius` (0.7rem) for cards and dialogs, smaller steps (`rounded-md`, `rounded-sm`) for controls inside
  them. Pills only for counts and status badges.
- Flat surfaces separated by borders and the warm paper; shadows only on floating layers (menus, dialogs, drawers).
- Components are shadcn-style on Tailwind 4 and Radix (`src/web/ui/components/primitives`). Build on them rather than
  styling raw elements.
- Every screen works in light, dark and system themes, from phone width up, with visible keyboard focus and
  reduced motion respected.

## Writing

- Every text exists in English and Portuguese (pt-PT), in `src/web/ui/i18n/en.ts` and `pt.ts`. Portuguese uses the
  formal "você" forms the app already uses ("Abra", "Contrate").
- Plain, specific and active: say what happens ("New task", "Hire an agent"), and keep an action's name the same
  through the whole flow.
- Errors say what went wrong and what to do next. Empty states invite the next step.
- The office vocabulary is shared by the UI and the code: floors, departments, desks, the lounge, tasks, review,
  hiring.
