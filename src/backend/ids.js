// The IDs Caye keeps for titles and chapters.
import { failure } from "./runtime.js"

// Suwayomi numbers its titles and chapters, and those numbers start over if its database is
// reset. The fingerprint of the original address stops an old ID from opening another manga.
export function fingerprint(sourceId, url) {
  return caye.crypto.digest("sha256", sourceId + "|" + url, { output: "hex" }).slice(0, 10);
}

export function makeId(id, sourceId, url) {
  return id + "-" + fingerprint(sourceId, url);
}

// A title has one part per language version, joined by dots. A chapter has a single part.
export function parseIds(ref) {
  return String((ref && ref.nativeId) || "").split(".").map(function (part) {
    var match = /^(\d{1,10})-([0-9a-f]{10})$/.exec(part);
    if (!match) throw failure("unsupported", "This is not a Mihon title or chapter.");
    return { id: Number(match[1]), mark: match[2] };
  });
}

export function checkId(parsed, sourceId, url) {
  if (fingerprint(sourceId, url) !== parsed.mark) {
    throw failure("unavailable", "Suwayomi's library was reset. Choose this title's source again.");
  }
}
