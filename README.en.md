# VaultOrb

A link checker for Obsidian vaults, with a local web viewer featuring an animated orb visualization. [中文](README.md)

![VaultOrb home: the central orb with four module nodes, and a stats bar showing notes, links, broken links, orphans and a search box](docs/screenshot.png)

- **Check**: finds broken `[[wikilinks]]` (file:line) and orphan notes; exits with code 1 when links are broken, so it drops straight into CI or a pre-commit hook.
- **Safe rename**: after renaming a note, update every link to it. Dry-run diff by default; nothing is written until you add `--write`. Writes are all-or-nothing.
- **Code-aware**: `[[...]]` inside fenced blocks (``` and `~~~`), indented code blocks and inline code (including double backticks) is never treated as a link and never rewritten.
- **Local web viewer**: three-level orb visualization, per-note analysis (outlinks, backlinks, mutual, second-degree, broken links), full-text reading, search, tags, a health page, light/dark themes. Listens on 127.0.0.1 only and never writes.

Requires Node.js 20+. Zero runtime dependencies (the web UI ships as prebuilt static files).

## Install

```bash
git clone https://github.com/jeff841117/vaultorb.git && cd vaultorb
npm install && npm run build   # build the web UI
npm link                       # optional: makes `vaultorb` available; otherwise use node bin/vaultorb.js
```

Try it: `vaultorb serve --vault examples/vault`, then open http://127.0.0.1:4567/.

## Commands

```bash
vaultorb check  --vault ~/notes                 # broken links (file:line) and orphans; exit code 1 if any link is broken
vaultorb tags   --vault ~/notes                 # notes per frontmatter tag
vaultorb rename old-name new-name --vault ~/notes          # preview only: unified diff of every change
vaultorb rename old-name new-name --vault ~/notes --write  # apply
vaultorb serve  --vault ~/notes --port 4567                # local web viewer
```

`check` and `tags` accept `--json`. Without `--vault`, the current directory is used.

## Web viewer

| Path | View |
|---|---|
| `/` | Orb with module nodes (the orb birth animation plays once per session). A module is a top-level folder; root-level notes go to "其他" (Other). Up to 12 modules |
| `/m/<module>` | Notes fanned out, sorted by link count |
| `/m/<module>/<note>` | Analysis panel: outlinks, backlinks, mutual, second-degree, broken links with line numbers |
| `/note/<note>` | Full text: clickable `[[links]]`, broken links in red, `![[images]]` rendered |
| `/health` | Every broken link and orphan in the vault (same as `check`) |
| `/list`, `/tag/<tag>` | Plain list, tag page |

Esc goes back one level. With "reduce motion" enabled, videos are replaced by still images. The vault is rescanned on every page load.
Frontmatter fields `title`, `summary` (or `description`), `created`, `updated` and `tags` are shown when present.

## Rules

- Scans every `.md` in all subfolders, skipping folders that start with `.` (`.obsidian`, `.trash`, `.git`) and `node_modules`.
- Understands `[[note]]`, `[[note|alias]]`, `[[note#heading]]`, `[[note#^block]]`, `[[note^block]]`, `![[embed]]`, `[[folder/note]]`, `[[../relative]]`, `[[note.md]]` and `[[note\|alias]]` inside tables. Case-insensitive; among notes with the same name, the closest one to the source wins.
- Links to existing attachments (`![[image.png]]`) are not broken.
- Links inside frontmatter count (Obsidian properties link too).
- Orphan: links to no existing note and no note links to it.
- Tags are read from frontmatter: `tags: [a, b]`, `tags: a, b`, or a `- a` list; `tag:` also works; a leading `#` is removed.

## Known limitations

- Only `[[wikilinks]]` are handled, not Markdown links like `[text](note.md)`.
- `[[links]]` inside `%% comments %%` and HTML comments still count.
- Tags are read from frontmatter only, not inline `#tags`.
- The UI text is in Traditional Chinese.

## Development

```bash
npm test            # parser, rename and web API tests
npm run typecheck   # type-check the web UI
vaultorb serve --vault examples/vault --port 4567 & npm run dev   # UI dev server on http://127.0.0.1:5175 (API proxied to 4567)
```

## License

MIT
