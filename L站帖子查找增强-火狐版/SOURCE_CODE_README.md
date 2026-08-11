# Source Code Submission Notes

## Build process

This extension has no build step. The files in this directory are the files shipped in the Firefox extension package.

- No webpack, Rollup, Vite, Babel, TypeScript, template engine, transpiler, concatenator, or minifier is used.
- No third-party libraries or bundled dependencies are used.
- No Node.js or npm installation is required.
- The extension consists of plain Manifest V3 JSON, JavaScript, and CSS files.

## Reproduction

1. Keep `manifest.json`, `content.js`, and `styles.css` in the same directory.
2. Open Firefox and visit `about:debugging#/runtime/this-firefox`.
3. Click “Load Temporary Add-on” and select `manifest.json`.
4. Open `https://linux.do/latest`.

The source files are intentionally kept untranspiled and unminified so the reviewer can inspect and reproduce the extension directly.
