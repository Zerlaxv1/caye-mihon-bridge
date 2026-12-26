import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { afterEach, beforeEach, test } from "node:test"
import { createHost, manifest } from "./host.mjs"
import { startSuwayomi } from "./fake-suwayomi.mjs"
import { createRenderer } from "./render.mjs"

let server
const secrets = { "secret:pw": "pässword" }
// Address and login come from the connection, everything else from the form on its page.
const connect = ({ url = server.url + "/", username, password, ...saved } = {}, options = {}) =>
  createHost({ config: { url, ...(username && { username }), ...(password && { password }) }, secrets, saved: Object.keys(saved).length ? saved : null, ...options })
const names = (result) => result.items.map((item) => item.name)
const search = (host, query = {}) => host.call("source.search", { q: "one piece", limit: 25, ...query })

beforeEach(async () => { server = await startSuwayomi() })
afterEach(() => server.stop())

const probe = (host) => host.call("source.search", { q: "test", limit: 1 }) // Caye's connection test
const list = (...values) => values.join(", ")

test("search merges the languages of one site and survives a failing source", async () => {
  const host = connect()
  const result = await search(host)
  assert.deepEqual(names(result), ["One Piece [MangaDex FR/EN]", "One Piece: Colored [MangaDex EN]"])
  assert.equal(result.state, "partial")
  assert.match(host.logs.join(), /Slow Scans EN: HTTP error 403/)
})

test("a first search waits for extensions that are still loading", async () => {
  const only = { extensions: "mangadex", languages: "fr" }
  server.state.searchDelays = [1500]
  const host = connect(only, { searchTimeoutMs: 600 })
  assert.deepEqual(names(await search(host)), ["One Piece [MangaDex FR]"])
  assert.match(host.logs.join(), /asking again: 1/)
  // One slow site does not hold back the others.
  server.state.searchDelays = [0, 1500]
  const started = Date.now()
  assert.equal((await search(connect({ extensions: "mangadex" }, { searchTimeoutMs: 600 }))).state, "partial")
  assert.ok(Date.now() - started < 1400)
})

test("a site that does not answer is left out of the next searches", async () => {
  server.state.slowSources = { 12: 2500 } // MangaDex in English
  const host = connect({ extensions: "mangadex", languages: "fr, en" }, { patienceMs: 300 })
  let started = Date.now()
  const first = await search(host)
  assert.ok(Date.now() - started < 1200)
  assert.deepEqual([names(first), first.state], [["One Piece [MangaDex FR]"], "partial"])
  assert.match(host.logs.join(), /too slow: MangaDex EN/)
  server.state.searches = []
  started = Date.now()
  assert.equal((await search(host, { q: "piece" })).state, "partial")
  assert.ok(Date.now() - started < 250)
  assert.deepEqual(server.state.searches, ["11"])
  // Alone, it is still asked.
  const only = connect({ extensions: "mangadex", languages: "en" }, { patienceMs: 300 })
  only.cache.set("slow", host.cache.get("slow"))
  assert.equal((await search(only)).items.length, 2)
})

test("a search that starts too late says so", async () => {
  await assert.rejects(search(connect({}, { deadlineMs: 1000 })), /busy|too long/)
})

test("unrelated titles are dropped only when the site has the exact one", async () => {
  server.state.mangas.push({ id: 9, sourceId: "11", title: "Batman", url: "/title/batman" }, { id: 10, sourceId: "11", title: "One Outs", url: "/title/outs" }, { id: 12, sourceId: "11", title: "One Piece Party", url: "/title/party" })
  const only = { extensions: "mangadex", languages: "fr" }
  assert.deepEqual(names(await search(connect(only))), ["One Piece [MangaDex FR]", "One Piece Party [MangaDex FR]"])
  assert.equal((await search(connect(only), { q: "wan pisu" })).items.length, 4)
})

test("search follows languages, chosen extensions and the adult setting", async () => {
  const only = { extensions: list("mangadex") }
  assert.deepEqual(names(await search(connect({ ...only, languages: "en, fr" }))), ["ONE PIECE! [MangaDex EN/FR]", "One Piece: Colored [MangaDex EN]"])
  assert.deepEqual(names(await search(connect({ ...only, languages: "fr", hideSource: true }))), ["One Piece"])
  assert.ok(names(await search(connect(), { includeAdult: true })).includes("One Piece Parody [Adult Site]"))
  assert.ok(names(await search(connect({ adult: true }))).includes("One Piece Parody [Adult Site]"))
  await assert.rejects(search(connect({ extensions: "Adult Site" })), /Only 18\+/)
  await assert.rejects(search(connect({ extensions: "Slow Scans" })), /No Mihon source answered.*403/)
  await assert.rejects(search(connect({ extensions: "Slow Scans", languages: "de" })), /nothing in these languages: de/)
})

test("testing a connection adds its repositories and installs its extensions", async () => {
  const config = { repos: list("https://second.test/index.pb"), extensions: list("MangaBall", "mangas origines") }
  await assert.rejects(search(connect({ extensions: list("MangaBall") })), /No extension is named "MangaBall"/)
  const host = connect(config)
  await probe(host)
  assert.deepEqual(server.state.stores, ["https://repo.test/index.pb", "https://second.test/index.pb"])
  assert.ok(server.state.installed.has("all.mangaball") && server.state.installed.has("fr.origines"))
  assert.deepEqual(names(await search(host)), ["One Piece [Manga Ball FR]"])
  assert.equal(server.state.fetches, 2)
})

test("connecting only needs the address", async () => {
  server.state.installed.clear()
  assert.deepEqual((await probe(connect())).items, [])
  assert.equal(manifest.connectionFields.filter((field) => field.required).length, 1)
  const wrong = connect({ url: "http://127.0.0.1:1" })
  await assert.rejects(probe(wrong), /did not answer/)
  assert.match(wrong.logs.join("\n"), /Testing host 127.0.0.1:1, version [\d.]+, connection: yes, allowed by Caye: http:connection, network.private[^]*search failed after \d+ ms: \[unavailable\] Suwayomi did not answer/)
})

test("the pages use Caye's own components and no build step", async () => {
  const module = await import("../assets/panel.mjs")
  assert.equal(typeof module.default, "function")
  assert.deepEqual(manifest.surfaces.map((surface) => surface.placement), ["connection_details", "page"])
  const View = module.default({ React: { createElement: (type, props) => ({ type: type.name, props }) }, ui: {}, bridge: {} })
  assert.equal(View({ context: { connectionId: "1", providerId: manifest.providers[0].id } }).type, "Settings")
  assert.equal(View({ context: { connectionId: "1", providerId: "other:source" } }), null)
  // On every screen, only the rows of Caye's window for choosing a title are watched.
  const watched = []
  module.default({ page: { watch: (selector) => watched.push(selector) } })
  assert.deepEqual(watched, ['[data-slot="title-match-dialog"] button[data-slot="item"]'])
  for (const surface of manifest.surfaces) assert.deepEqual([surface.uiMode, surface.asset], ["trusted", "assets/panel.mjs"])
})

test("a first search sets things up too, then stops checking", async () => {
  const host = connect({ repos: list("https://second.test/index.pb"), extensions: list("Manga Ball", "Typo Scans") })
  assert.deepEqual(names(await search(host)), ["One Piece [Manga Ball FR]"])
  assert.match(host.logs.join(), /No extension is named "Typo Scans"/)
  const { fetches } = server.state
  await search(host, { q: "one" })
  assert.equal(server.state.fetches, fetches)
})

test("testing a connection explains what is wrong", async () => {
  const second = { repos: list("https://second.test/index.pb") }
  await assert.rejects(probe(connect({ repos: list("https://nope.test/index.pb") })), /Could not add the repository https:\/\/nope.test.*404/)
  await assert.rejects(probe(connect({ repos: list("keiyoushi") })), /it is not a web address/)
  await assert.rejects(probe(connect({ ...second, extensions: list("MANGA Plus") })), /Did you mean MANGA Plus by SHUEISHA, MANGA Plus Creators by SHUEISHA\?/)
  server.state.installDelay = 5000
  await assert.rejects(probe(connect({ ...second, extensions: list("Manga Ball") }, { deadlineMs: 3500 })), /still installing/)
  server.state.installed.clear()
  await assert.rejects(search(connect()), /No Mihon extension is installed yet/)
  server.state.stores = []
  await assert.rejects(probe(connect({ extensions: list("MangaDex") })), /repositories list no extension/)
})

test("an empty language list uses the version made for every language", async () => {
  server.state.mangas.push({ id: 9, sourceId: "14", title: "One Piece", url: "/title/op-fr" })
  assert.deepEqual(names(await search(connect({ languages: "*", extensions: "MangaDex" }))), ["One Piece [MangaDex]"])
})

test("a title lists its chapters in every language, in order, each with a number", async () => {
  const host = connect()
  const [record] = (await search(host)).items
  assert.equal((await host.call("source.read", record.ref)).name, "One Piece [MangaDex FR/EN]")
  const { installments } = await host.call("source.list", record.ref)
  assert.deepEqual(installments.map((row) => [row.number, row.name, row.language, row.scanlator]), [
    [1, "Ch.1 - Romance Dawn", "fr", "Team A"], [1, "Chapter 1", "en", "Group"],
    [1.01, "Bonus", "fr", undefined], [1.02, "Annonce", "fr", undefined],
    [2, "Ch.2", "fr", "Team A"], [2, "Ch.2", "fr", "Team B"], [3, "Chapter 3", "en", "Group"],
    [10.1, "Ch.10.1", "fr", "Team A"],
  ])
})

test("the language is only named when there is one to choose", async () => {
  const languages = async (config) => {
    const host = connect({ extensions: "mangadex", ...config })
    const { ref } = (await search(host)).items[0]
    const { titles } = await page(host, "titles", { ids: [ref.nativeId] })
    return [[...new Set((await host.call("source.list", ref)).installments.map((row) => row.language))], titles[ref.nativeId].languages.map((entry) => entry.lang)]
  }
  assert.deepEqual(await languages({ languages: "fr" }), [[undefined], ["fr"]]) // Still known in the window.
  assert.deepEqual((await languages({ languages: "fr, en" }))[0].sort(), ["en", "fr"])
})

test("saved chapters are shown when the site is down", async () => {
  const host = connect()
  const [record] = (await search(host)).items
  server.state.siteDown = true
  assert.equal((await host.call("source.list", record.ref)).installments.length, 8)
  server.state.chapters = []
  await assert.rejects(connect().call("source.list", record.ref), /503/)
  server.state.siteDown = "No chapters found"
  assert.deepEqual((await connect().call("source.list", record.ref)).installments, [])
})

async function openChapter(host) {
  const [record] = (await search(host)).items
  const { installments } = await host.call("source.list", record.ref)
  const ref = installments[0].ref
  return { ref, source: (await host.call("source.find", ref)).items[0] }
}

test("a chapter opens page by page without reading its page list again", async () => {
  const host = connect()
  const { ref, source } = await openChapter(host)
  assert.deepEqual(source.pages.map((page) => page.id), ["1", "2", "3"])
  await Promise.all(source.pages.map((page) => host.call("source.resolve", { ref, sourceId: source.id, pageId: page.id })))
  assert.equal(server.state.pageLists, 1)
  await host.call("source.resolve", { ref, sourceId: source.id })
  await assert.rejects(host.call("source.resolve", { ref, sourceId: source.id, pageId: "9" }), /does not exist/)
})

test("pages recover from a lost cache, expired links and busy host slots", async () => {
  const host = connect()
  const { ref, source } = await openChapter(host)
  const page = { ref, sourceId: source.id, pageId: "2" }
  host.cache.clear()
  await host.call("source.resolve", page)
  assert.equal(server.state.pageLists, 2)
  server.state.brokenPages = 1
  await host.call("source.resolve", page)
  assert.equal(server.state.pageLists, 3)
  host.makeBusy(2)
  await host.call("source.resolve", page)
  server.state.brokenPages = 5
  await assert.rejects(host.call("source.resolve", page), /did not return this page \(500\)/)
})

for (const auth of ["basic_auth", "ui_login"]) {
  test(`${auth} works for searches and pages`, async () => {
    server.state.auth = auth
    const host = connect({ username: "manga", password: "secret:pw" })
    const { ref, source } = await openChapter(host)
    if (auth === "ui_login") server.state.tokens.clear() // The token expired meanwhile.
    await host.call("source.resolve", { ref, sourceId: source.id, pageId: "1" })
    await assert.rejects(search(connect()), { code: "needs-auth" })
    await assert.rejects(search(connect({ username: "someone", password: "secret:pw" })), { code: "needs-auth" })
  })
}

test("FlareSolverr is set from the connection, once", async () => {
  const host = connect({ flaresolverr: "http://flaresolverr:8191/" })
  await probe(host)
  await probe(host)
  assert.deepEqual(server.state.settings, { kcefEnabled: true, flareSolverrEnabled: true, flareSolverrUrl: "http://flaresolverr:8191" })
  assert.equal(server.state.settingChanges, 1)
  await probe(connect())
  assert.equal(server.state.settingChanges, 1)
})

test("a captcha sends the person to Suwayomi's web view", async () => {
  const java = "Cloudflare bypass currently disabled\n\njava.io.IOException: Cloudflare\n\tat a.b.c(Unknown Source)"
  const local = connect()
  const { ref } = await openChapter(local)
  const [record] = (await search(local)).items
  server.state.pagesError = "Résolvez le captcha de ce chapitre depuis la WebView et réouvrez le chapitre."
  await assert.rejects(local.call("source.find", ref), (error) => {
    assert.equal(error.code, "unavailable")
    assert.ok(error.message.includes(server.url + "/api/v1/webview#https%3A%2F%2Fsite.test%2Fread%2F101"))
    return true
  })
  const secure = connect({ url: "https://suwayomi.test" }, { reach: { "https://suwayomi.test": server.url } })
  await assert.rejects(secure.call("source.find", ref), { code: "challenge", url: "https://suwayomi.test/api/v1/webview#https%3A%2F%2Fsite.test%2Fread%2F101" })
  server.state.siteDown = java
  server.state.chapters = []
  await assert.rejects(secure.call("source.list", record.ref), { code: "challenge", url: "https://suwayomi.test/api/v1/webview#https%3A%2F%2Fsite.test%2Ftitle%2Fop-fr" })
  server.state.siteDown = "Broken\n\tat a.b.c(Unknown Source)"
  await assert.rejects(connect().call("source.list", record.ref), { code: "unavailable", message: "Broken" })
})

test("a reset Suwayomi database never opens another manga", async () => {
  const host = connect()
  const { ref } = await openChapter(host)
  const [record] = (await search(host)).items
  host.cache.clear()
  server.state.mangas[0].url = "/title/another"
  assert.ok((await host.call("source.list", record.ref)).installments.every((row) => row.language === "en"))
  assert.equal((await host.call("source.read", record.ref)).name, "ONE PIECE! [MangaDex EN]")
  server.state.mangas.find((manga) => manga.id === 3).url = "/title/another"
  server.state.chapters[0].url = "/chapter/another"
  await assert.rejects(host.call("source.list", record.ref), /library was reset/)
  await assert.rejects(host.call("source.find", ref), /library was reset/)
  server.state.mangas = []
  await assert.rejects(host.call("source.read", record.ref), /no longer has this title/)
})

test("bad addresses and references give clear errors", async () => {
  await assert.rejects(search(connect({ url: "" })), { code: "needs-auth" })
  await assert.rejects(search(connect({ url: "http://127.0.0.1:1" })), /Suwayomi did not answer/)
  await assert.rejects(search(connect({}, { permissions: ["cache", "records"] })), /does not let this connection reach Suwayomi.*DNS-over-HTTPS/)
  await assert.rejects(connect().call("source.find", { nativeId: "nope" }), { code: "unsupported" })
  assert.deepEqual((await search(connect(), { q: "" })).items, [])
})

test("a slow Suwayomi is cut before Caye's deadline", async () => {
  const slow = await startSuwayomi()
  const { createServer } = await import("node:http")
  const silent = createServer(() => {})
  await new Promise((done) => silent.listen(0, "127.0.0.1", done))
  const started = Date.now()
  await assert.rejects(search(connect({ url: `http://127.0.0.1:${silent.address().port}` }, { deadlineMs: 3500 })), /did not answer/)
  assert.ok(Date.now() - started < 3400)
  silent.closeAllConnections(); silent.close(); await slow.stop()
})

test("searches leave host slots free for readers", async () => {
  server.state.offers["https://repo.test/index.pb"] = Array.from({ length: 40 }, (_, index) => {
    const name = "Site " + index
    server.state.installed.add("en.site" + index)
    return { name, pkgName: "en.site" + index, lang: "en", source: { nodes: [{ id: String(index + 100), name, lang: "en", contentWarning: "SAFE" }] } }
  })
  const host = connect()
  await search(host)
  assert.ok(host.stats.peak <= 5)
  assert.equal(host.stats.http, 1 + 24)
})

const PANEL = manifest.id + ":panel"
const RELAY = manifest.id + ":relay-panel"
const text = (value) => ({ kind: "text", text: value })
async function page(host, op, data = {}, { actionId = PANEL, connection = "test", named } = {}) {
  const fields = { op: text(op), data: text(JSON.stringify(data)), ...(named && { connectionId: text(named) }) }
  return JSON.parse((await host.call("action.run", { actionId, targetIds: [], input: { kind: "object", object: fields } }, connection)).value.text)
}

test("the settings page lists extensions, saves and installs", async () => {
  const host = connect({ repos: "https://repo.test/index.pb", extensions: "mangadex, Typo", languages: "fr" })
  const before = await page(host, "settings", { refresh: true })
  assert.deepEqual([before.chosen, before.unknown, before.languages], [["all.mangadex"], ["Typo"], ["fr"]])
  assert.equal(before.extensions.find((extension) => extension.id === "all.adult").adult, true)

  const after = await page(host, "save", { repos: ["https://repo.test/index.pb", "https://second.test/index.pb"], extensions: ["all.mangaball", "all.mangadex"], languages: [], adult: true, hideSource: false, flaresolverr: "" })
  assert.deepEqual([after.problem, after.chosen, after.languages, after.adult], ["", ["all.mangaball", "all.mangadex"], [], true])
  assert.ok(server.state.installed.has("all.mangaball"))
  assert.equal(host.saved().languages, "*")

  const removed = await page(host, "save", { repos: ["https://repo.test/index.pb"], removed: ["https://second.test/index.pb"], extensions: ["all.mangadex"], languages: ["fr"] })
  assert.deepEqual([removed.problem, server.state.stores], ["", ["https://repo.test/index.pb"]])
  // What could not be installed is said, and the rest is still saved.
  assert.match((await page(host, "save", { repos: [], extensions: ["nothing"], languages: ["fr"] })).problem, /No extension is named "nothing"/)
})

test("the settings page shows and saves what was chosen", async () => {
  const host = connect({ repos: "https://repo.test/index.pb, https://second.test/index.pb", extensions: "mangadex, Typo", languages: "fr, en" })
  server.state.stores.push("https://second.test/index.pb")
  const { React, ui, render } = createRenderer()
  const bridge = { action: (actionId, input) => host.call("action.run", { actionId, input, targetIds: [] }, "") }
  const { default: surface } = await import("../assets/panel.mjs")
  const View = surface({ React, ui, bridge })
  const props = { context: { connectionId: "test", providerId: manifest.providers[0].id } }
  let page = await render(View, props)
  for (const expected of [/MangaDex Many languages · 1.0/, /Typo Not in your repositories/, /Mangas Origines \(unoriginal\) French · 1.0/, /French.*English/, /https:\/\/repo.test\/index.pb/, /FlareSolverr address/]) assert.match(page.text, expected)
  assert.doesNotMatch(page.text, /Adult Site/)
  page.press("Use Manga Ball")
  page = await render(View, props)
  assert.match(page.text, /Installs when you save.*You have unsaved changes/)
  page.press("Remove Typo")
  page = await render(View, props)
  page.press("Save")
  page = await render(View, props)
  assert.match(page.text, /Saved. 2 extensions ready./)
  assert.equal(host.saved().extensions, "all.mangadex, all.mangaball")
})

test("extensions that need Suwayomi's browser are held back while it is off", async () => {
  const JAPSCAN = "eu.kanade.tachiyomi.extension.fr.japscan"
  server.state.stores.push("https://second.test/index.pb")
  server.state.installed.add(JAPSCAN)
  const host = connect({ repos: list("https://repo.test/index.pb", "https://second.test/index.pb"), extensions: "mangadex", languages: "fr" })
  const { React, ui, render } = createRenderer()
  const bridge = { action: (actionId, input) => host.call("action.run", { actionId, input, targetIds: [] }, "") }
  const { default: surface } = await import("../assets/panel.mjs")
  const props = { context: { connectionId: "test", providerId: manifest.providers[0].id } }
  const View = surface({ React, ui, bridge })
  const only = connect({ repos: list("https://repo.test/index.pb", "https://second.test/index.pb"), extensions: "Japscan", languages: "fr" })
  const { ref } = (await search(only)).items[0]
  const chapter = (await only.call("source.list", ref)).installments[0].ref

  // On: nothing to say, and a failure is told as it is.
  assert.equal((await page(only, "titles", { ids: [ref.nativeId] })).titles[ref.nativeId].blocked, false)
  server.state.pagesError = "Erreur lors de la récupération des pages"
  await assert.rejects(only.call("source.find", chapter), /Erreur lors/)

  server.state.settings.kcefEnabled = false
  assert.equal((await page(only, "titles", { ids: [ref.nativeId] })).titles[ref.nativeId].blocked, true)
  await assert.rejects(only.call("source.find", chapter), /built-in browser, which is off/)
  const settings = await page(host, "settings")
  assert.deepEqual([settings.browser, settings.extensions.find((extension) => extension.id === JAPSCAN).browser, settings.extensions.find((extension) => extension.id === "all.mangadex").browser], [false, "always", ""])
  const shown = await render(View, props)
  assert.match(shown.text, /Japscan Needs a browser/)
  assert.doesNotMatch(shown.text, /can't open any chapter/) // Only offered, not in use.
  assert.equal(shown.button("Use Japscan").disabled, true)
  assert.equal(shown.button("Use Mangas Origines (unoriginal)").disabled, false)
})

test("only administrators change the settings", async () => {
  const host = connect({}, { role: "member" })
  for (const op of ["settings", "save", "update"]) assert.match((await page(host, op)).error, /Only administrators/)
  assert.equal(host.saved(), null)
})

test("Caye's window gets covers and chapters", async () => {
  server.state.chapters.push({ id: 107, mangaId: 1, url: "/chapter/z", name: "Prologue", chapterNumber: -1, scanlator: null, sourceOrder: 0 })
  const host = connect({ extensions: "mangadex" })
  const id = (await search(host)).items[0].ref.nativeId
  const { titles } = await page(host, "titles", { ids: [id, "nope"] })
  assert.match(titles.nope.problem, /not a Mihon title/)
  const title = titles[id]
  assert.match(title.cover, /^data:image\/png;base64,/)
  assert.deepEqual([title.site, title.languages.map((entry) => entry.lang).sort(), title.problem], ["MangaDex", ["en", "fr"], ""])
  assert.ok(title.chapters > 2)
  const french = title.languages.find((entry) => entry.lang === "fr")
  assert.deepEqual([french.first, french.last], [1, 10.1])
  assert.deepEqual(await page(host, "format", { id }), { strips: false })
  assert.match((await page(host, "nothing")).error, /Unknown operation/)
})

test("one slow site does not hold back the covers and chapters of the others", async () => {
  const host = connect({ extensions: "mangadex", languages: "en" }, { titlePatienceMs: 300 })
  const [slow, quick] = (await search(host)).items.map((item) => item.ref.nativeId).sort((a, b) => b.localeCompare(a))
  server.state.slowChapters = { [slow.split("-")[0]]: 900 }
  const started = Date.now()
  const { titles } = await page(host, "titles", { ids: [slow, quick] })
  assert.ok(Date.now() - started < 700)
  assert.deepEqual([titles[quick].pending, titles[slow].pending], [false, true])
  assert.match(titles[slow].cover, /^data:image/) // The cover does not wait for the chapters.
  const patient = (await page(host, "titles", { ids: [slow], patient: true })).titles[slow]
  assert.deepEqual([patient.pending, patient.problem, patient.chapters], [false, "", 2])
})

test("pages reach Suwayomi although Caye starts their actions without a connection", async () => {
  const host = connect({ extensions: "mangadex" })
  const page_ = (op, data, connection) => page(host, op, data, { actionId: RELAY, connection: "", named: connection })
  assert.match((await page(host, "find", { q: "one piece" }, { connection: "" })).error, /Connect Mihon bridge/)
  assert.deepEqual((await page_("settings", {}, "test")).chosen, ["all.mangadex"])
  // Caye's window names no connection. The one of the last search is used.
  assert.match((await page_("find", { q: "one piece" })).error, /not found/i)
  const shown = await search(host)
  server.state.searches = []
  const { items } = await page_("find", { q: " One Piece " })
  assert.deepEqual(items, shown.items.map((item) => ({ id: item.ref.nativeId, name: item.name })))
  assert.deepEqual(server.state.searches, []) // Remembered, not searched again.
  assert.equal((await page_("find", { q: "other" })).items.length, shown.items.length)
})

test("tall images are recognised in every format", async () => {
  const host = connect({ extensions: "mangadex" })
  const id = (await search(host)).items[0].ref.nativeId
  const be = (value) => [value >> 8, value & 255], le = (value) => [value & 255, value >> 8]
  const jpeg = (w, h) => Buffer.from([255, 216, 255, 224, 0, 4, 0, 0, 255, 192, 0, 11, 8, ...be(h), ...be(w), 1, 0, 0, 0])
  const webp = (w, h) => Buffer.concat([Buffer.from("RIFF0000WEBPVP8X"), Buffer.from([10, 0, 0, 0, 0, 0, 0, 0, ...le(w - 1), 0, ...le(h - 1), 0])])
  for (const [image, strips] of [[jpeg(584, 5278), true], [jpeg(900, 1350), false], [webp(584, 5278), true], [webp(900, 1350), false]]) {
    server.state.image = image
    assert.deepEqual(await page(host, "format", { id }), { strips })
  }
})

test("manifest follows the documented rules", () => {
  assert.ok(readFileSync(new URL("../backend.js", import.meta.url), "utf8").includes(`VERSION = "${manifest.version}"`))
  assert.match(manifest.id, /^[a-z0-9-]+(\.[a-z0-9-]+)+$/)
  assert.ok(manifest.description.length <= 300)
  for (const provider of manifest.providers) assert.ok(provider.id.startsWith(manifest.id + ":"))
  for (const field of manifest.connectionFields) if (field.kind === "secret") assert.equal(field.default, undefined)
})
