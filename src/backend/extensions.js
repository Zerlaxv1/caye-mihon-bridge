// Repositories and extensions, and the sites to search with them.
import { MAX_LANGUAGES, SETUP_RETRY_TTL, SETUP_TTL } from "./constants.js"
import { fingerprint } from "./ids.js"
import { isEveryLanguage, languageRank, words } from "./names.js"
import { QUERY_ADD_REPO, QUERY_AVAILABLE, QUERY_FLARESOLVERR, QUERY_INSTALL, QUERY_INSTALLED } from "./queries.js"
import { cacheGet, cacheSet, failure, messageOf, note } from "./runtime.js"
import { baseUrl, listSetting, settings } from "./settings.js"
import { allowed, graphql } from "./suwayomi.js"

// "MangaBall" finds "Manga Ball", and "Mangas Origines" finds "Mangas Origines (unoriginal)".
function squash(text) {
  return words(text).join("");
}

export function matchExtensions(entry, extensions, languages) {
  var key = squash(entry);
  function having(test) { return extensions.filter(test); }
  var found = having(function (extension) {
    return extension.pkgName === entry || squash(extension.name) === key;
  });
  if (found.length === 0) {
    found = having(function (extension) { return squash(extension.name.replace(/\([^)]*\)/g, "")) === key; });
  }
  if (found.length === 0) {
    found = having(function (extension) { return squash(extension.name).indexOf(key) === 0; });
    if (found.length > 1) found = [];
  }
  var readable = found.filter(function (extension) {
    return isEveryLanguage(extension.lang) || languageRank(extension.lang, languages) !== -1;
  });
  return readable.length > 0 ? readable : found;
}

function suggestions(entry, extensions) {
  var key = squash(entry);
  return extensions
    .map(function (extension) { return extension.name; })
    .filter(function (name, index, names) {
      var other = squash(name);
      return names.indexOf(name) === index && other.length > 3 && (other.indexOf(key) !== -1 || key.indexOf(other) !== -1);
    })
    .slice(0, 3);
}

async function addRepositories(context, known, problems) {
  var repos = listSetting(context, "repos").filter(function (url) { return known.indexOf(url) === -1; });
  for (var i = 0; i < repos.length; i++) {
    try {
      if (!/^https?:\/\//i.test(repos[i])) throw failure("unavailable", "it is not a web address");
      await graphql(context, QUERY_ADD_REPO, { url: repos[i] });
    } catch (error) {
      if (error && error.code === "needs-auth") throw error;
      problems.push("Could not add the repository " + repos[i] + ": " + messageOf(error));
    }
  }
}

async function setFlareSolverr(context, current, problems) {
  var url = String(settings(context).flaresolverr || "").trim().replace(/\/+$/, "");
  if (!url || (current.flareSolverrEnabled && String(current.flareSolverrUrl).replace(/\/+$/, "") === url)) return;
  try {
    await graphql(context, QUERY_FLARESOLVERR, { url: url });
  } catch (error) {
    if (error && error.code === "needs-auth") throw error;
    problems.push("Could not set FlareSolverr: " + messageOf(error));
  }
}

async function installExtensions(context, missing, languages, problems) {
  var available = (await graphql(context, QUERY_AVAILABLE)).fetchExtensions.extensions;
  var ids = [];
  missing.forEach(function (entry) {
    var found = matchExtensions(entry, available, languages);
    if (found.length === 0) {
      var close = suggestions(entry, available);
      problems.push(
        available.length === 0
          ? "The repositories list no extension. Check their addresses."
          : 'No extension is named "' + entry + '".' + (close.length > 0 ? " Did you mean " + close.join(", ") + "?" : ""),
      );
    }
    found.forEach(function (extension) {
      if (!extension.isInstalled && ids.indexOf(extension.pkgName) === -1) ids.push(extension.pkgName);
    });
  });
  if (ids.length === 0) return;
  try {
    await graphql(context, QUERY_INSTALL, { ids: ids });
  } catch (error) {
    if (error && error.code === "needs-auth") throw error;
    problems.push(
      error.timedOut
        ? "Suwayomi is still installing extensions. Try again in a minute."
        : "Could not install every extension: " + messageOf(error),
    );
  }
}

// Brings Suwayomi in line with the connection, then returns the extensions to use, in order.
// A connection test (strict) always checks and reports every problem. Otherwise the check
// runs now and then, and a problem only stops the search when nothing else is usable.
export async function readyExtensions(context, strict) {
  if (strict) {
    // Caye hides addresses in logs, so the host is written on its own.
    await note("Testing host " + baseUrl(context).replace(/^https?:\/\//i, "") + ", " + allowed(context));
  }
  var wanted = listSetting(context, "extensions");
  var languages = listSetting(context, "languages");
  var data = await graphql(context, QUERY_INSTALLED);
  var installed = data.extensions.nodes;

  function missing() {
    return wanted.filter(function (entry) { return matchExtensions(entry, installed, languages).length === 0; });
  }

  var key = "setup:" + fingerprint(baseUrl(context), JSON.stringify([listSetting(context, "repos"), wanted, languages, settings(context).flaresolverr || ""]));
  var problems = [];
  if (strict || !(await cacheGet(context, key))) {
    await setFlareSolverr(context, data.settings, problems);
    await addRepositories(context, data.extensionStores.nodes.map(function (store) { return store.indexUrl; }), problems);
    if (missing().length > 0) {
      try {
        await installExtensions(context, missing(), languages, problems);
        installed = (await graphql(context, QUERY_INSTALLED)).extensions.nodes;
      } catch (error) {
        if (error && error.code === "needs-auth") throw error;
        problems.push(messageOf(error));
      }
    }
    if (problems.length > 0) {
      if (strict) throw failure("unavailable", problems.join(" ").slice(0, 480));
      console.warn(problems.join(" ").slice(0, 900));
    }
    await cacheSet(context, key, true, problems.length > 0 ? SETUP_RETRY_TTL : SETUP_TTL);
  }

  var chosen = installed;
  if (wanted.length > 0) {
    chosen = [];
    wanted.forEach(function (entry) {
      matchExtensions(entry, installed, languages).forEach(function (extension) {
        if (chosen.indexOf(extension) === -1) chosen.push(extension);
      });
    });
  }
  if (chosen.length === 0 && strict && wanted.length === 0) return []; // Connected, not set up yet.
  if (chosen.length === 0) {
    throw failure(
      "unavailable",
      (problems[0] || (wanted.length > 0
        ? "None of this connection's extensions is installed. Test the connection to see why."
        : "No Mihon extension is installed yet. Add some on the page of the Mihon bridge connection.")).slice(0, 400),
    );
  }
  return chosen;
}

// An extension often has one source per language. Each group holds the versions of one site
// the person can read, in their order of preference, so that they become a single record.
function sourceGroups(extensions, languages) {
  var groups = [];
  extensions.forEach(function (extension) {
    var byName = {};
    extension.source.nodes.forEach(function (source) {
      if (!byName[source.name]) byName[source.name] = [];
      byName[source.name].push(source);
    });
    Object.keys(byName).forEach(function (name) {
      var sources = byName[name];
      var mixed = sources.filter(function (source) { return isEveryLanguage(source.lang); });
      var own = sources.filter(function (source) { return !isEveryLanguage(source.lang); });
      if (languages.length > 0) {
        own = own.filter(function (source) { return languageRank(source.lang, languages) !== -1; });
        own.sort(function (a, b) { return languageRank(a.lang, languages) - languageRank(b.lang, languages); });
      }
      // The version for every language repeats the others, without saying which is which.
      var used = own.length > 0 && (languages.length > 0 || mixed.length === 0) ? own : mixed;
      if (used.length > 0) groups.push({ name: name, sources: used.slice(0, MAX_LANGUAGES) });
    });
  });
  return groups;
}

export async function chosenGroups(context, query, strict) {
  var languages = listSetting(context, "languages");
  var groups = sourceGroups(await readyExtensions(context, strict), languages);
  if (strict && groups.length === 0 && listSetting(context, "extensions").length === 0) return [];
  if (groups.length === 0) {
    throw failure("unavailable", "The installed extensions have nothing in these languages: " + languages.join(", ") + ".");
  }
  if (strict || query.includeAdult || settings(context).adult === "true") return groups;
  var allowed = groups.filter(function (group) { return group.sources[0].contentWarning !== "NSFW"; });
  if (allowed.length === 0) {
    throw failure("unavailable", "Only 18+ extensions match. Allow adult content in Caye, or turn on 18+ extensions on the connection page.");
  }
  return allowed;
}
