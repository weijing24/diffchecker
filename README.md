# Dev Toolbox

A lightweight, zero-dependency web toolkit for comparing text, formatting JSON, and exploring JSON structures. Built with vanilla HTML/CSS/JS, deployed with Docker + Nginx.

![Dark Mode](./screenshots/dark-mode.png)

## Features

### Diff Checker

Compare two blocks of text and instantly see what changed.

- **Secrets review** (default): semantic JSON comparison for local AWS Secrets change review
- Automatically uses regular text diff for non-JSON input without disabling Secrets review for the next comparison
- Automatically extracts JSON from AWS CLI `SecretString` responses
- Compares nested JSON paths while ignoring formatting and object key order
- Hides values by default; individual values can be revealed temporarily
- Click `Changed · Reveal both` to reveal or hide both sides of a changed value together
- Keeps up to 10 comparisons in memory for the current tab, with safe metadata-only labels and one-click restore
- Shows PEM type, length, and SHA-256 fingerprint without exposing the key body
- Search paths, hide unchanged entries, and navigate changes with `F7` / `Shift+F7`
- Copy a safe review summary containing metadata only, never secret values
- **Inline diff** (default): single-column view with paired red `−` and green `+` lines for replacements
- **Side-by-side diff**: left (removed) vs right (added), with character-level highlighting
- **Ignore whitespace** option
- **Swap / Clear** buttons
- Keyboard shortcut: `Cmd/Ctrl + Enter` to run diff

![Diff Checker - Inline](./screenshots/diff-inline.png)

![Diff Checker - Side by Side](./screenshots/diff-side-by-side.png)

### JSON Formatter

Format or compress JSON with one click.

- **Format**: pretty-print with syntax highlighting (keys, strings, numbers, booleans, null)
- **Minify**: compress to a single line
- Configurable indent: 2 spaces / 4 spaces / Tab
- **Copy** output to clipboard

![JSON Formatter](./screenshots/json-formatter.png)

### JSON Viewer

Interactive tree view for exploring JSON data.

- Collapsible nodes with `{3 keys}` / `[5 items]` summaries
- Syntax-highlighted values (strings, numbers, booleans, null)
- **Expand All / Collapse All**
- **Search**: real-time filter by key or value, with match highlighting
- **Click to copy** JSON path (e.g. `$.data.items[0].name`)

![JSON Viewer](./screenshots/json-viewer.png)

### Theme

- Light / Dark mode toggle
- Defaults to system preference (`prefers-color-scheme`)
- Remembers your choice via `localStorage`

| Light | Dark |
|-------|------|
| ![Light](./screenshots/light-mode.png) | ![Dark](./screenshots/dark-mode.png) |

## Quick Start

### Docker Compose (recommended)

```bash
git clone git@github.com:weijing24/devtools.git
cd devtools
docker compose up -d
```

Open http://localhost:8080

All application assets are served locally. The container sends a Content Security Policy that blocks network requests, external scripts, frames, forms, and plugins. Comparison history is memory-only and is cleared when the page is refreshed or closed.

### Rebuild after changes

```bash
docker compose up -d --build
```

### Stop

```bash
docker compose down
```

### Without Docker

Just open `index.html` in your browser. No build step required.

## Project Structure

```
.
├── index.html            # Main page with tab navigation
├── style.css             # All styles with CSS custom properties for theming
├── app.js                # Theme, tabs, diff checker logic
├── diff.js               # Myers diff algorithm + character/word-level diff
├── secrets-review.js     # Semantic AWS Secrets review and safe summaries
├── json-formatter.js     # JSON format / minify / syntax highlight
├── json-viewer.js        # Interactive tree builder, search, path copy
├── nginx.conf            # Local-only browser security policy
├── tests/                # Dependency-free regression tests
├── favicon.svg           # Tab icon
├── Dockerfile            # Nginx Alpine image
├── docker-compose.yml    # One-command deployment with healthcheck
└── screenshots/          # Screenshots for README
```

## Example

### Diff Checker

Paste original text on the left, modified text on the right, click **Find Differences**:

**Original:**
```json
{"name":"Alice","age":30,"city":"Beijing"}
```

**Modified:**
```json
{"name":"Alice","age":31,"city":"Shanghai"}
```

**Result** (inline): newly added characters in `31` and `Shanghai` are highlighted in green.

### JSON Formatter

Input:
```
{"name":"Alice","age":30,"hobbies":["reading","coding"],"address":{"city":"Beijing","zip":"100000"}}
```

Click **Format** (2 spaces):
```json
{
  "name": "Alice",
  "age": 30,
  "hobbies": [
    "reading",
    "coding"
  ],
  "address": {
    "city": "Beijing",
    "zip": "100000"
  }
}
```

Click **Minify** to compress back to one line.

### JSON Viewer

Paste any JSON and click **Render** to get an interactive tree:

```
$.name         → "Alice"
$.age          → 30
$.hobbies      → [2 items]
  $[0]         → "reading"
  $[1]         → "coding"
$.address      → {2 keys}
  $.city       → "Beijing"
  $.zip        → "100000"
```

- Click any node to copy its JSON path
- Use the search box to filter by key or value

## Tech Stack

- **Frontend**: Vanilla HTML5 + CSS3 + ES6+ JavaScript
- **Diff Algorithm**: Myers diff (line-level) + LCS (character-level) + word-level fallback for long lines
- **Deployment**: Nginx on Alpine Linux
- **Dependencies**: None

## Tests

```bash
node tests/diff.test.js
node tests/secrets-review.test.js
node --check app.js
node --check diff.js
node --check secrets-review.js
git diff --check
```
