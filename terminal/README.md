# Monkeytype terminal

A quiet [Monkeytype](https://github.com/monkeytypegame/monkeytype) test for the terminal, using its English words and scoring.

Needs Node 24+ and npm.

```sh
cd terminal
npm ci
npm run build
node dist/src/main.js  # 30 seconds
```

Use `--time 60` or `--words 25` for other tests. `npm link` adds a `monkeytype-terminal` command.

The clock starts on the first letter. Tab restarts, Esc quits, Ctrl+W deletes a word.

The result screen charts your wpm over the test when the terminal has room for it.

`npm test` runs the tests and needs Python 3.

GPL-3.0, see [`../LICENSE`](../LICENSE). Monkeytype is by Miodec and contributors.
