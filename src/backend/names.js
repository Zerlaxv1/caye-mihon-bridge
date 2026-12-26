// Comparing titles, and naming languages and sites.
import { settings } from "./settings.js"

export function words(text) {
  return caye.unicode
    .fold(caye.unicode.stripDiacritics(caye.unicode.widthFold(String(text || ""))))
    .replace(/['’`]/g, "")
    .split(/[\s!-\/:-@\[-`{-~‐-―。、・「」『』！？：]+/)
    .filter(Boolean);
}

// 1 for the same title, less as the titles share fewer words.
export function similarity(wanted, title) {
  var found = words(title);
  if (wanted.length === 0 || found.length === 0) return 0;
  if (wanted.join(" ") === found.join(" ")) return 1;
  var rest = found.slice();
  var shared = 0;
  wanted.forEach(function (word) {
    var at = rest.indexOf(word);
    if (at !== -1) {
      shared += 1;
      rest.splice(at, 1);
    }
  });
  return Math.min(0.99, (2 * shared) / (wanted.length + found.length));
}

export function isEveryLanguage(lang) {
  return !lang || lang === "all" || lang === "other" || lang === "multi";
}

// Position of a language in the person's list, or -1 when they do not read it.
export function languageRank(lang, wanted) {
  var code = String(lang || "").toLowerCase();
  for (var i = 0; i < wanted.length; i++) {
    var item = wanted[i].toLowerCase();
    if (code === item || code.indexOf(item + "-") === 0) return i;
  }
  return -1;
}

export function sourceLabel(name, langs) {
  var known = langs.filter(function (lang) { return !isEveryLanguage(lang); });
  return name + (known.length > 0 ? " " + known.join("/").toUpperCase() : "");
}

export function recordName(context, title, label) {
  var name = String(title || "").trim() || "Untitled";
  if (settings(context).hideSource !== "true") name += " [" + label + "]";
  return name.slice(0, 300);
}
