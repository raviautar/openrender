---
name: design-system
description: Build, change and use design systems in OpenRender. Use for a design system, brand kit, style guide, design tokens, type scale or component library, one built from a codebase, site or brand files, or a design, deck or dashboard that should use one.
---

# Design systems in OpenRender

A design system is a folder of files the page shows as one long column: the Overview (the cover and the README, the brand book), any further `*.md` sections, Colours, Typography, Spacing, Corner radius, Shadows, other token families, Components and Assets. The person edits the same files on the page. Every save regenerates `tokens.css`, `manifest.json`, the cards under `api/` and the README's generated sections.

Read the openrender skill as well, before the first write: the loop all types share, what makes a render theirs, and your answer at the end (under 90 words; after a change they asked for, 40 at most).

## The loop

Follow the openrender skill's loop; read with `get_design_system` (with `path`, one file), write with `write_design_system`. On top of it:

1. `create_artifact {type: "design-system", title, about}` before you gather, decide or look for anything, and give the link: its page has the title and `about` at once. Then the brand's real sources (see below): never invent a palette when one exists.
2. `write_design_system {id, files, note}`: `tokens.json` first and by itself, as soon as the colours and the type are decided and before you write the rest (in a script too), so the user has something to look at (for a design the user is waiting on, after its first board, with `components/bundle.css`, the classes its boards share, and the rest once its first boards are up: the design skill); then the brand book, the cover, the components and the drawings in a call or two, each all or none. Files you drew or have on this computer go in the same call, `{"assets/Icons/lamp.svg": {"from": "<the file's path>"}}`, or a folder of them as one, `{"assets/Icons/": {"from": "<the folder>"}}`; so do logos and pictures. A font goes in with `upload_design_system_asset {id, path, from}`, which lists it in tokens.json. A font or logo that is there already isn't replaced unless you read it or give its `base`: give yours another path, or ask the user which one to keep.
3. The answer lists every value in tokens.json that was skipped, with why. Fix them and write again until nothing is skipped.
4. `look_at {id}` to see the page (parts with `part`), and `get_design_system {id}` to read it as the next agent will.

## The files

Paths are under `project/`, given without that prefix.

| Path | What it is |
| --- | --- |
| `README.md` | The brand book: the rules a person or an agent follows. The page shows it first, so it opens with what the owner needs, half a screen in their words and without token names: the idea in a line, what to do, what not. Then, under a heading of its own, the rules that name tokens (`Body copy is body in ink on surface`), not adjectives. Two generated sections are added after a `---`; leave them. |
| `*.md`, `guides/*.md` | Further sections, shown after the Overview, titled by their first heading. |
| `tokens.json` | Every token (the grammar below). |
| `design-system.json` | The index: `{title, namespace, libraries: [{name, version, global, file}], groups, assetGroups: {Group: {name, tile: "l"\|"m"\|"s"\|"xs", order: [file names]}}}`. `groups` orders component groups and asset sets. |
| `components/<Comp>/preview.html` | A live preview. Line 1 is the marker: `<!-- @dsCard group="Actions" height=88 -->` (height 40 to 4000, 120 if left out). It is shown about 700 wide on a computer, less in a small window: let its parts wrap. |
| `components/<Comp>/README.md` | Usage notes; the first sentence is the summary agents read. |
| `components/bundle.css` | The components' styles, as classes made of `var(--name)`, every state included (`:hover`, `:focus-visible`, `[disabled]`, an error). Loaded into every preview, and into every design, deck and web page on this system, so a component there follows it. |
| `components/bundle.js` | Only for components that need a script. Loaded into every preview; one classic script that assigns `window.<namespace>`. |
| `components/lib/*.js` | Libraries the previews need (React and the like), carried in the system and listed in `libraries`. A library listed but not carried makes the previews static, and the page says why. Nothing loads from a CDN. |
| `components/Cover/preview.html` | The cover: 960 wide, its height from the marker (240 to 360; past that it is cut). It heads the Overview and is the gallery card. A Cover with a README is a component instead. |
| `fonts/<file>` | woff2, woff, ttf or otf, listed in `type.fonts`. |
| `assets/<Group>/<file>`, `assets/<Group>/README.md` | Logos, icons, pictures in sets; the README is the set's usage note. |
| `tokens.css`, `manifest.json`, `api/` | Generated on every save. A write to them is skipped. |

Refused paths: dot files, `node_modules`, toolchain and agent files (`package.json`, `CLAUDE.md` and the like), 8.3 short names, `index.html`, `SKILL.md`, `artifact-type/`. A refused path refuses the whole write.

## tokens.json

```json
{
  "name": "Harbor",
  "color": { "themes": [{"id": "light", "name": "Light"}, {"id": "dark", "name": "Dark"}], "tokens": [
    {"name": "harbor", "value": {"light": "#1F5FA8", "dark": "#6AA5EA"}, "usage": "One primary action per screen"},
    {"name": "ink", "value": {"light": "#14202E", "dark": "#EEF2F7"}, "usage": "Body copy on surface"},
    {"name": "focus", "value": "{harbor}"}
  ]},
  "type": { "families": {"sans": "\"Brand Sans\", system-ui, sans-serif"},
    "fonts": [{"family": "Brand Sans", "file": "fonts/Brand.woff2", "weight": "400", "style": "normal"}],
    "groups": [{"name": "Text", "family": "sans", "styles": [{"name": "body", "fontSize": 15, "lineHeight": 1.5, "fontWeight": 400, "letterSpacing": "0", "usage": "Paragraphs"}]}] },
  "spacing": { "tokens": [{"name": "space-1", "value": 4}, {"name": "space-2", "value": 8}] },
  "radius": { "tokens": [{"name": "radius-md", "value": 8}] },
  "shadow": { "tokens": [{"name": "shadow-1", "value": {"light": "0 1px 2px rgba(0,0,0,.12)", "dark": "0 1px 2px rgba(0,0,0,.5)"}}] },
  "motion": { "note": "Durations", "tokens": [{"name": "fast", "value": "160ms"}] }
}
```

- Names: letters, digits, `_`, `.` and `-`, starting with a letter or digit, at most 64. A leading `--` or `.` is dropped. One namespace across every family but type.
- Colours: hex, `rgb()`, `hsl()`, `oklch()`, `oklab()`, `lab()`, `lch()`, `color()`, with plain numbers. No named colours, no `var()`: alias another token as `{name}`. An alias that is missing, points at itself, loops or runs deeper than 16 is skipped.
- A plain value is the first theme's; a later theme without a value borrows the first's. Up to 8 themes.
- Lengths are numbers (px) or CSS lengths. In a family of your own (`border`, `size`) a number stays a number, so a length there needs its unit: `"1px"`. `lineHeight` is a ratio, or px from 10 up. A style also takes `textTransform` and `fontStyle`; any other key is listed as not used.
- `usage` says where a token goes. Name the grounds a text colour reads on ("on surface") and the page shows its contrast.
- Any other key holding `{tokens: [...]}` is a family of its own, titled from its key.
- Caps: 600 colours, 12 families, 12 type groups and 80 styles, 60 tokens in another family, 12 other families. DTCG-style nested maps are not read here (the family comes out empty and says so): give such a file to `import_file`.

## Building from real sources

- In a codebase: `sync_design_system {folder}` (or `openrender ds-sync <folder>`) reads the CSS and SCSS variables, the Tailwind config, JSON tokens, fonts, components and logos as text and makes a design system marked as synced from there. Point it at the app or package that holds the tokens, not at a whole monorepo. Read its notes: a config made by code, Less and JS theme objects aren't read, so add those by hand. Call it again when the code changed.
  - Edits made in OpenRender stay. When the code changed the same thing, nothing is written and the answer names it: ask the user, then call again with `edits: "mine"` or `"code"`.
  - Components come in as their source with their props, without previews: write the previews yourself.
- By hand, or where that finds too little: read the theme files, CSS custom properties, Tailwind config and the component library. Take the values as they are, keep their names where they make sense, and say in `usage` where each is used.
- From Figma: a tokens file (the Tokens Studio plugin's JSON, Figma's own export of variables, any W3C tokens file) goes in with `import_file` and is a design system: references, sums, themes, shadows and the colours the plugin lightens, darkens or mixes are worked out exactly. Then write the README, the components and the cover.
- From anything that shows whole pages (a site, screenshots, a brand book with examples), the README also says what no token holds: how wide the content is and where it starts, how the name stands in the bar (size, colour), whether a form stands on the page or in a card, how a price or a number looks. Whoever builds with the system guesses those otherwise.
- From screenshots: put them in first, `assets/Screens/<file>.png`. The answer measures each: its colours, its boxes with their size, corners and lines. Use those values, not what the picture looks like to you; a phone's screenshot is often twice as large as the phone's own pixels. A typeface is a guess from its shapes: say so in the README and ask the user for its name.
- From a PDF brand book: read every page. A colour given only as RGB or CMYK is written as hex (RGB when both are there); sizes given for screens count, not those in points for print.
- On a website: read its CSS for the colours, fonts, sizes and radii it really uses.
- Fonts: upload the files the brand ships when their licence lets you; otherwise name the family in a stack with a fallback and say in the README where it comes from.
- Components: their classes in `components/bundle.css`, one preview per component with its states side by side and named (default, hover, focus, disabled, error), not screenshots. A state only a pointer or the keyboard shows gets a class of its own as well (`.btn-primary:hover, .btn-primary.is-hover`), so the preview can show it. Keep the markup small and use the tokens by name.
- A logo: the name set in the brand's typeface, as `<text font-family="Overpass" font-weight="800">` in `assets/Logo/*.svg`. It goes in as outlines of that font (a family on Google Fonts, or the kit's own .ttf), and the answer says where its ink lies, so the mark beside it and the `viewBox` fit. Don't draw an alphabet: a typeface with the right character, and the one thing only they could have, is what makes a name theirs. Best it is a letter that is their work (the l of a candle maker with its wick burnt down), made from the font's own outline, so it keeps its height, weight and place and still reads as the letter at once; else a mark beside it.
- The mark alone is one simple shape in one or two flat colours. It still says what it is 16 px wide in a browser's tab, and in one colour on a van or a stamp: a `Logo` component shows it at 16, 32 and 180 px, with the name, on each ground it may stand on.
- Colours that carry words hold on each other: 4.5 to 1, from 24 px 3 to 1. Name the ground in `usage` and the page shows the number. A loud colour that can't carry words is a ground or an accent, and the README says which words go on it.
- The cover: the look in use, before any rule: the name and two or three real things made with it side by side (a shelf ticket and a bag, a poster and a price list, a button and a card), in the system's own colours and type, 960 wide and 240 to 360 high.

## How an agent reads one

`get_design_system` gives the README first (the brand book, then how to consume the system and an index of the cards), then a summary. Read the README, then the cards you need with `get_design_system {id, path}` (`api/tokens.md`, `api/components/<Comp>.md`). Use tokens by name, never their values.

## Using one elsewhere

- Is an old colour gone everywhere? `search_artifacts {id, query: "#E4572E"}` looks in all of one artifact's files: ask it for the system and for each design and deck on it.
- A design or a deck: `use_design_system {id, system}`. Its `tokens.css` (with the fonts) loads first in every board and slide, so `var(--name)` and the type classes work there, and `components/bundle.css` with them: copy a component's markup from its card with its class names (its scripts don't load); a deck also takes its ground, ink, accent, lines and body font. `get_canvas` and `get_deck` name the system.
- Start on one: `create_artifact {type, title, design_system: "<id>"}`. Left out, a design, a deck or an animation takes the user's default if they set one (the answer says so); `null` is none. `use_design_system {system}` without an id sets the default, only when the user asks.
- A dashboard, doc, sheet, whiteboard, animation, web page or React component: `use_design_system {id, system}` too; the answer says what follows it there. An SVG, a Mermaid diagram, a 3D part and a code file take none: write the colours in them as values. All of them follow later edits of the system.

## Good to know

- A comment's `anchor` is `{system, section, name?, what?}`: the section (`readme`, `colors`, `type`, `spacing`, `radius`, `shadow`, `components`, `assets`, `o-<family>` or a section's id) and the row's name. Change that row; the rest is the comments skill.
- On disk a design system is `artifacts/<id>/project/`, the files above.
