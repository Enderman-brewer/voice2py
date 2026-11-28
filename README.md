# voice2py
Spoken Python -> editor commands, as a WebAssembly module (AssemblyScript). The module has no GUI and no mic; the host feeds it speech text and implements `host.emit(op, a, b, str)`.

| op | name | meaning |
|----|------|---------|
| 1 | ADD  | insert `str` at offset `a`; caret ends after it |
| 2 | REM  | delete `[a, b)` |
| 3 | REP  | replace `[a, b)` with `str` |
| 4 | CUR  | move caret to `a` |
| 5 | SEL  | select `[a, b)` |
| 6 | UND  | undo the last group |
| 7 | PRV  | provisional text for the in-flight line (ghost text) |
| 8 | BEG  | checkpoint: a new undoable group starts |
| 9 | NOTE | message for the user |

Exports: `feed(text)` streamed words, `partial(text)` interim hypothesis, `finish()` end of utterance, `sync(text, caret)` after a manual edit, `text()`, `cursor()`.

`npm i && node build.mjs` builds `docs/` (served by GitHub Pages via .github/workflows/pages.yml). `node test.mjs` runs the protocol tests.
