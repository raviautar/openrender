---
name: motion
description: Make and change short animations in OpenRender (type motion): scenes, moving words and shapes, counters, captions and sounds. Use for an animation, a motion graphic, a short video, a product teaser, a social clip or reel, an animated chart or number, a title or an intro, or captions from an SRT or VTT file.
---

# Animations in OpenRender

An animation is one file, `project/motion.json`, and the pictures, videos, sounds and fonts it names in `assets/`. It has scenes, scenes have elements, and elements have keys. The same file and the same time always give the same picture, so what you see in a frame is what the video shows. The user plays it, drags things and times on its page, and edits words beside you.

Read the openrender skill as well, before the first write: the loop all types share, what makes a render theirs, and your answer at the end (under 90 words; after a change they asked for, 40 at most).

Follow the loop in the openrender skill. Here you read with `get_motion` before every change and look with `look_at {id, times}`.

## Work in this order

1. **Beats on paper.** Write one line per scene before any JSON: what the viewer learns, the words on screen, the one thing that moves, how many seconds. A clip of 15 seconds has 3 to 5 beats. The first says why to watch, the last says what to remember or do.
2. **A look.** One ground, one ink, one accent, at most two fonts (a brand with two colours: the light one is ink and accent both), taken from the subject or the user's brand (`design_system` in `create_artifact`). Put them in `theme` and use `var(--accent)` everywhere, so a change of mind is one edit. A name in `theme` wins over the design system's.
3. **Make it.** `create_artifact {type: "motion", title, motion}` with the first scenes, and give the user the link. With pictures or sounds of the user's, make it without `motion`, put the files in with `write_file`, then write it all with `write_motion {id, base, motion}`. Build each scene at rest first: where everything stands when it has arrived. Then add how it arrives.
4. **Look at frames.** `look_at {id, times: [1.2, 3.8, "0:06"]}` gives up to 12 in one picture. Every write answers with `look_at_times`: each scene at rest. Add 0, one in the middle of an arrival and one halfway through a transition.
5. **Fix and look again.** Put right every line in `warnings`, then what you see: crowded, off balance, too small, empty for too long.
6. Say in a line or two what it shows and how long it is, with the link.

You see single frames, not the movement. Say so when the user asks how it feels, and go by the timing rules below.

## What makes it good

- **One idea per scene.** One thing to read and one thing to watch. A second sentence is a second scene, or takes the first one's place in the same picture when the picture is the point (a title sequence).
- **Big type.** On a frame 1080 high or wide: headlines 110 to 260 px, supporting words 44 to 60, nothing under 36. Many people watch on a phone. Tighten big type: `tracking: -0.03`, `lineHeight: 1`. A letter is about 0.55 of its size wide, so 13 letters at 150 px take some 1,070 px: count before you place a headline, and give a long one `w` with `fit: "shrink"`.
- **Time to read.** A text stands still for at least a third of a second per word after it has arrived, and never less than a second. Nothing else arrives while a long line is being read.
- **Stagger.** Parts of one thing follow each other by 0.04 to 0.12 s: words 0.06 to 0.1, letters 0.03 to 0.04, cards 0.1. Keep a whole group under 0.8 s. The most important part comes first.
- **Ease.** What arrives slows down (`out`, the default for `in`). What leaves speeds up and is quicker. What goes from place to place is `inOut`. `linear` is for a slow camera and progress lines. `back` and `spring` are for small, light things: a dot, a badge, a cup.
- **Lengths.** Arrivals 0.4 to 0.7 s, leavings 0.25 to 0.4, moves across the frame 0.6 to 0.9.
- **Overlap.** Nothing waits for the thing before it to finish: start the next 0.1 to 0.3 s before. Under a transition the old scene keeps moving and the new one starts its own arrivals from about 0.4 s.
- **Transitions carry meaning.** A `cut` is right most of the time. `push` is the next step in a row, `fade` a change of time, `wipe` a turn in the story. One kind for the whole piece, at most one other for the end. A thing that ends scene one where scene two begins (same place, size and colour, then `cut`) beats any transition.
- **Restraint.** One kind of arrival for headlines throughout, a plain fade for the rest. No glow (unless light is the subject), no blur on everything, no spinning, no `loop` unless something really floats. If a scene works without an effect, leave it out.
- **Contrast.** Words stand on a plain ground or on their own panel, light on dark or dark on light. On a picture, put a shape under the words that fades from a dark tone of the picture itself to nothing: `"fill": "linear-gradient(180deg, rgba(14,30,52,0.75), rgba(14,30,52,0))"`.
- **Space.** Keep a margin of 7% of the frame on every side. Line things up on one edge or on the middle, and stay with it.
- **A first frame.** Cards, feeds and players show frame 0 before anything plays, so it isn't empty: the ground, a picture or the main shape stands there from 0, and the words arrive. A chart has its title, its axis and its first bar then.
- **Alive while it rests.** A scene that stands still for 2 s or more looks like a slide. Give it one slow thing: a camera that goes in (`"camera": {"keys": {"zoom": [[0, 1], ["tail", 1.04, "linear"]]}}`), a picture that drifts, a line that goes on. Put words that must stay put in `over`, or give them `"depth": 0`.
- **Fill the frame.** Look at each scene at rest: if a third of it is empty and that isn't the point, make the words or the picture bigger. Centre what stands alone; don't leave everything in the top half.
- **An end that rests.** Everything has arrived 1.5 s or more before the end, and nothing leaves: the last frame is the one people remember.

**For a phone (1080 × 1920).** Apps cover the edges: keep words and what matters out of the top 220 px, the bottom 400 px, and the right 160 px in the lower half. Put the hook in the first second, with words, because most people watch without sound. Captions go in the middle (`captionStyle: {"position": "middle"}`), with the headline above and the picture below.

**Photos.** A photo fills the frame and drifts. One that is wider than the frame gets the frame's `h` and a `w` in its own proportion (16:9 in 1080 × 1920: `"w": 3413, "h": 1920`), and moves over 60 to 120 px of what is left over: `"keys": {"x": [[0, 500], ["tail", 580, "linear"]]}`. 3 to 5 seconds each, a `fade` between them, the next one drifting the other way. A photo smaller than half the size it is shown at gets soft: show it smaller, on the ground. Words you made up yourself are stand-ins: say so to the user.

**Captions.** One thought each, 1 to 4 seconds, at most two lines, as it is said. Name the scene (`scene`) and they move along when scenes change length. When the user has an SRT or VTT file, read it and send its text: `edit_motion {id, captions: "1\n00:00:00,500 --> ..."}`. It replaces the captions that are there. For a voice the user recorded or gave you, send the words alone, `captions: "First line\nSecond line"`, a line for each caption: they are timed to the pauses in that voice, and the answer says which sound it took. That works by loudness and letters, so send exactly what is said, in its order; you can't hear it, so ask the user for the words when you don't have them. Without a voice they are timed by how long they take to read.

## The format in brief

- **File**: `size` [1920, 1080] (also 1080 × 1920, 1080 × 1080, 1080 × 1350), `fps` 30, `background`, `theme` {ground, ink, muted, accent, heading, body, and names of your own}, `captionStyle` {position: bottom, middle or top; size, weight, font, color, plate: a colour or "none"}, `fonts` [{name, src, weight}], `scenes`, `captions`, `sounds`, and `under` and `over`: elements below and above every scene, such as a sky or a logo. Their times count from the start of the whole, a transition and the camera leave them where they are, and `under` shows only through scenes without a `background` of their own. 300 seconds at most.
- **Scene**: `id`, `name`, `length` in seconds, `background`, `transition` {type: cut, fade, push, slide, wipe, dip; length 0.6; direction}, `camera` {keys: {zoom, x, y, rotate}}, `elements`, drawn in order with the last on top.
- **Every element**: `id` (once in the whole file), `type`, `x`, `y` (the middle of the frame when left out), `anchor` (center, or `left`, `top left`, ...: which point of it sits at x, y), `from`, `to`, `opacity`, `scale`, `rotate`, `blur`, `shadow`, `parent`, `clip` (the id of another element in the scene: this one shows only inside that one's shape, which can be `hidden`), `depth` (how much the camera moves it: 0 not at all), `hidden`, `in`, `out`, `keys`.
- **text**: `text`, `size`, `weight`, `font` (heading, body, mono or a name), `color`, `w` (it wraps there; without it, never), `align`, `lineHeight`, `tracking`, `italic`, `fit: "shrink"` with `w` and `maxLines`, `marks` [{text, color, weight}] for words in another colour. `{value}` in the text shows the number `value`, which can have keys: a counter. `format` {decimals, prefix, suffix, group: false for a year, without the comma}.
- **shape**: `shape` rect, ellipse, line, polygon or path (`d` in its own `box` [w, h]), `w`, `h`, `radius`, `fill` (a colour or a CSS gradient), `stroke`, `strokeWidth`, `cap` (round, butt, square), `dash`, `draw` (0 to 1, how much of its outline is there: an ellipse with `fill: "none"` and keys on `draw` is a ring that fills).
- **image**, **video**: `src` "assets/...", `w`, `h`, `fit`, `radius`. **svg**: its markup in `svg`; `var(--accent)` works in it.
- **group**: others name it as `parent` and count their x, y from it. `stagger` {each} lets them arrive one by one. The group's own `in`, `out`, opacity and scale carry all of them, so a row of things leaves with one `out`.
- **code**: the body of a function `(ctx, {t, p, w, h, random, color, params})` that draws one frame with the 2D drawing calls. For what shapes can't do, such as a crowd of dots. `t` is seconds since the element's `from`, `p` goes from 0 to 1 over its life, `color('accent')` gives any name of the theme. Use `random()`, never a clock. `params` can have keys: `"params.k"`.
- **in**, **out**: {type: fade, slide, pop, blur, wipe, reveal, draw (a line), type (letter by letter); length, ease, direction, by: word, letter or line, each}. `in` starts at `from`; `out` ends at `to`, or at the end of the scene. `direction` is the way it moves: `up` comes from below, a `wipe` `right` opens from the left edge (and is what you get without one).
- **keys**: {property: [[time, value, ease], ...]}. The ease is how it arrives at that key. Keys win over the plain value. Before the first key and after the last the value stays. These can have keys: x, y, w, h, rotate, scale, scaleX, scaleY, opacity, blur, size, tracking, radius, strokeWidth, draw, drawFrom, value, volume, depth, color, fill, stroke; a camera's x, y, zoom, rotate.
- **Times** are seconds from the start of the scene, or `"end-0.4"`. `"tail"` is later than the end: until the next scene has come in.
- **sounds**: {id, src, at, volume, fadeIn, fadeOut, length, loop, duck: {under: "voice", to: 0.25}}. `duck` turns music down under a voice. Without a file, `make` in place of `src` makes one: see Music and effects.

Fonts: `system-ui`, `Georgia` and `Verdana` are on nearly every computer. For another, put its file in `assets/` and name it in `fonts`. In a counter use a font whose digits are equally high, such as `system-ui`; Georgia's go up and down.

### Music and effects

`make` instead of `src`, in the whole file or in `sound.add`; OpenRender makes the sound by code and keeps it as a file of the animation.

- `make: {"mood": "calm"}`: a piece as long as the animation, with an end. Moods: calm, warm, bright, steady, playful, tense. `seed` gives another tune. Start with `volume` 0.4 to 0.6, less under a voice.
- `make: {"effect": "whoosh"}`: whoosh, swish, pop, click, tick, chime, done, rise, hit, drop, sparkle, typing; with `pitch` in half tones and `length` in seconds. Put it where the thing moves: a whoosh is loudest 0.4 s after its start, a rise ends on the cut. Two or three in ten seconds is plenty.
- `make: {"bpm": 96, "tracks": [{"play": "keys", "notes": "C4+E4+G4:2 A3+C4+E4:2"}, {"play": "bass", "notes": "C2:2 A1:2"}, {"play": "hat", "notes": "x:.5"}, {"play": "kick", "notes": "x -"}]}`: your own notes. A name and an octave, + for notes at once, beats after the colon, - a rest, x a stroke of a drum, ! after a note plays it harder. Instruments: keys, piano, pad, pluck, bell, bass, flute, kick, snare, clap, hat, shaker, each with `volume` and `pan`. A shorter track goes round until the longest ends. For a loop, give `round: true` here and `loop: true` on the sound.

Change one with `sound.set {sound: "music", set: {make: {"mood": "warm"}}}`; what you leave out stays as it was. After the animation got longer or shorter, `make: {}` makes the same music fit again. You can't hear any of it, so say what you chose and that the user can listen, and change it when the sound is selected. Not everyone wants sound: add it when it was asked for or the piece is made to be heard, such as a teaser.

Files go in with `write_file {id, path: "assets/logo.png", from: "/path/on/this/computer/logo.png"}`: pictures, SVGs, videos, sounds and fonts. Then name them as `src`.

## Changing it

`get_motion {id}` gives the outline: scenes with their times, elements with ids and words, captions, sounds, warnings and `base`. `scenes: ["hook"]` gives scenes in full, `whole: true` the file. Then `edit_motion {id, base, ops}`, all or none:

| Op | What it does |
| --- | --- |
| `el.set {el, set}` | Changes fields of an element; null takes one out. `keys: {x: [...]}` replaces that property's keys only |
| `el.shift {el, by, x, y}` | Moves it `by` seconds, with all its keys, or by pixels |
| `el.add {scene, el, at}`, `el.remove {el}`, `el.move {el, to, scene}` | `at` and `to` are places in the drawing order, 0 at the bottom |
| `key.set {el, prop, t, value, ease}`, `key.move {el, prop, t, to}`, `key.remove {el, prop, t}` | One key; with `scene` in place of `el`, the camera's |
| `scene.set {scene, set}` | Name, length, background, transition, camera |
| `scene.add {scene, at}`, `scene.put {scene}`, `scene.remove {scene}`, `scene.move {scene, to}` | `put` writes a whole scene again |
| `scene.trim {scene, edge, by}`, `scene.stretch {scene, length}` | Cuts seconds off one end; plays everything in it slower or faster |
| `caption.add {caption}`, `caption.set {caption, set}`, `caption.remove {caption}`, and the same for `sound` | One caption or sound |
| `doc.set {set}` | Size, fps, background, theme (by name), captionStyle, fonts |

```json
[{"op": "el.set", "el": "headline", "set": {"text": "Out on Monday", "size": 150}},
 {"op": "key.set", "el": "bar", "prop": "w", "t": 2.6, "value": 900, "ease": "out"},
 {"op": "scene.set", "scene": "end", "set": {"length": 4}}]
```

- What the user changed since your `base` stays, and the answer lists it under `others_changed`. Where they changed the very same field, or your edit would take away something of theirs you haven't read, nothing is written and you get what it says now. Keep theirs and redo the rest; send it again as it was only when the user wants theirs gone.
- Change what was asked and leave the rest. `write_motion` is for a new animation or a new start, not for one word.
- A comment has `anchor.scene`, the time in that scene in `anchor.at`, and the element under it. Look at that frame before you change anything.
- `undo_change`, `list_versions` and `restore_version` work here as everywhere.

## Three whole examples

The names and numbers are invented: take the timing and the layout, and put the user's own words and colours in.

**A product announcement, 1920 × 1080, 16.5 s.** Four pills stand there from the first frame and fly into one place, and the next scene starts with a panel of that size and colour there, so a plain cut reads as one movement. The number and its bar share their times and their ease. The end turns the colours round and rests.

```json
{"size": [1920, 1080], "fps": 30, "background": "var(--ground)",
 "theme": {"ground": "#0b2b3a", "panel": "#17495e", "ink": "#f3f7f5", "muted": "#9dbcc8", "accent": "#ffd166", "heading": "system-ui", "body": "system-ui"},
 "scenes": [
  {"id": "problem", "name": "Four inboxes", "length": 3.9, "elements": [
   {"id": "four", "type": "text", "text": "Four inboxes.", "x": 140, "y": 460, "anchor": "left", "size": 130, "weight": 800, "tracking": -0.03, "from": 0.3, "in": {"type": "reveal", "by": "word", "each": 0.1}, "out": {"type": "fade"}},
   {"id": "one", "type": "text", "text": "One customer.", "x": 140, "y": 610, "anchor": "left", "size": 130, "weight": 800, "tracking": -0.03, "color": "var(--accent)", "from": 1.4, "in": {"type": "reveal", "by": "word", "each": 0.1}, "out": {"type": "fade"}},
   {"id": "p1", "type": "group", "keys": {"x": [[2.9, 1290], [3.6, 1400, "inOut"]], "y": [[2.9, 250], [3.6, 540, "inOut"]]}},
   {"id": "p1-box", "type": "shape", "parent": "p1", "x": 0, "y": 0, "w": 320, "h": 112, "radius": 56, "fill": "var(--panel)"},
   {"id": "p1-name", "type": "text", "parent": "p1", "text": "Mail", "x": 0, "y": 0, "size": 48, "keys": {"opacity": [[2.9, 1], [3.3, 0]]}},
   {"id": "p2", "type": "group", "keys": {"x": [[2.95, 1560], [3.65, 1400, "inOut"]], "y": [[2.95, 450], [3.65, 540, "inOut"]]}},
   {"id": "p2-box", "type": "shape", "parent": "p2", "x": 0, "y": 0, "w": 320, "h": 112, "radius": 56, "fill": "var(--panel)"},
   {"id": "p2-name", "type": "text", "parent": "p2", "text": "Chat", "x": 0, "y": 0, "size": 48, "keys": {"opacity": [[2.95, 1], [3.35, 0]]}},
   {"id": "p3", "type": "group", "keys": {"x": [[3, 1250], [3.7, 1400, "inOut"]], "y": [[3, 640], [3.7, 540, "inOut"]]}},
   {"id": "p3-box", "type": "shape", "parent": "p3", "x": 0, "y": 0, "w": 320, "h": 112, "radius": 56, "fill": "var(--panel)"},
   {"id": "p3-name", "type": "text", "parent": "p3", "text": "Phone", "x": 0, "y": 0, "size": 48, "keys": {"opacity": [[3, 1], [3.4, 0]]}},
   {"id": "p4", "type": "group", "keys": {"x": [[3.05, 1540], [3.75, 1400, "inOut"]], "y": [[3.05, 840], [3.75, 540, "inOut"]]}},
   {"id": "p4-box", "type": "shape", "parent": "p4", "x": 0, "y": 0, "w": 320, "h": 112, "radius": 56, "fill": "var(--panel)"},
   {"id": "p4-name", "type": "text", "parent": "p4", "text": "Reviews", "x": 0, "y": 0, "size": 48, "keys": {"opacity": [[3.05, 1], [3.45, 0]]}}]},
  {"id": "inbox", "name": "One inbox", "length": 4.6, "elements": [
   {"id": "panel", "type": "shape", "x": 1400, "fill": "var(--panel)", "keys": {"w": [[0, 320], [0.7, 800]], "h": [[0, 112], [0.7, 720]], "radius": [[0, 56], [0.7, 40]]}},
   {"id": "rows", "type": "group", "x": 1400, "y": 540, "stagger": {"each": 0.06}},
   {"id": "r1-dot", "type": "shape", "shape": "ellipse", "parent": "rows", "x": -320, "y": -210, "w": 28, "h": 28, "from": 0.9, "in": {"type": "pop"}},
   {"id": "r1", "type": "text", "parent": "rows", "text": "Mira, by mail", "x": -270, "y": -210, "anchor": "left", "size": 46, "weight": 500, "from": 0.9, "in": {"type": "slide", "distance": 24, "length": 0.5}},
   {"id": "r2-dot", "type": "shape", "shape": "ellipse", "parent": "rows", "x": -320, "y": -70, "w": 28, "h": 28, "from": 0.9, "in": {"type": "pop"}},
   {"id": "r2", "type": "text", "parent": "rows", "text": "Tom, in chat", "x": -270, "y": -70, "anchor": "left", "size": 46, "weight": 500, "from": 0.9, "in": {"type": "slide", "distance": 24, "length": 0.5}},
   {"id": "r3-dot", "type": "shape", "shape": "ellipse", "parent": "rows", "x": -320, "y": 70, "w": 28, "h": 28, "from": 0.9, "in": {"type": "pop"}},
   {"id": "r3", "type": "text", "parent": "rows", "text": "Ada, on the phone", "x": -270, "y": 70, "anchor": "left", "size": 46, "weight": 500, "from": 0.9, "in": {"type": "slide", "distance": 24, "length": 0.5}},
   {"id": "r4-dot", "type": "shape", "shape": "ellipse", "parent": "rows", "x": -320, "y": 210, "w": 28, "h": 28, "from": 0.9, "in": {"type": "pop"}},
   {"id": "r4", "type": "text", "parent": "rows", "text": "Jonas, in a review", "x": -270, "y": 210, "anchor": "left", "size": 46, "weight": 500, "from": 0.9, "in": {"type": "slide", "distance": 24, "length": 0.5}},
   {"id": "claim", "type": "text", "text": "Harbor puts them in one place.", "x": 140, "y": 470, "anchor": "left", "w": 780, "size": 112, "weight": 800, "tracking": -0.03, "lineHeight": 1.05, "from": 0.4, "in": {"type": "reveal", "by": "word"}},
   {"id": "claim-more", "type": "text", "text": "Sorted by person, not by app.", "x": 140, "y": 720, "anchor": "left", "size": 46, "weight": 500, "color": "var(--muted)", "from": 1.5, "in": {"type": "fade"}}]},
  {"id": "speed", "name": "First reply", "length": 4.2, "transition": {"type": "push", "direction": "left", "length": 0.7}, "elements": [
   {"id": "speed-label", "type": "text", "text": "Average first reply", "y": 250, "size": 56, "weight": 500, "color": "var(--muted)", "from": 0.5, "in": {"type": "fade"}},
   {"id": "minutes", "type": "text", "text": "{value} min", "y": 500, "size": 320, "weight": 800, "tracking": -0.04, "from": 0.5, "in": {"type": "fade"}, "keys": {"value": [[1, 126], [2.6, 9, "inOut"]]}},
   {"id": "speed-track", "type": "shape", "anchor": "left", "x": 360, "y": 790, "w": 1200, "h": 20, "radius": 10, "fill": "var(--panel)", "from": 0.5, "in": {"type": "fade"}},
   {"id": "speed-bar", "type": "shape", "anchor": "left", "x": 360, "y": 790, "h": 20, "radius": 10, "fill": "var(--accent)", "from": 0.5, "in": {"type": "fade"}, "keys": {"w": [[1, 1200], [2.6, 86, "inOut"]]}}]},
  {"id": "end", "name": "Out today", "length": 3.8, "background": "var(--accent)", "transition": {"type": "wipe", "direction": "left", "length": 0.7}, "camera": {"keys": {"zoom": [[0, 1], ["tail", 1.04, "linear"]]}}, "elements": [
   {"id": "wave", "type": "shape", "shape": "path", "d": "M0 40 C 40 0 80 0 120 40 S 200 80 240 40 S 320 0 360 40", "box": [360, 80], "y": 300, "w": 270, "h": 60, "stroke": "#0b2b3a", "strokeWidth": 18, "from": 0.5, "in": {"type": "draw", "length": 0.9, "ease": "inOut"}},
   {"id": "name", "type": "text", "text": "Harbor", "y": 500, "size": 260, "weight": 800, "tracking": -0.04, "color": "#0b2b3a", "from": 0.6, "in": {"type": "reveal", "by": "letter", "each": 0.04}},
   {"id": "when", "type": "text", "text": "Out today at harbor.example", "y": 740, "size": 56, "weight": 600, "color": "#0b2b3a", "from": 1.3, "in": {"type": "fade"}}]}]}
```

**A clip for a phone, 1080 × 1920, 14 s.** Each tip has a ground of its own and everything moves up, as the thumb does. Captions in the middle, words above, pictures below, nothing under the app's buttons. The dots that split are the one thing shapes can't do, so they are `code`.

```json
{"size": [1080, 1920], "fps": 30, "background": "var(--ground)",
 "theme": {"ground": "#ffcf33", "ink": "#1b1710", "accent": "#b8321f", "heading": "system-ui", "body": "system-ui"},
 "captionStyle": {"position": "middle", "size": 60, "plate": "#1b1710", "color": "#ffffff"},
 "scenes": [
  {"id": "hook", "length": 2.8, "elements": [
   {"id": "ask", "type": "text", "text": "Sour coffee?", "y": 480, "w": 900, "size": 230, "weight": 900, "tracking": -0.04, "lineHeight": 0.95, "from": 0.1, "in": {"type": "pop", "by": "word", "each": 0.12}},
   {"id": "a-cup", "type": "group", "x": 505, "y": 1385},
   {"id": "a-handle", "type": "shape", "shape": "ellipse", "parent": "a-cup", "x": 190, "y": -20, "w": 170, "h": 170, "fill": "none", "stroke": "var(--ink)", "strokeWidth": 34},
   {"id": "a-body", "type": "shape", "shape": "path", "parent": "a-cup", "x": 0, "y": 0, "w": 400, "h": 280, "box": [400, 280], "d": "M0 0 H400 V120 A160 160 0 0 1 240 280 H160 A160 160 0 0 1 0 120 Z", "fill": "var(--ink)"},
   {"id": "a-steam1", "type": "shape", "shape": "path", "parent": "a-cup", "x": -90, "y": -215, "w": 40, "h": 110, "box": [40, 130], "d": "M20 130 C-10 95 50 70 20 35 S 25 10 30 0", "stroke": "var(--ink)", "strokeWidth": 14, "from": 0.8, "in": {"type": "draw", "length": 0.8, "ease": "inOut"}},
   {"id": "a-steam2", "type": "shape", "shape": "path", "parent": "a-cup", "x": 0, "y": -215, "w": 40, "h": 110, "box": [40, 130], "d": "M20 130 C-10 95 50 70 20 35 S 25 10 30 0", "stroke": "var(--ink)", "strokeWidth": 14, "from": 0.92, "in": {"type": "draw", "length": 0.8, "ease": "inOut"}},
   {"id": "a-steam3", "type": "shape", "shape": "path", "parent": "a-cup", "x": 90, "y": -215, "w": 40, "h": 110, "box": [40, 130], "d": "M20 130 C-10 95 50 70 20 35 S 25 10 30 0", "stroke": "var(--ink)", "strokeWidth": 14, "from": 1.04, "in": {"type": "draw", "length": 0.8, "ease": "inOut"}}]},
  {"id": "heat", "length": 4, "background": "var(--ink)", "transition": {"type": "push", "direction": "up", "length": 0.5}, "elements": [
   {"id": "heat-word", "type": "text", "text": "Hotter water", "y": 320, "size": 130, "weight": 900, "tracking": -0.03, "color": "#ffffff", "from": 0.4, "in": {"type": "pop", "by": "word", "each": 0.12}},
   {"id": "degrees", "type": "text", "text": "{value}°", "y": 610, "size": 360, "weight": 900, "tracking": -0.04, "color": "var(--ground)", "from": 0.5, "in": {"type": "fade"}, "keys": {"value": [[0.9, 78], [2.5, 94, "inOut"]]}},
   {"id": "tube", "type": "shape", "anchor": "left", "x": 160, "y": 1280, "w": 760, "h": 90, "radius": 45, "fill": "#3b3426", "from": 0.5, "in": {"type": "wipe"}},
   {"id": "mercury", "type": "shape", "anchor": "left", "x": 160, "y": 1280, "h": 90, "radius": 45, "fill": "var(--ground)", "from": 0.7, "in": {"type": "fade", "length": 0.3}, "keys": {"w": [[0.9, 230], [2.5, 700, "inOut"]]}}]},
  {"id": "grind", "length": 3.8, "background": "var(--accent)", "transition": {"type": "push", "direction": "up", "length": 0.5}, "elements": [
   {"id": "grind-word", "type": "text", "text": "Finer grind", "y": 480, "w": 800, "size": 230, "lineHeight": 0.95, "weight": 900, "tracking": -0.03, "color": "#ffffff", "from": 0.4, "in": {"type": "pop", "by": "word", "each": 0.12}},
   {"id": "grains", "type": "code", "x": 540, "y": 1310, "w": 760, "h": 420, "from": 0.3, "in": {"type": "fade"}, "params": {"k": 0}, "keys": {"params.k": [[1, 0], [2.2, 1, "inOut"]]}, "code": "ctx.fillStyle = color('ground');\nfor (let i = 0; i < 15; i++) {\n  const cx = w * (0.1 + 0.2 * (i % 5)), cy = h * (0.18 + 0.32 * Math.floor(i / 5)), turn = random() * 6.28;\n  for (let j = 0; j < 5; j++) {\n    const a = turn + j * 1.257, far = 44 * params.k * (0.8 + 0.4 * random()), r = 52 - 34 * params.k;\n    ctx.beginPath(); ctx.arc(cx + Math.cos(a) * far, cy + Math.sin(a) * far, r, 0, 6.2832); ctx.fill();\n }\n}"}]},
  {"id": "end", "length": 3.6, "transition": {"type": "push", "direction": "up", "length": 0.5}, "elements": [
   {"id": "same", "type": "text", "text": "Same beans.\nBetter cup.", "y": 480, "size": 150, "weight": 900, "tracking": -0.04, "lineHeight": 1, "from": 0.4, "in": {"type": "pop", "by": "word", "each": 0.12}},
   {"id": "b-cup", "type": "group", "x": 505, "y": 1385, "from": 0.7, "in": {"type": "pop"}},
   {"id": "b-handle", "type": "shape", "shape": "ellipse", "parent": "b-cup", "x": 190, "y": -20, "w": 170, "h": 170, "fill": "none", "stroke": "var(--ink)", "strokeWidth": 34},
   {"id": "b-body", "type": "shape", "shape": "path", "parent": "b-cup", "x": 0, "y": 0, "w": 400, "h": 280, "box": [400, 280], "d": "M0 0 H400 V120 A160 160 0 0 1 240 280 H160 A160 160 0 0 1 0 120 Z", "fill": "var(--ink)"},
   {"id": "b-steam1", "type": "shape", "shape": "path", "parent": "b-cup", "x": -90, "y": -215, "w": 40, "h": 110, "box": [40, 130], "d": "M20 130 C-10 95 50 70 20 35 S 25 10 30 0", "stroke": "var(--ink)", "strokeWidth": 14, "from": 1.1, "in": {"type": "draw", "length": 0.8, "ease": "inOut"}},
   {"id": "b-steam2", "type": "shape", "shape": "path", "parent": "b-cup", "x": 0, "y": -215, "w": 40, "h": 110, "box": [40, 130], "d": "M20 130 C-10 95 50 70 20 35 S 25 10 30 0", "stroke": "var(--ink)", "strokeWidth": 14, "from": 1.22, "in": {"type": "draw", "length": 0.8, "ease": "inOut"}},
   {"id": "b-steam3", "type": "shape", "shape": "path", "parent": "b-cup", "x": 90, "y": -215, "w": 40, "h": 110, "box": [40, 130], "d": "M20 130 C-10 95 50 70 20 35 S 25 10 30 0", "stroke": "var(--ink)", "strokeWidth": 14, "from": 1.34, "in": {"type": "draw", "length": 0.8, "ease": "inOut"}}]}],
 "captions": [
  {"id": "c1", "scene": "hook", "from": 0.3, "to": 2.6, "text": "Sour coffee? It's not the beans."},
  {"id": "c2", "scene": "heat", "from": 0.5, "to": 3.8, "text": "Cold water only pulls out the sour part. Go for 94 degrees."},
  {"id": "c3", "scene": "grind", "from": 0.5, "to": 3.6, "text": "Then grind a little finer, so more sweetness comes out."},
  {"id": "c4", "scene": "end", "from": 0.9, "to": 3.4, "text": "That's it. Try it tomorrow."}]}
```

**A number and its story, 1080 × 1080, 18 s.** The figure first, then why. The line is drawn up to the day the lane opens, waits for the label, and goes on. The bars count as they grow.

```json
{"size": [1080, 1080], "fps": 30, "background": "var(--ground)",
 "theme": {"ground": "#e9f0f6", "ink": "#10233f", "muted": "#526379", "accent": "#c8134f", "heading": "Georgia", "body": "system-ui"},
 "scenes": [
  {"id": "number", "length": 3.8, "elements": [
   {"id": "street", "type": "text", "text": "Quay Street, every day", "y": 330, "size": 52, "weight": 500, "color": "var(--muted)"},
   {"id": "trips", "type": "text", "text": "{value}", "y": 520, "size": 300, "weight": 800, "tracking": -0.04, "from": 0.4, "in": {"type": "fade"}, "keys": {"value": [[0.4, 0], [2, 4820, "out"]]}},
   {"id": "trips-word", "type": "text", "text": "bike trips", "y": 725, "size": 80, "weight": 700, "font": "heading", "color": "var(--accent)", "from": 1.2, "in": {"type": "reveal"}}]},
  {"id": "line", "length": 6, "transition": {"type": "push", "direction": "left"}, "elements": [
   {"id": "lane-title", "type": "text", "text": "Then came the bike lane", "x": 90, "y": 150, "anchor": "left", "size": 66, "weight": 700, "font": "heading", "from": 0.4, "in": {"type": "reveal"}},
   {"id": "axis", "type": "shape", "shape": "line", "anchor": "left", "x": 90, "y": 860, "w": 900, "stroke": "var(--muted)", "strokeWidth": 3, "from": 0.4, "in": {"type": "draw"}},
   {"id": "y2019", "type": "text", "text": "2019", "x": 90, "y": 910, "anchor": "left", "size": 38, "weight": 500, "color": "var(--muted)", "from": 0.6, "in": {"type": "fade"}},
   {"id": "y2022", "type": "text", "text": "2022", "x": 540, "y": 910, "anchor": "center", "size": 38, "weight": 500, "color": "var(--muted)", "from": 0.6, "in": {"type": "fade"}},
   {"id": "y2025", "type": "text", "text": "2025", "x": 990, "y": 910, "anchor": "right", "size": 38, "weight": 500, "color": "var(--muted)", "from": 0.6, "in": {"type": "fade"}},
   {"id": "curve", "type": "shape", "shape": "path", "anchor": "top left", "x": 90, "y": 340, "w": 900, "h": 520, "box": [900, 520], "d": "M0 426 L150 406 L300 416 L450 385 L600 250 L750 114 L900 19", "stroke": "var(--accent)", "strokeWidth": 12, "keys": {"draw": [[0.9, 0], [2, 0.46, "inOut"], [2.6, 0.46], [4, 1, "inOut"]]}},
   {"id": "opens", "type": "shape", "shape": "line", "x": 540, "y": 600, "w": 480, "rotate": 90, "stroke": "var(--muted)", "strokeWidth": 3, "dash": [4, 12], "from": 2, "in": {"type": "fade"}},
   {"id": "opens-word", "type": "text", "text": "Lane opens", "x": 510, "y": 400, "anchor": "right", "size": 44, "from": 2.1, "in": {"type": "fade"}},
   {"id": "tip", "type": "shape", "shape": "ellipse", "x": 990, "y": 359, "w": 40, "h": 40, "fill": "var(--accent)", "from": 3.9, "in": {"type": "pop"}},
   {"id": "tip-n", "type": "text", "text": "4,820", "x": 940, "y": 320, "anchor": "right", "size": 72, "weight": 800, "tracking": -0.03, "color": "var(--accent)", "from": 4, "in": {"type": "fade"}}]},
  {"id": "compare", "length": 4.4, "transition": {"type": "push", "direction": "left"}, "elements": [
   {"id": "times", "type": "text", "text": "Nearly five times as many", "x": 90, "y": 150, "anchor": "left", "size": 66, "weight": 700, "font": "heading", "from": 0.4, "in": {"type": "reveal"}},
   {"id": "floor", "type": "shape", "shape": "line", "anchor": "left", "x": 90, "y": 860, "w": 900, "stroke": "var(--muted)", "strokeWidth": 3},
   {"id": "before-bar", "type": "shape", "anchor": "bottom", "x": 350, "y": 860, "w": 230, "radius": 10, "fill": "var(--muted)", "keys": {"h": [[0.7, 0], [1.9, 100, "out"]]}},
   {"id": "before-n", "type": "text", "text": "{value}", "x": 350, "anchor": "bottom", "size": 84, "weight": 800, "tracking": -0.03, "from": 0.7, "in": {"type": "fade", "length": 0.3}, "keys": {"y": [[0.7, 840], [1.9, 740, "out"]], "value": [[0.7, 0], [1.9, 1000, "out"]]}},
   {"id": "before-word", "type": "text", "text": "2021", "x": 350, "y": 915, "size": 40, "weight": 500, "color": "var(--muted)", "from": 0.4, "in": {"type": "fade"}},
   {"id": "after-bar", "type": "shape", "anchor": "bottom", "x": 730, "y": 860, "w": 230, "radius": 10, "fill": "var(--accent)", "keys": {"h": [[1.2, 0], [2.4, 480, "out"]]}},
   {"id": "after-n", "type": "text", "text": "{value}", "x": 730, "anchor": "bottom", "size": 84, "weight": 800, "tracking": -0.03, "from": 1.2, "in": {"type": "fade", "length": 0.3}, "keys": {"y": [[1.2, 840], [2.4, 360, "out"]], "value": [[1.2, 0], [2.4, 4820, "out"]]}},
   {"id": "after-word", "type": "text", "text": "2025", "x": 730, "y": 915, "size": 40, "weight": 500, "color": "var(--muted)", "from": 0.4, "in": {"type": "fade"}}]},
  {"id": "end", "length": 3.8, "background": "var(--ink)", "transition": {"type": "wipe", "direction": "up"}, "camera": {"keys": {"zoom": [[0, 1], ["tail", 1.04, "linear"]]}}, "elements": [
   {"id": "lesson", "type": "text", "text": "Build the lane, and they ride.", "y": 480, "w": 860, "size": 124, "weight": 700, "font": "heading", "color": "#ffffff", "lineHeight": 1.1, "from": 0.5, "in": {"type": "reveal", "by": "word"}},
   {"id": "source", "type": "text", "text": "Quay Street counter, 2019 to 2025", "y": 940, "size": 36, "weight": 500, "color": "#b9c6d6", "from": 1.6, "in": {"type": "fade"}}]}]}
```

## Common mistakes

- **A headline in two scenes at once.** With a `push` or `fade` both scenes show for a moment. Let the words of the new one arrive from 0.4 s.
- **Everything arrives at 0.** Nothing leads the eye. Give each thing its own `from`.
- **Text that runs out of the frame.** Without `w` a text never wraps. Give it one, or put `\n` where the line should break.
- **`el.set` on something with keys.** Keys win, so `x` is refused while `x` has keys. Move it with `el.shift`, or change the keys.
- **`x`, `y` as a corner.** They are the middle of the thing. For a left edge, `anchor: "left"`; for a bar that grows up, `anchor: "bottom"` and keys on `h`.
- **A child placed in frame pixels.** In a group x, y count from the group: 0, 0 is the group's own place.
- **Long words in `marks`.** A mark has to be in the text letter for letter.
- **A counter beside its bar that don't agree.** Give `value` and `w` the same times and the same ease.
- **Made-up numbers.** Use the user's. Without them, a number that could be taken as theirs isn't invented: where the picture is the point, a sample that says so on screen ("Sample data"); where the numbers are the point, ask for them.

## Getting it out

- `export_artifact {id, format}`: `mp4`, `gif` (480 px wide, no sound), `mov` (the MP4's picture in a QuickTime file, its sound not squeezed), `zip` (each frame as a numbered PNG with a clear background, its sound beside them, the frames a second in the name), `html` (one file that plays by itself, offline), `srt` and `vtt` (the captions), `json`, or `png` with `time` (one frame, up to 1568 px on its long side). A video is made frame by frame in this computer's Chrome: about as long as it plays, so make it once it is right, not to look at it.
- The user makes the same files with Export on its page, one scene alone too. For a title or a lower third laid over a film: Clear background (PNG frames), which is `zip` here. DaVinci Resolve, Premiere and After Effects open the PNGs as an image sequence, set to the frames a second in the .zip's name. Put nothing full-size behind what should show then, since only `background` is left out.

## What it can't do

- Make a voice. The user records their own on the page (Add, Record: their voice, camera or screen, from where the time stands), or gives you a file. Write what to say as captions: they are on screen while the user speaks.
- Make video with a model. It animates words, shapes, pictures and the user's own videos.
- 3D or motion blur.
- Run on the hosted site. Animations work in OpenRender on the user's own computer.
- From a shell: `openrender tool edit_motion '<json>'`, `openrender look <id> --times 1,4`. The file isn't written with `write_file`, which is refused.
