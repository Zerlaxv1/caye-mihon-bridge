// Packs the version written in manifest.json and lists it in index.json, the file Caye reads when this repository is
// added under Plugins. Then: publish the ZIP as release v<version> on GitHub, and only after that push index.json.
//
// Needs Caye's command line program: on the PATH, or its full path in the CAYE variable.
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import "./build.mjs"

const manifest = JSON.parse(readFileSync("manifest.json", "utf8"))
const name = `${manifest.id}-${manifest.version}.caye.zip`
const zip = "dist/" + name

mkdirSync("dist", { recursive: true })
execFileSync(process.env.CAYE ?? "caye", ["package", "pack", "--dir", ".", "--out", zip], { stdio: "inherit" })

const release = {
  pluginId: manifest.id,
  name: manifest.name,
  version: manifest.version,
  url: `${manifest.source}/releases/download/v${manifest.version}/${name}`,
  digest: createHash("sha256").update(readFileSync(zip)).digest("hex"),
  publisher: manifest.publisher,
  sdk: manifest.sdk,
  notes: manifest.releaseNotes,
  description: manifest.description,
  languages: ["mul"],
  tags: ["manga", "reader", "mihon", "suwayomi"],
  capabilities: ["source"],
  icon: manifest.source.replace("https://github.com/", "https://raw.githubusercontent.com/") + "/main/assets/icon.svg",
}
writeFileSync("index.json", JSON.stringify({ publisher: manifest.publisher, releases: [release] }, null, 2) + "\n")
console.log(`${zip}\nsha256 ${release.digest}`)
