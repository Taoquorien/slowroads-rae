# slowroads-rae — the game's site

The landing page and the playable build, on one Cloudflare Worker
(`slowroads-rae-site`, https://slowroads-rae.taoquo.com).

| path | what it is |
|---|---|
| `/` | the landing page: static, no JavaScript, English and Chinese |
| `/play/` | the game: a copy of the repository's `dist/` build, served as static assets |

## Where the family language applies

The mark, this site and the docs are in the taoque family language. The game
itself is not: its interface, colours, type and audio are the original's, because
the point of the project is to reconstruct slowroads.io v2.4.0 as it is. That
deviation is registered in the taoque skill's `references/kernel.md`; the family
language stays at the door.

## Preview

```bash
npm run build   # builds the game from the repository root into public/play/
npm install     # once; wrangler is the only dependency
npm run dev     # local Workers runtime
```

## Roles

`public/styles.css` defines the eight web roles of the taoque skill's
`tokens.json` → `roles[*].web`, and nothing else. The family audit reads this
directory as the `slowroads-rae` surface, so an unregistered value fails instead
of drifting.

| variable | role | value |
|---|---|---|
| `--page` | page | `#F6F0EA` |
| `--card` | card | `#FBF7F3` |
| `--rule` | line | `#E6DACD` |
| `--ink` | ink | `#191514` |
| `--ink-warm` | ink-warm | `#3A312D` |
| `--muted` | ink-tertiary | `#756A63` |
| `--accent` | accent | `#B83D2E` |
| `--on-accent` | on-accent | `#FFFFFF` |

Type: the one family serif stack, with no second voice.

## Components

| component | what it is |
|---|---|
| top bar | family link, repository, language switch |
| hero | mark, eyebrow, wordmark, tagline, lede, one primary action, status line |
| figure | a capture of the Hills scene, in a paper frame, with a caption |
| controls | the key bindings, on hairlines |
| scene cards | the three scenes, each with its share-code letter |
| colophon | GitHub, README, CC BY-NC-ND 4.0, and the disclaimer |

## States

| state | how it looks |
|---|---|
| link hover | border or underline turns accent, text turns ink |
| keyboard focus | 2px accent outline, 3px offset, on every link |
| current language | accent fill, on-accent text |
| narrow (≤ 860px, ≤ 760px, ≤ 560px) | cards go to two columns, then one; control rows stack |
| reduced motion | transitions off |

## Assets

| file | source |
|---|---|
| `slowroads-rae-mark.svg` | the single source of the mark |
| `icon-256.png`, `icon-180.png`, `icon-128.png` | `scripts/export-mark.sh` |
| `share.png` | `scripts/export-share.sh` |
| `slowroads-rae-hills.webp` | a capture of the game at the start of the Hills road, converted with `sips -s format webp` |

Re-capture the screenshot with one of the root `scripts/` capture scripts, then
bump `?v=` in both HTML files.

## Headers

`public/_headers` carries the family's security headers. The landing page keeps
`script-src 'none'`; `/play/*` has its own policy, because the game needs inline
styles and `data:` images and models.

## Deploy

```bash
npm run build   # public/play/ must hold the current game build
npm run check   # dry run, no upload
npm run deploy  # upload and attach the custom domain
```

On this machine wrangler needs the local proxy:
`HTTPS_PROXY=http://127.0.0.1:7890 HTTP_PROXY=http://127.0.0.1:7890 npm run deploy`.
