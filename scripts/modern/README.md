# Tool renderer integration tests

Run `npm ci` and `npm test` at the repository root for the legacy SDK and the instrumented registration tests. Then run:

```sh
npm ci --prefix scripts/modern
npm run test:modern
npm run test:fullscreen
npm run test:fullscreen-copy
```

The fixture pins the real SDK and TUI together. `rows.json` captures the pre-migration `ed3edc5` output on 1.10.0 (dark theme, truecolor, 80 columns). Inspect differences rather than regenerating it on an upgrade. The root typecheck targets 0.79.10 only; modern coverage is runtime only. When changing renderer support, the PR author should review both pins, update them and the lockfile together if needed, and run the Node 22 (≥22.19) and 24 matrix. Do not float these dependencies to `latest`.

## Manual minimum-version check

From the checkout after `npm ci`, use a disposable fixture for the renderer suite only. This does not install the minimum version over either pinned SDK or require fullscreen support. Pin `pi-codemode` too: the SDK’s `^1.0.1` range can otherwise select 1.10.0, which no longer exports `MCP_TYPESCRIPT_PREAMBLE` for the 1.0.1 SDK entry point.

```sh
set -e
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/scripts/modern"
ln -s "$PWD/extensions" "$work/extensions"
ln -s "$PWD/node_modules" "$work/node_modules"
cp scripts/run-tests.mjs "$work/scripts/"
cp scripts/modern/rows.json scripts/modern/renderers.test.mts "$work/scripts/modern/"
sed 's/1\.10\.0/1.0.1/g' scripts/modern/host.mjs > "$work/scripts/modern/host.mjs"
npm install --prefix "$work/scripts/modern" @earendil-works/pi-coding-agent@1.0.1 @earendil-works/pi-tui@1.0.1 @earendil-works/pi-codemode@1.0.1
node -v
node "$work/scripts/run-tests.mjs" modern
```

Migration check: Node 22.19.0, SDK/TUI 1.0.1, 9/9 passed, including real loading, the three remaining tool registrations, one resolver, all four collapsed/expanded rows, partial search arguments, and pass-through on misses.
