// The pages of a chapter, for the reader.
import { isBlocked, NO_BROWSER } from "./browser.js"
import { PAGE_LIST_LIFETIME_MS, PAGES_ID, PAGES_TTL } from "./constants.js"
import { checkId, parseIds } from "./ids.js"
import { QUERY_CHAPTER_PAGE, QUERY_PAGES } from "./queries.js"
import { cacheGet, cacheSet, failure, timeLeft } from "./runtime.js"
import { baseUrl } from "./settings.js"
import { explain, graphql, send, withLogin } from "./suwayomi.js"

export async function loadPages(context, ref) {
  var parsed = parseIds(ref)[0];
  var answer = null;
  try {
    answer = (await graphql(context, QUERY_PAGES, { id: parsed.id })).fetchChapterPages;
  } catch (error) {
    if (error && error.code === "needs-auth") throw error;
    var about = await graphql(context, QUERY_CHAPTER_PAGE, { id: parsed.id }).catch(function () { return null; });
    if (about && isBlocked(about.chapter.manga.source, about.settings)) throw failure("unavailable", NO_BROWSER);
    throw explain(context, error, about && about.chapter.realUrl);
  }
  checkId(parsed, answer.chapter.manga.sourceId, answer.chapter.url);
  var paths = answer.pages.filter(function (path) { return typeof path === "string" && path.charAt(0) === "/"; });
  if (paths.length === 0) throw failure("unavailable", "The source returned no page for this chapter.");
  await cacheSet(context, "pages:" + ref.nativeId, paths, PAGES_TTL);
  return paths;
}

export async function find(context, ref) {
  var paths = await loadPages(context, ref);
  return {
    items: [
      {
        id: PAGES_ID,
        capabilities: ["pages"],
        origin: "pages",
        expiresAt: new Date(Date.now() + PAGE_LIST_LIFETIME_MS).toISOString(),
        tracks: [],
        ranges: [],
        pages: paths.slice(0, 5000).map(function (path, index) {
          return { id: String(index + 1), name: "Page " + (index + 1) };
        }),
      },
    ],
    state: "complete",
  };
}

async function openPage(context, path) {
  return withLogin(context, async function (authorization) {
    var response = await send(context, {
      url: baseUrl(context) + path,
      mode: "handle",
      headers: authorization ? { Authorization: authorization } : {},
    });
    if (response.status === 401) return { unauthorized: true };
    var handle = response.handle;
    if (response.status < 200 || response.status >= 300 || !handle) {
      return { error: "The source did not return this page (" + response.status + ")." };
    }
    if (/^text\/html/i.test(handle.mediaType || "")) {
      return { error: "Suwayomi returned a web page instead of an image." };
    }
    return { handle: handle };
  });
}

export async function resolve(context, input) {
  var ref = input && input.ref;
  parseIds(ref);
  if (input.sourceId !== PAGES_ID) throw failure("unsupported", "This source no longer exists.");
  var index = input.pageId ? Number(input.pageId) - 1 : 0;

  var paths = await cacheGet(context, "pages:" + ref.nativeId);
  var fresh = !paths;
  if (fresh) paths = await loadPages(context, ref);
  if (!paths[index]) throw failure("unavailable", "This page does not exist in the chapter.");

  var result = await openPage(context, paths[index]);
  if (result.error && !fresh && timeLeft(context) > 5000) {
    // Image links can expire. Reading the page list again makes Suwayomi renew them.
    paths = await loadPages(context, ref);
    if (paths[index]) result = await openPage(context, paths[index]);
  }
  if (result.error) throw failure("unavailable", result.error);

  return {
    id: input.sourceId,
    capabilities: ["pages"],
    origin: "pages",
    expiresAt: result.handle.expiresAt,
    tracks: [],
    ranges: [],
    handle: result.handle,
  };
}
