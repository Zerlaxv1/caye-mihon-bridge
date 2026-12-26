// The chapters of a title, in every language.
import { CHAPTERS_TTL, PROVIDER_ID } from "./constants.js"
import { makeId, parseIds } from "./ids.js"
import { isEveryLanguage } from "./names.js"
import { QUERY_FETCH_CHAPTERS, QUERY_SAVED_CHAPTERS } from "./queries.js"
import { cacheGet, cacheSet, messageOf } from "./runtime.js"
import { explain, graphql } from "./suwayomi.js"
import { langOf, loadManga } from "./titles.js"

// Every chapter needs a number. Chapters without one (Suwayomi says -1) are placed just
// after the chapter before them, so they read in order without taking a real number.
function numberChapters(chapters) {
  function known(chapter) {
    return typeof chapter.chapterNumber === "number" && chapter.chapterNumber >= 0;
  }
  if (!chapters.some(known)) {
    return chapters.map(function (chapter, index) { return index + 1; });
  }
  var taken = {};
  var numbers = chapters.map(function (chapter) {
    if (!known(chapter)) return null;
    var number = Math.round(chapter.chapterNumber * 10000) / 10000; // Suwayomi stores 32-bit floats.
    taken[number] = true;
    return number;
  });
  var previous = 0;
  return numbers.map(function (number) {
    if (number === null) {
      number = previous;
      do {
        number = Math.round((number + 0.01) * 10000) / 10000;
      } while (taken[number]);
      taken[number] = true;
    }
    previous = number;
    return number;
  });
}

async function loadChapters(context, mangaId) {
  try {
    return (await graphql(context, QUERY_FETCH_CHAPTERS, { id: mangaId })).fetchChapters.chapters;
  } catch (error) {
    if (error && error.code === "needs-auth") throw error;
    if (/^no chapters found/i.test(messageOf(error))) return [];
    // The site may be down while Suwayomi still knows the chapters from last time.
    var saved = [];
    try {
      saved = (await graphql(context, QUERY_SAVED_CHAPTERS, { id: mangaId })).manga.chapters.nodes;
    } catch (ignored) {
      // Report the first problem.
    }
    if (saved.length === 0) throw error;
    console.warn("Showing saved chapters: " + messageOf(error).slice(0, 300));
    return saved;
  }
}

function chapterRow(manga, chapter, number) {
  var row = {
    number: number,
    ref: {
      providerId: PROVIDER_ID,
      type: "chapter",
      nativeId: makeId(chapter.id, manga.sourceId, chapter.url),
    },
  };
  var name = String(chapter.name || "").trim();
  var scanlator = String(chapter.scanlator || "").trim();
  if (name) row.name = name.slice(0, 300);
  if (!isEveryLanguage(langOf(manga))) row.language = langOf(manga).slice(0, 35);
  if (scanlator) row.scanlator = scanlator.slice(0, 200);
  return row;
}

// Caye builds its language and scanlator menus from the rows, so every version is listed.
export async function list(context, ref) {
  var parts = parseIds(ref);
  var key = "chapters:" + ref.nativeId;
  var cached = await cacheGet(context, key);
  if (cached) return cached;

  var rows = [];
  var problems = [];
  await Promise.all(parts.map(async function (part, version) {
    var manga = null;
    try {
      manga = await loadManga(context, part);
      var chapters = (await loadChapters(context, manga.id)).slice().sort(function (a, b) {
        return a.sourceOrder - b.sourceOrder;
      });
      numberChapters(chapters).forEach(function (number, order) {
        rows.push({ version: version, order: order, row: chapterRow(manga, chapters[order], number) });
      });
    } catch (error) {
      if (error && error.code === "needs-auth") throw error;
      problems.push(manga ? explain(context, error, manga.realUrl || (manga.source && manga.source.homeUrl)) : error);
    }
  }));
  if (problems.length === parts.length) throw problems[0];

  // One version keeps the order of its site. Several are merged by chapter number.
  rows.sort(function (a, b) {
    var byNumber = parts.length > 1 ? a.row.number - b.row.number : 0;
    return byNumber || a.version - b.version || a.order - b.order;
  });
  var result = {
    installments: rows.slice(0, 20000).map(function (entry) { return entry.row; }),
    choices: {},
  };
  if (problems.length === 0) await cacheSet(context, key, result, CHAPTERS_TTL);
  else console.warn("Some languages are missing: " + messageOf(problems[0]).slice(0, 300));
  return result;
}

// What Caye gets. It shows its language menu as soon as a chapter has a language, so a site read in a single
// language does not name it. With several versions it is always named, even when only one has chapters.
export async function chapterList(context, ref) {
  var result = await list(context, ref);
  if (parseIds(ref).length > 1) return result;
  return {
    installments: result.installments.map(function (row) {
      var copy = {};
      Object.keys(row).forEach(function (key) { if (key !== "language") copy[key] = row[key]; });
      return copy;
    }),
    choices: result.choices,
  };
}
