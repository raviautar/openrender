# Prebuilt libraries for code renders

OpenRender installs nothing, so the libraries a React render can import, Tailwind, Mermaid, the code editor and Sucrase are built here and committed:

- `viewer/vendor/code/`: what the browser loads, with `manifest.json` (file, version, licence and needs of each import) and `LICENCES.md`.
- `lib/vendor/`: `sucrase.mjs` for the server, with its `LICENCES.md`.

`viewer/vendor/code/rt.js` is written by hand: the registry every library file defines itself in.

## Rebuild

```sh
node scripts/code-vendor/build.mjs          # installs the pinned packages in a new temp folder, then builds
node scripts/code-vendor/build.mjs /tmp/cv  # the same in a folder of your choice, reused when it has node_modules
node scripts/code-vendor/more.mjs /tmp/cv-more    # then the whole Plotly and three's add-ons, with LICENCES-MORE.md
node --test test/code-vendor.test.mjs
```

The same packages give the same bytes. After a change to `rt.js` run it too: the manifest holds its hash.

## Add or update a library

1. In the temp folder: `npm install --save-exact <package>@<version>`, then copy its `package.json` and `package-lock.json` back here.
2. Add a line to `LIBS` in `build.mjs`: the file and its specifiers, `esm: true` when the package is an ES module. What another file here already defines stays a `require`, so there is one React and one lodash.
3. Build. It stops on a licence that isn't permissive, on copyleft code inside a permissive package, and on a package without a licence text (put the text in `licences/<name>.txt`).
4. A prebuilt package hides what is inside it: name those packages in `also`.

math.js carries a sparse solver under the LGPL. `src/mathjs-permissive.js` stands in for it, so `math.slu` says it isn't there.

`shadcn/` holds the shadcn/ui components as their registry serves them (`https://ui.shadcn.com/r/styles/new-york/<name>.json`, MIT). The languages of the editor are in `viewer/code-langs.js`, what highlights them in `src/editor-languages.js`.

`build.mjs` changes one thing in Sucrase (`sucraseKeys`): how it sets a `key` aside, so compiling time grows with the component and not with its square.
