# Repository Guide

## Project Layout

- `src/server/` contains Google Apps Script backend TypeScript.
- `src/client/` is reserved for frontend code; its subfolders include components, HTML, SCSS, and TypeScript.
- `src/shared/` is reserved for code shared between client and server.
- `src/server/main.ts` is the webpack entry point. The production build emits `dist/Code.gs` with global GAS entrypoint wrappers, copies the root `appsscript.json` into `dist/`, and cleans stale generated output. A dependent client compiler builds `src/client/ts/main.ts` and embeds its JavaScript into `src/client/html/Index.html`, emitting `dist/Index.html` without a standalone browser JS asset.
- Treat `dist/` as generated output. Make source changes under `src/` or update the root configuration files, rather than editing generated files directly.

## TypeScript

- TypeScript is configured with strict checking, ES2019 output, and Google Apps Script type definitions. Preserve these constraints unless a task requires changing them.
- Use the Apps Script APIs through the provided global typings.
- Follow the existing directory boundaries and keep changes focused; add tests alongside behavior when a test setup is introduced.

## Build and Deployment

- Install dependencies with `npm install` when needed.
- Build with `npm run build` (webpack).
- `npm run deploy` builds and pushes to the configured Apps Script project. Do not deploy unless explicitly requested.
- `npm test` is currently a placeholder that exits with an error; there is no configured test suite yet.

## Client and Server Compilation

- The root TypeScript configuration checks server/shared source files. Check browser code with npx tsc --noEmit -p tsconfig.client.json. Webpack uses separate server and client configurations: server has GAS types without DOM, client has DOM without GAS or Node types. Keep GAS and DOM type libraries separate because their MimeType globals conflict.
- Keep browser behavior under src/client/ts/. Use google.script.run for GAS calls and textContent for response messages.
