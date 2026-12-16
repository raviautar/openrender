---
name: design-system
description: Build, change and use design systems in OpenRender: a brand book (README), colour tokens across themes, type styles and fonts, spacing, corner radius, shadows, components with live previews, a cover and assets, all as files. Use when the user asks for a design system, a brand kit, a style guide, design tokens, a type scale or a component library in OpenRender, wants one built from their codebase, website or brand files, sends comments on a token, a style, a component or an asset of a design system, or wants a design, a deck or a dashboard to use one.
---

# Design systems in OpenRender

A design system is a folder of files the page shows as one long column: the Overview (the cover and the README, the brand book), any further `*.md` sections, Colors, Typography, Spacing, Corner radius, Shadows, other token families, Components and Assets. The person edits it on the page (tokens, styles, notes, uploads, the README in place) and you edit the same files. Every save regenerates `tokens.css`, `manifest.json`, the cards under `api/` and the README's generated sections.

## The loop

1. `create_artifact {type: "design-system", title}` and give the user the link. The page redraws as you write.
2. Gather the brand's real sources first (see below). Never invent a palette when one exists.
3. `write_design_system {id, files, note}`: the whole first cut in one call (all or none). Fonts and logos go in the same call as `{"base64": "..."}`, or one at a time with `upload_design_system_asset`.
4. Read the answer: it lists every value tokens.json holds that was skipped, with why. Fix them and write again until nothing is skipped.
5. `get_design_system {id}` to see it as the next agent will. Say in a line what is in it and give the link.

Before every change, `get_design_system` or `read_design_system_file`: the person edits too.

## The files

Paths are under `project/`, given without that prefix.

| Path | What it is |
| --- | --- |
| `README.md` | The brand book: the rules a person or an agent follows. Write rules that name tokens (`Body copy is body in ink on surface`), not adjectives. Two generated sections are added after a `---`; leave them. |
| `*.md`, `guides/*.md` | Further sections, shown after the Overview, titled by their first heading. |
| `tokens.json` | Every token (the grammar below). |
| `design-system.json` | The index: `{title, namespace, libraries: [{name, version, global, file}], groups, assetGroups: {Group: {name, tile: "l"\|"m"\|"s"\|"xs", order: [file names]}}}`. `groups` orders component groups and asset sets. |
| `components/<Comp>/preview.html` | A live preview. Line 1 is the marker: `<!-- @dsCard group="Actions" height=88 -->` (height 40 to 4000, 120 if left out). |
| `components/<Comp>/README.md` | Usage notes; the first sentence is the summary agents read. |
| `components/bundle.css`, `components/bundle.js` | Loaded into every preview. bundle.js is one classic script that assigns `window.<namespace>`. |
| `components/lib/*.js` | Libraries the previews need (React and the like), carried in the system and listed in `libraries`. A library listed but not carried makes the previews static, and the page says why. Nothing is loaded from a CDN. |
| `components/Cover/preview.html` | The cover: 960 wide, its height from the marker. It heads the Overview and is the gallery card. A Cover with a README is a component instead. |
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
- Lengths are numbers (px) or CSS lengths. `lineHeight` is a ratio, or px from 10 up.
- `usage` says where a token goes. Name the grounds a text colour reads on ("on surface") and the page shows its contrast.
- Any other key holding `{tokens: [...]}` is a family of its own, titled from its key.
- Caps: 600 colours, 12 families, 12 type groups and 80 styles, 60 tokens in another family, 12 other families. DTCG-style nested maps are not read: the family comes out empty and says so.

## Building from real sources

- In a codebase: read the theme files, CSS custom properties, Tailwind config, the component library. Take the values as they are, keep their names where they make sense, and say in `usage` where each is used.
- On a website: read its CSS for the colours, fonts, sizes and radii it really uses.
- Fonts: upload the files the brand ships when their licence lets you; otherwise name the family in a stack with a fallback and say in the README where it comes from.
- Components: one preview per component in its states, built from the bundle, not screenshots. Keep the markup small and use the tokens by name.
- The cover: the name, a line, and the system's own colours and type, 960 wide.

## How an agent reads one

`get_design_system` gives the README first (the brand book, then how to consume the system and an index of the cards), then a summary. Read the README, then the cards you need with `read_design_system_file` (`api/tokens.md`, `api/components/<Comp>.md`). Use tokens by name, never their values.

## Using one elsewhere

- A design or a deck: `use_design_system {id, system}`. Its `tokens.css` (with the fonts) loads first in every board and slide, so `var(--name)` and the type classes work there; a deck also takes its ground, ink, accent, lines and body font. `get_canvas` and `get_deck` name the system. The person can pick one in the side panel's Properties.
- A dashboard: `edit_dashboard` with `dash/look` = `{"system": {"name": "<title>", "designSystem": "<id>"}}`. The page takes the system's colours, fonts and corners and follows later edits. Properties lists design systems beside the looks.

## Comments

A comment on a design system comes with `anchor: {system, section, name?, what?}`: the section (`readme`, `colors`, `type`, `spacing`, `radius`, `shadow`, `components`, `assets`, `o-<family>` or a section's id) and the row's name. Change that row, answer in a line, resolve.

## CLI

`openrender new design-system [title]`, `openrender ds <id> [path]` (the summary, or one file; `--json`), `openrender ds-write <id> [file|-]` (`{files, note}`), `openrender ds-upload <id> <file> <path>`.
