// Caye wants one backend.js and one file per page. This puts them together from src/.
import { readFile } from "node:fs/promises"
import { build } from "esbuild"

const { version } = JSON.parse(await readFile("manifest.json", "utf8"))
const common = { bundle: true, logLevel: "warning", charset: "utf8" }

await Promise.all([
  // Caye runs this one in its own engine, which knows less than a browser.
  build({ ...common, entryPoints: ["src/backend/index.js"], outfile: "backend.js", format: "iife", target: "es2017", define: { PLUGIN_VERSION: JSON.stringify(version) } }),
  build({ ...common, entryPoints: ["src/page/index.js"], outfile: "assets/panel.mjs", format: "esm", target: "es2022" }),
])
