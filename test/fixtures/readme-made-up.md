# tidepool

[![build](https://img.shields.io/badge/build-passing-green.svg)](https://example.com/ci) [![npm](https://img.shields.io/badge/npm-1.4.2-blue.svg)](https://www.npmjs.com/)

A tiny queue for Node that keeps jobs on disk, so a crash loses nothing. Written for `node >= 20`, no dependencies.

> **Note**
> The 2.x line drops callbacks. See [the upgrade notes](docs/UPGRADE.md#from-1x) before you move.

## Contents

- [Install](#install)
- [Quick start](#quick-start)
- [Options](#options)
- [How it works](#how-it-works)
  - [Storage](#storage)
  - [Retries](#retries)
- [Contributing](#contributing)

## Install

```bash
npm install tidepool
# or, with pnpm
pnpm add tidepool
```

## Quick start

```js
import { Pool } from "tidepool";

const pool = new Pool({ dir: "./jobs", concurrency: 4 });

pool.on("done", (job) => {
  console.log(`job ${job.id} took ${job.ms}ms`);
});

await pool.add("resize", { src: "a.png", width: 640 });
```

Jobs are plain objects. Anything `JSON.stringify` can write is fine; a `Buffer` is kept as base64.

## Options

| Option | Type | Default | What it does |
|:-------|:----:|--------:|:-------------|
| `dir` | `string` | `"./.tidepool"` | Where jobs are written |
| `concurrency` | `number` | `1` | Jobs run at once |
| `retries` | `number` | `3` | Tries before a job is *dead* |
| `backoff` | `"fixed" \| "exp"` | `"exp"` | Wait between tries |

## How it works

1. A job is written to `dir/pending/<id>.json` first.
2. A worker takes it by renaming it:
   - to `dir/running/` while it runs,
   - to `dir/done/` when it ends well,
     1. or to `dir/dead/` after the last retry,
     2. with the error kept next to it.
3. On start, anything left in `running/` goes back to `pending/`.

### Storage

Each job is one file, so `ls dir/pending | wc -l` is the queue's length. Files are written with `fs.rename`, which is atomic on one disk.[^1]

### Retries

- [x] Fixed backoff
- [x] Exponential backoff
- [ ] Jitter (planned, see #42)

<details>
<summary>Why not SQLite?</summary>

A file per job needs nothing installed and survives a half-written disk better than one big file.

</details>

## Contributing

Run the tests with `npm test`. Please keep lines under 120 characters, and:

* write a test first,
* keep **one** change per pull request.

---

MIT © 2026 Example Contributors. Questions: <https://example.com/tidepool/issues>

[^1]: Not across disks: keep `dir` on one volume.
