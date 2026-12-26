// What the pages in src/page can ask for.
import { field, reply } from "./actions.js"
import { browserNeed } from "./browser.js"
import { list } from "./chapters.js"
import { ICON_PATH, MAX_COVER, PROVIDER_ID, TITLE_PATIENCE_MS, TITLE_TIMEOUT_MS, VERSION } from "./constants.js"
import { matchExtensions, readyExtensions } from "./extensions.js"
import { parseIds } from "./ids.js"
import { imageSize, picture } from "./images.js"
import { loadPages } from "./pages.js"
import { QUERY_AVAILABLE, QUERY_FLARESOLVERR_OFF, QUERY_PANEL, QUERY_REMOVE_REPO, QUERY_UPDATE } from "./queries.js"
import { cacheGet, failure, messageOf, note } from "./runtime.js"
import { search } from "./search.js"
import { listSetting, settings, withSettings } from "./settings.js"
import { graphql } from "./suwayomi.js"
import { loadManga } from "./titles.js"

async function requireAdmin() {
  var me = await caye.request("getMe");
  if (me.role !== "owner" && me.role !== "administrator") {
    throw failure("unsupported", "Only administrators can change these settings.");
  }
}

// What a search result looks like: its cover, and the chapters it has in each language.
async function describeTitle(context, id, result) {
  var ref = { providerId: PROVIDER_ID, type: "manga", nativeId: id };
  var manga = await loadManga(context, parseIds(ref)[0]);
  result.site = (manga.source && manga.source.name) || "";
  result.blocked = manga.blocked;
  await Promise.all([
    picture(context, manga.thumbnailUrl).then(function (cover) { result.cover = cover.length <= MAX_COVER ? cover : ""; }),
    list(context, ref).then(function (found) {
      var numbers = {};
      found.installments.forEach(function (row) {
        numbers[row.number] = true;
        var lang = row.language || "";
        var entry = result.languages.filter(function (item) { return item.lang === lang; })[0];
        if (!entry) result.languages.push((entry = { lang: lang, count: 0 }));
        entry.count += 1;
        // Chapters without a number got one like 0.01 to keep their place. It means nothing to a person.
        if (Math.abs(Math.round(row.number * 10) - row.number * 10) > 0.001) return;
        entry.first = entry.first === undefined ? row.number : Math.min(entry.first, row.number);
        entry.last = entry.last === undefined ? row.number : Math.max(entry.last, row.number);
      });
      result.chapters = Object.keys(numbers).length;
    }, function (error) { result.problem = messageOf(error); }),
  ]);
}

function strings(value, limit) {
  return (Array.isArray(value) ? value : [])
    .map(function (item) { return String(item).replace(/[,;\n]/g, " ").trim().slice(0, 500); })
    .filter(function (item, index, all) { return item && all.indexOf(item) === index; })
    .slice(0, limit);
}

var PANEL = {
  settings: async function (context, input) {
    await requireAdmin();
    var problem = "";
    if (input.refresh) {
      try {
        await graphql(context, QUERY_AVAILABLE, {}, 15000);
      } catch (error) {
        if (error && error.code === "needs-auth") throw error;
        problem = "Could not refresh the list of extensions: " + messageOf(error);
      }
    }
    var data = await graphql(context, QUERY_PANEL);
    var all = data.extensions.nodes;
    var languages = listSetting(context, "languages");
    var chosen = [];
    var unknown = [];
    listSetting(context, "extensions").forEach(function (entry) {
      var found = matchExtensions(entry, all, languages);
      if (found.length === 0) unknown.push(entry);
      found.forEach(function (extension) {
        if (chosen.indexOf(extension.pkgName) === -1) chosen.push(extension.pkgName);
      });
    });
    var repos = data.extensionStores.nodes.map(function (store) { return { url: store.indexUrl, name: store.name || "" }; });
    listSetting(context, "repos").forEach(function (url) {
      if (!repos.some(function (repo) { return repo.url === url; })) repos.push({ url: url, name: "" });
    });
    return {
      version: VERSION,
      problem: problem,
      browser: data.settings.kcefEnabled !== false,
      repos: repos,
      chosen: chosen,
      unknown: unknown,
      languages: languages,
      adult: settings(context).adult === "true",
      hideSource: settings(context).hideSource === "true",
      flaresolverr: data.settings.flareSolverrEnabled ? data.settings.flareSolverrUrl : settings(context).flaresolverr || "",
      extensions: all.map(function (extension) {
        return {
          id: extension.pkgName,
          name: extension.name,
          lang: extension.lang,
          version: extension.versionName,
          icon: String(extension.iconUrl || "").replace(ICON_PATH, ""),
          installed: extension.isInstalled,
          update: extension.isInstalled && extension.hasUpdate,
          adult: extension.contentWarning === "NSFW",
          gone: !!extension.isObsolete,
          browser: browserNeed(extension.pkgName),
        };
      }),
    };
  },

  save: async function (context, input) {
    await requireAdmin();
    function text(value) { return { kind: "text", text: value }; }
    var repos = strings(input.repos, 50);
    var languages = strings(input.languages, 50);
    var flaresolverr = String(input.flaresolverr || "").trim();
    await caye.records.set({
      key: "settings",
      scope: "server",
      value: {
        kind: "object",
        object: {
          repos: text(repos.join(", ")),
          extensions: text(strings(input.extensions, 200).join(", ")),
          languages: text(languages.length > 0 ? languages.join(", ") : "*"),
          adult: { kind: "boolean", boolean: input.adult === true },
          hideSource: { kind: "boolean", boolean: input.hideSource === true },
          flaresolverr: text(flaresolverr),
        },
      },
    });
    var fresh = await withSettings(context);
    var problems = [];
    var removed = strings(input.removed, 50).filter(function (url) { return repos.indexOf(url) === -1; });
    for (var i = 0; i < removed.length; i++) {
      try {
        await graphql(fresh, QUERY_REMOVE_REPO, { url: removed[i] });
      } catch (error) {
        problems.push("Could not remove " + removed[i] + ": " + messageOf(error));
      }
    }
    try {
      if (!flaresolverr) await graphql(fresh, QUERY_FLARESOLVERR_OFF);
      await readyExtensions(fresh, true);
    } catch (error) {
      problems.push(messageOf(error));
    }
    var result = await PANEL.settings(fresh, {});
    result.problem = problems.join(" ");
    return result;
  },

  icons: async function (context, input) {
    var icons = {};
    await Promise.all(strings(input.icons, 24).map(async function (name, index) {
      if (!/^[\w.%+-]+$/.test(name)) return;
      await caye.sleep(index * 5);
      icons[name] = await picture(context, ICON_PATH + name);
    }));
    return { icons: icons };
  },

  update: async function (context, input) {
    await requireAdmin();
    var problem = "";
    try {
      await graphql(context, QUERY_UPDATE, { ids: strings(input.ids, 200) });
    } catch (error) {
      if (error && error.code === "needs-auth") throw error;
      problem = error.timedOut ? "Suwayomi is still updating. Look again in a minute." : messageOf(error);
    }
    var result = await PANEL.settings(context, {});
    result.problem = problem;
    return result;
  },

  // The IDs behind the names Caye shows for this search, in the same order.
  find: async function (context, input) {
    var text = String(input.q || "").trim();
    var found = await cacheGet(context, "found:" + text.toLowerCase());
    if (!found) {
      found = (await search(context, { q: text, limit: 50 })).items.map(function (item) { return { id: item.ref.nativeId, name: item.name }; });
    }
    return { items: found };
  },

  // Several titles in one call, as Caye runs few calls at once for all plugins together. One slow site does not
  // hold back the others: what is ready is returned, and the page asks again, patiently, for the rest.
  titles: async function (context, input) {
    var found = {};
    var work = strings(input.ids, 8).map(async function (id) {
      var details = (found[id] = { site: "", cover: "", problem: "", languages: [], chapters: 0, pending: true });
      try {
        await describeTitle(context, id, details);
      } catch (error) {
        details.problem = messageOf(error);
      }
      details.pending = false;
    });
    await Promise.race([Promise.all(work), caye.sleep(input.patient ? TITLE_TIMEOUT_MS : TITLE_PATIENCE_MS)]);
    Object.keys(found).forEach(function (id) {
      if (!input.patient || !found[id].pending) return;
      found[id].pending = false;
      found[id].problem = "This site is slow to answer.";
    });
    return { titles: found };
  },

  // Some sites join several pages into one tall image, which Caye shows tiny until the layout is changed.
  format: async function (context, input) {
    var rows = (await list(context, { providerId: PROVIDER_ID, type: "manga", nativeId: String(input.id) })).installments;
    if (rows.length === 0) return { strips: false };
    var paths = await loadPages(context, rows[0].ref);
    var image = await picture(context, paths[Math.min(1, paths.length - 1)]);
    var size = image && imageSize(image.slice(image.indexOf(",") + 1));
    return { strips: !!size && size.height > size.width * 3 };
  },
};

// Failures are part of the answer, so that the page can show the real message.
export async function panel(context, input) {
  var name = field(input, "op");
  var started = Date.now();
  try {
    var merged = await withSettings(context);
    if (!Object.prototype.hasOwnProperty.call(PANEL, name)) throw failure("unsupported", "Unknown operation.");
    if (!settings(merged).url) throw failure("needs-auth", "Connect Mihon bridge under Plugins > Connected services first.");
    return reply(await PANEL[name](merged, JSON.parse(field(input, "data") || "{}")));
  } catch (error) {
    await note("Page " + name + " failed after " + (Date.now() - started) + " ms: [" + ((error && error.code) || "error") + "] " + messageOf(error));
    return reply({ error: messageOf(error) });
  }
}
