// A fake Suwayomi that answers the plugin's GraphQL calls the way v2.4 does.
import { createServer } from "node:http"

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64")

function extension(name, pkgName, lang, sources, contentWarning = "SAFE") {
  return { name, pkgName, lang, source: { nodes: sources.map(([id, code]) => ({ id, name, lang: code, contentWarning, homeUrl: "https://site.test/" + id })) } }
}

export async function startSuwayomi(options = {}) {
  const state = {
    auth: "none",
    tokens: new Set(),
    pageLists: 0,
    logins: 0,
    brokenPages: 0,
    siteDown: false,
    stores: ["https://repo.test/index.pb"],
    // What each repository offers. Installing an extension moves it to the installed ones.
    offers: {
      "https://repo.test/index.pb": [
        extension("MangaDex", "all.mangadex", "all", [["11", "fr"], ["12", "en"], ["13", "pt-BR"], ["14", "all"]], "MIXED"),
        extension("Slow Scans", "en.slow", "en", [["20", "en"]]),
        extension("Adult Site", "all.adult", "all", [["30", "all"]], "NSFW"),
      ],
      "https://second.test/index.pb": [
        extension("Manga Ball", "all.mangaball", "all", [["41", "en"], ["42", "fr"]], "MIXED"),
        extension("Mangas Origines (unoriginal)", "fr.origines", "fr", [["50", "fr"]]),
        extension("Japscan", "eu.kanade.tachiyomi.extension.fr.japscan", "fr", [["70", "fr"]]),
        extension("MANGA Plus by SHUEISHA", "all.mangaplus", "all", [["60", "en"]]),
        extension("MANGA Plus Creators by SHUEISHA", "all.creators", "all", [["61", "en"]]),
      ],
    },
    installed: new Set(["all.mangadex", "en.slow", "all.adult"]),
    settings: { kcefEnabled: true, flareSolverrEnabled: false, flareSolverrUrl: "http://localhost:8191" },
    settingChanges: 0,
    pagesError: "",
    installDelay: 0,
    searches: [],
    slowChapters: {}, // Delay by title.
    slowSources: {}, // Delay by source.
    searchDelays: [], // One entry per search, in order.
    fetches: 0,
    failing: new Set(["20"]),
    mangas: [
      { id: 1, sourceId: "11", title: "One Piece", url: "/title/op-fr" },
      { id: 2, sourceId: "12", title: "One Piece: Colored", url: "/title/op-color" },
      { id: 3, sourceId: "12", title: "ONE PIECE!", url: "/title/op-fr" },
      { id: 4, sourceId: "30", title: "One Piece Parody", url: "/x/1" },
      { id: 5, sourceId: "42", title: "One Piece", url: "/ball/op" },
      { id: 6, sourceId: "70", title: "One Piece", url: "/jap/op" },
    ],
    chapters: [
      { id: 101, mangaId: 1, url: "/chapter/a", name: "Ch.1 - Romance Dawn", chapterNumber: 1, scanlator: "Team A", sourceOrder: 1 },
      { id: 102, mangaId: 1, url: "/chapter/b", name: "Bonus", chapterNumber: -1, scanlator: null, sourceOrder: 2 },
      { id: 103, mangaId: 1, url: "/chapter/c", name: "Annonce", chapterNumber: -1, scanlator: "", sourceOrder: 3 },
      { id: 104, mangaId: 1, url: "/chapter/d", name: "Ch.2", chapterNumber: 2, scanlator: "Team A", sourceOrder: 4 },
      { id: 105, mangaId: 1, url: "/chapter/e", name: "Ch.2", chapterNumber: 2, scanlator: "Team B", sourceOrder: 5 },
      { id: 106, mangaId: 1, url: "/chapter/f", name: "Ch.10.1", chapterNumber: 10.100000381469727, scanlator: "Team A", sourceOrder: 6 },
      { id: 601, mangaId: 6, url: "/chapter/jap", name: "Chapitre 1", chapterNumber: 1, scanlator: null, sourceOrder: 1 },
      { id: 301, mangaId: 3, url: "/chapter/en1", name: "Chapter 1", chapterNumber: 1, scanlator: "Group", sourceOrder: 1 },
      { id: 302, mangaId: 3, url: "/chapter/en3", name: "Chapter 3", chapterNumber: 3, scanlator: "Group", sourceOrder: 2 },
    ],
    ...options,
  }

  const available = () => state.stores.flatMap((url) => state.offers[url] ?? [])
    .map((entry) => ({ ...entry, isInstalled: state.installed.has(entry.pkgName) }))
  const sourceOf = (id) => available().flatMap((entry) => entry.source.nodes.map((source) => ({ ...source, extension: { pkgName: entry.pkgName } }))).find((source) => source.id === id)
  const fail = (field, message) => ({ errors: [{ message: `Exception while fetching data (/${field}) : ${message}\r\n\r\njava.lang.Exception: ${message}\r\n\tat a.b.c(Unknown Source)` }], data: null })

  function answer(query, variables) {
    if (query.includes("removeExtensionStore")) {
      state.stores = state.stores.filter((url) => url !== variables.url)
      return { data: { removeExtensionStore: { extensionStore: { name: "Test" } } } }
    }
    if (query.includes("versionName")) {
      return { data: {
        settings: state.settings,
        extensionStores: { nodes: state.stores.map((indexUrl) => ({ indexUrl, name: "Test" })) },
        extensions: { nodes: available().map((entry) => ({ ...entry, versionName: "1.0", hasUpdate: false, isObsolete: false, contentWarning: entry.source.nodes[0].contentWarning, iconUrl: "/api/v1/extension/icon/" + entry.pkgName })) },
      } }
    }
    if (query.includes("extensionStores {")) {
      return { data: {
        settings: state.settings,
        extensionStores: { nodes: state.stores.map((indexUrl) => ({ indexUrl })) },
        extensions: { nodes: available().filter((entry) => entry.isInstalled) },
      } }
    }
    if (query.includes("setSettings")) {
      state.settingChanges += 1
      state.settings = { ...state.settings, flareSolverrEnabled: !query.includes("false"), ...(variables.url && { flareSolverrUrl: variables.url }) }
      return { data: { setSettings: { settings: state.settings } } }
    }
    if (query.includes("chapter(")) {
      const { mangaId } = state.chapters.find((entry) => entry.id === variables.id)
      return { data: { chapter: { realUrl: "https://site.test/read/" + variables.id, manga: { source: sourceOf(state.mangas.find((entry) => entry.id === mangaId).sourceId) } }, settings: state.settings } }
    }
    if (query.includes("addExtensionStore")) {
      if (!state.offers[variables.url]) return fail("addExtensionStore", "HTTP error 404")
      state.stores.push(variables.url)
      return { data: { addExtensionStore: { extensionStore: { name: "Test" } } } }
    }
    if (query.includes("fetchExtensions")) {
      state.fetches += 1
      return { data: { fetchExtensions: { extensions: available() } } }
    }
    if (query.includes("updateExtensions")) {
      variables.ids.forEach((id) => state.installed.add(id))
      return { data: { updateExtensions: { extensions: [] } } }
    }
    if (query.includes("fetchSourceManga")) {
      state.searches.push(variables.source)
      if (state.failing.has(variables.source)) return fail("fetchSourceManga", "HTTP error 403")
      return { data: { fetchSourceManga: { mangas: state.mangas.filter((manga) => manga.sourceId === variables.source) } } }
    }
    if (query.includes("fetchChapterPages")) {
      const chapter = state.chapters.find((entry) => entry.id === variables.id)
      if (state.pagesError) return fail("fetchChapterPages", state.pagesError)
      if (!chapter) return fail("fetchChapterPages", "Collection contains no element matching the predicate.")
      state.pageLists += 1
      const manga = state.mangas.find((entry) => entry.id === chapter.mangaId)
      return { data: { fetchChapterPages: {
        pages: [0, 1, 2].map((index) => `/api/v1/manga/${manga.id}/chapter/${chapter.sourceOrder}/page/${index}`),
        chapter: { url: chapter.url, manga: { sourceId: manga.sourceId } },
      } } }
    }
    const chapters = state.chapters.filter((chapter) => chapter.mangaId === variables.id).reverse()
    if (query.includes("fetchChapters")) {
      return state.siteDown ? fail("fetchChapters", state.siteDown === true ? "HTTP error 503" : state.siteDown) : { data: { fetchChapters: { chapters } } }
    }
    if (query.includes("manga(")) {
      const manga = state.mangas.find((entry) => entry.id === variables.id)
      if (!manga) return { errors: [{ message: "The field at path '/manga' was declared as a non null type, but the code involved in retrieving data has wrongly returned a null value." }], data: null }
      return { data: { manga: { ...manga, realUrl: "https://site.test" + manga.url, thumbnailUrl: `/api/v1/manga/${manga.id}/thumbnail`, source: sourceOf(manga.sourceId), chapters: { nodes: chapters } }, settings: state.settings } }
    }
    throw new Error("unexpected query " + query)
  }

  const server = createServer(async (request, response) => {
    let body = ""
    for await (const chunk of request) body += chunk
    const authorization = request.headers.authorization ?? ""
    const basicOk = authorization === "Basic " + Buffer.from("manga:pässword").toString("base64")
    const tokenOk = state.tokens.has(authorization.replace("Bearer ", ""))
    const json = (status, value) => {
      response.writeHead(status, { "content-type": "application/json" })
      response.end(JSON.stringify(value))
    }
    if (state.auth === "basic_auth" && !basicOk) return json(401, { title: "Unauthorized" })
    const visitor = state.auth === "ui_login" && !tokenOk

    if (request.url === "/api/graphql") {
      const { query, variables } = JSON.parse(body)
      if (query.includes("login(")) {
        state.logins += 1
        if (variables.username !== "manga" || variables.password !== "pässword") return json(200, fail("login", "Incorrect username or password."))
        const accessToken = "token-" + state.logins
        state.tokens.add(accessToken)
        return json(200, { data: { login: { accessToken } } })
      }
      if (query.includes("fetchSourceManga")) await new Promise((done) => setTimeout(done, state.slowSources[variables.source] ?? state.searchDelays.shift() ?? 0))
      if (query.includes("fetchChapters(")) await new Promise((done) => setTimeout(done, state.slowChapters[variables.id] ?? 0))
      if (query.includes("updateExtensions")) await new Promise((done) => setTimeout(done, state.installDelay))
      return json(200, visitor ? fail("extensions", "Unauthorized") : answer(query, variables))
    }
    if (/^\/api\/v1\/manga\/\d+\/thumbnail$/.test(request.url)) {
      response.writeHead(200, { "content-type": "image/png" })
      return response.end(png)
    }
    if (/^\/api\/v1\/manga\/\d+\/chapter\/\d+\/page\/\d+$/.test(request.url)) {
      if (visitor) return json(401, {})
      if (state.brokenPages > 0) {
        state.brokenPages -= 1
        response.writeHead(500)
        return response.end("Internal Server Error")
      }
      response.writeHead(200, { "content-type": state.image ? (state.image[0] === 255 ? "image/jpeg" : "image/webp") : "image/png" })
      return response.end(state.image ?? png)
    }
    response.writeHead(200, { "content-type": "text/html" })
    response.end("<html></html>")
  })
  await new Promise((done) => server.listen(0, "127.0.0.1", done))
  return { state, url: `http://127.0.0.1:${server.address().port}`, stop: () => new Promise((done) => server.close(done)) }
}
