// One title.
import { isBlocked } from "./browser.js"
import { checkId, parseIds } from "./ids.js"
import { recordName, sourceLabel } from "./names.js"
import { QUERY_MANGA } from "./queries.js"
import { failure, messageOf } from "./runtime.js"
import { graphql } from "./suwayomi.js"

export async function loadManga(context, part) {
  var manga = null;
  try {
    var data = await graphql(context, QUERY_MANGA, { id: part.id });
    manga = data.manga;
    if (manga) manga.blocked = isBlocked(manga.source, data.settings);
  } catch (error) {
    // Suwayomi reports an unknown title as a null value it was not allowed to return.
    if (!/null/i.test(messageOf(error))) throw error;
  }
  if (!manga) throw failure("unavailable", "Suwayomi no longer has this title. Choose it again under Read from.");
  checkId(part, manga.sourceId, manga.url);
  return manga;
}

export function langOf(manga) {
  return (manga.source && manga.source.lang) || "";
}

export async function read(context, ref) {
  var problem = null;
  var mangas = await Promise.all(parseIds(ref).map(async function (part) {
    try {
      return await loadManga(context, part);
    } catch (error) {
      problem = error;
      return null;
    }
  }));
  mangas = mangas.filter(Boolean);
  if (mangas.length === 0) throw problem;
  var label = sourceLabel((mangas[0].source && mangas[0].source.name) || "Removed source", mangas.map(langOf));
  return { ref: ref, name: recordName(context, mangas[0].title, label) };
}
