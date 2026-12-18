# Cubo UI guidelines

How Cubo looks, reads and behaves on screen. Every screen of the app follows this page. The visual board
[cubo.html](cubo.html) shows the same identity with pictures; when the two disagree, this page wins.
[names.html](names.html) is the historical naming study: it keeps the colours each proposal had then, including Cubo's
first orange, and does not show the current palette.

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
| Top face     | `#C7D2FE` | `#C7C8FF` | `--cubo-top`    |
| Left face    | `#818CF8` | `#A5A6FF` | `--cubo-side`   |
| Right face   | `#4F46E5` | `#6366F1` | `--cubo-shade`  |
| Hub          | `#161A2B` | `#F6F7FB` | `--cubo-hub`    |
| Gaps and ring | the colour behind the mark | | `--cubo-cut` (defaults to `--background`) |

- In the app, use `CuboMark` (`packages/console/src/ui/components/brand/CuboMark.tsx`). It reads the tokens above, so it follows
  the theme by itself. On a surface other than the page background, set `--cubo-cut` to that surface's colour.
- Files: [cubo-mark.svg](cubo-mark.svg) for light backgrounds, [cubo-icon.svg](cubo-icon.svg) for the app icon.
- The smallest size is 16 px. Below 24 px, show the mark without the wordmark.
- Do not recolour the faces, rotate the cube, add shadows or outlines, or put the mark on indigo.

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

- The Hub mark at 68% of a rounded tile (corner radius 22.5% of the side) in ink `#161A2B`, with the hub in
  `#F6F7FB`: [cubo-icon.svg](cubo-icon.svg). The favicon in `packages/console/index.html` is the same drawing.
- The indigo tile on the board is an alternative for marketing only.

## Colour

All colours are CSS custom properties in `packages/console/src/ui/styles/global.css`, exposed to Tailwind as `bg-*`, `text-*`
and `border-*` utilities. Use the tokens, never raw colour values, in components. The only exceptions are
illustrations (the office scene, avatars) and documents that render outside the theme (slides, apps).

| Token                  | Light     | Dark      | Use                                                    |
| ---------------------- | --------- | --------- | ------------------------------------------------------ |
| `--background`         | `#F6F7FB` | `#0F1220` | Page (paper)                                           |
| `--card`, `--popover`  | `#FFFFFF` | `#181C2E` | Panels, cards, menus, the app bar's surfaces           |
| `--foreground`         | `#161A2B` | `#E9EBF5` | Text (ink)                                             |
| `--muted-foreground`   | `#5B6178` | `#9AA1BD` | Secondary text                                         |
| `--muted`, `--secondary` | `#EEF0F7` | `#1E2338` | Quiet fills                                          |
| `--rail`               | `#EEF0F7` | `#0B0D18` | The side rail                                          |
| `--border`             | `#E2E5EF` | `#2A3050` | Borders and dividers                                   |
| `--primary`            | `#4F46E5` | `#8B8CFF` | Primary buttons, selected states, focus ring, progress |
| `--primary-foreground` | `#FFFFFF` | `#0F1220` | Text on `--primary`                                    |
| `--brand`              | `#4338CA` | `#A5A6FF` | Indigo text and links (`text-brand`)                   |
| `--accent`             | `#E8E7FF` | `#262B52` | Hover and highlighted rows                             |

### Status

Status colours stay away from indigo so they never read as the brand.

| Status    | Token           | Light     | Dark      | Use                                        |
| --------- | --------------- | --------- | --------- | ------------------------------------------ |
| Done      | `--success`     | `#1F8A5B` | `#3CC48A` | Finished, reviewed, online                 |
| Needs you | `--warning`     | `#B45309` | `#FFB547` | Waiting on a person, permissions, limits   |
| Blocked   | `--destructive` | `#C8323A` | `#FF6B70` | Failed, stuck, destructive actions         |

Text on a solid `--warning` fill uses `--warning-foreground` (`text-warning-foreground`). Text on a solid
`--destructive` fill uses `--destructive-foreground` (`text-destructive-foreground`): white in light, dark ink
(`#1F0A0C`) in dark. Text on a solid `--success` fill uses `--success-foreground` (`text-success-foreground`): dark
ink in both themes (`#010604` in light, `#04140C` in dark), because white reaches only 4.33:1 on the light `#1F8A5B`.
Never write plain white (`text-white`, `text-white/80`, `text-[#fff]`, `fill-white`, `stroke-white`, `fg: 'white'`,
`color: '#fff'`, `#ffff`, `#ffffff80`, `fill="white"`, `stroke="white"`, `rgb(255 255 255)`) on a status fill; a test in `theme.test.ts`
forbids it anywhere in a UI file. `background-color` and `bg-white` are not text and are allowed. The only exemption is
the ping-pong net in the office scene (`fill="rgb(255 255 255 / 0.75)"`), which is scene art, not text on a fill.

A tint such as `bg-warning/15` is not a solid fill: text on it uses `text-foreground`, as `StatusBadge` does, and the
status colour goes in an icon or a dot beside it. Amber text on a warning tint is not allowed: in light it reaches only
4.08:1 over `--card` and 3.83:1 over `--background`. A test in `theme.test.ts` forbids `text-warning` together with
`bg-warning/NN` or `bg-warning/[…]` in one class list (one string, or a whole `className=` value or `cn(...)` call,
so `cn('bg-warning/15', late && 'text-warning')` is caught) and pins those ratios.

### Contrast

- Body text meets WCAG AA (4.5:1) on its background in both themes; borders and icons meet 3:1.
- Brand-coloured text uses `--brand`, which is darker than `--primary` in light and lighter in dark so it stays
  readable on every surface.
- Text on `--primary` uses `--primary-foreground`: white in light, ink in dark.
- Focus rings use `--ring` at full strength, so they meet 3:1 against the surface next to them. A control that is
  itself filled with `--primary` when on (a checked switch) draws its ring with a 2 px gap in `--background`.
- Quiet text on the rail uses `--rail-foreground` at 80%, never less.

## Type

- **Rubik** (variable, freely licensed, bundled with `@fontsource-variable/rubik`) for everything in the interface:
  headings, body, buttons, labels and numbers. Tailwind: `font-sans` and `font-display` both resolve to Rubik.
- **IBM Plex Mono** only for code, commands, paths, diffs and terminal output (`font-mono`).
- Weights: 400 for body, 500 for emphasis and names, 600 to 700 for headings and buttons.
- Headings use sentence case and tight tracking (`tracking-tight`). No all-caps labels.

## Shape and layout

- Radius: `--radius` (0.7rem) for cards and dialogs, smaller steps (`rounded-md`, `rounded-sm`) for controls inside
  them. Pills only for counts and status badges.
- Flat surfaces separated by borders and the cool paper; shadows only on floating layers (menus, dialogs, drawers).
- Components are shadcn-style on Tailwind 4 and Radix (`packages/console/src/ui/components/primitives`). Build on them rather than
  styling raw elements.
- Every screen works in light, dark and system themes, from phone width up, with visible keyboard focus and
  reduced motion respected.

## Writing

- Every text exists in English and Portuguese (pt-PT), in `packages/console/src/ui/i18n/en.ts` and `pt.ts`. Portuguese uses the
  formal "você" forms the app already uses ("Abra", "Contrate").
- Plain, specific and active: say what happens ("New task", "Hire an agent"), and keep an action's name the same
  through the whole flow.
- Errors say what went wrong and what to do next. Empty states invite the next step.
- The office vocabulary is shared by the UI and the code: floors, departments, desks, the lounge, tasks, review,
  hiring.
