// Mihon extensions are Android packages, so they cannot run in Caye's JavaScript
// sandbox. A Suwayomi server runs them, and this plugin talks to its API.
//
// Caye starts every call in a fresh VM: anything kept between calls goes in caye.cache.
// Written without optional chaining or object spread because the runtime is not a browser.
(function () {
  "use strict";

  var PROVIDER_ID = "zerlaxv1.mihon-bridge:source";
  var PAGES_ID = "pages";
  var RELAY_ID = "zerlaxv1.mihon-bridge:relay";
  var PANEL_ACTION = "zerlaxv1.mihon-bridge:panel";
  var VERSION = "0.1.0";

  var DEFAULT_LANGUAGES = "fr, en";
  var MAX_SOURCES = 24;
  var MAX_LANGUAGES = 8; // How many language versions of a title fit in one record ID.
  var SEARCHES_AT_ONCE = 5; // Caye gives a plugin 8 host calls at once, shared by everyone.
  var SEARCH_TIMEOUT_MS = 10000;
  var SEARCH_PATIENCE_MS = 7000; // Once a site has answered, how long the others may take.
  var SLOW_TTL = 900; // How long a site that did not answer is left out.
  var RESERVE_MS = 1500; // Kept free to answer before Caye stops the call.

  var SETUP_TTL = 12 * 3600;
  var SETUP_RETRY_TTL = 600;
  var SEARCH_TTL = 600;
  var CHAPTERS_TTL = 300;
  var PAGES_TTL = 3600;
  var TOKEN_TTL = 240; // Suwayomi access tokens last 5 minutes by default.
  var TITLE_TIMEOUT_MS = 12000;
  var TITLE_PATIENCE_MS = 2500;
  var MAX_COVER = 3000000; // Some sites give covers of several megabytes, too heavy for a small picture.
  var ICON_PATH = "/api/v1/extension/icon/";
  var PAGE_LIST_LIFETIME_MS = 2 * 3600 * 1000;

  // Extensions that open a site in Suwayomi's built-in browser. No catalog says so: these come from reading
  // keiyoushi/extensions-source at 450dc063 (2026-12-25), starting from "git grep -E 'runWebView|WebView\\('".
  // The first ones cannot show any chapter without it, the others only need it for some titles or accounts.
  var NEED_BROWSER = (
    "all.capibaratraductor es.capibaratraductor all.comikey all.lunaranime all.manhwadashraw ar.procomic " +
    "en.coffeemangaunoriginal en.ero18x en.templescan es.catmanhwas es.echomanga es.emperorscan es.komiwa es.kumanga es.yupmanga " +
    "fr.epsilonscan fr.japscan fr.scanmanga fr.softepsilonscan id.holotoon ja.mangarawbest ko.sbxh " +
    "pt.blitztoons pt.funktoon pt.sakuramangas tr.mangatr vi.damconuong vi.dualeotruyen vi.goctruyentranhvui " +
    "vi.hv2tcomics zh.bilimanga"
  ).split(" ");
  var MAY_NEED_BROWSER = (
    "all.jagodibuja all.mangaup all.namicomi all.toonsutra en.comix en.hiperdex en.inkr es.ikigaimangas " +
    "id.voratoon ja.bookwalkerjp ja.zebrack pt.hipercool pt.hipertoon tr.araznovel vi.luvaholic vi.yurigarden"
  ).split(" ");
  var NO_BROWSER = "This site needs Suwayomi's built-in browser, which is off (KCEF_ENABLED).";

  var CHAPTER_FIELDS = "id url name chapterNumber scanlator sourceOrder";
  var QUERY_INSTALLED =
    "{ extensionStores { nodes { indexUrl } } settings { flareSolverrEnabled flareSolverrUrl }" +
    " extensions(condition: { isInstalled: true }) { nodes { name pkgName lang" +
    " source { nodes { id name lang contentWarning homeUrl } } } } }";
  var QUERY_ADD_REPO =
    "mutation($url: String!) { addExtensionStore(input: { indexUrl: $url }) { extensionStore { name } } }";
  var QUERY_FLARESOLVERR =
    "mutation($url: String!) { setSettings(input: { settings: { flareSolverrEnabled: true, flareSolverrUrl: $url } }) {" +
    " settings { flareSolverrUrl } } }";
  var QUERY_FLARESOLVERR_OFF =
    "mutation { setSettings(input: { settings: { flareSolverrEnabled: false } }) { settings { flareSolverrUrl } } }";
  var QUERY_REMOVE_REPO =
    "mutation($url: String!) { removeExtensionStore(input: { indexUrl: $url }) { extensionStore { name } } }";
  var QUERY_AVAILABLE =
    "mutation { fetchExtensions(input: {}) { extensions { name pkgName lang isInstalled } } }";
  var QUERY_PANEL =
    "{ extensionStores { nodes { indexUrl name } } settings { flareSolverrEnabled flareSolverrUrl kcefEnabled }" +
    " extensions { nodes { name pkgName lang isInstalled hasUpdate isObsolete versionName contentWarning iconUrl } } }";
  var QUERY_UPDATE =
    "mutation($ids: [String!]!) { updateExtensions(input: { ids: $ids, patch: { update: true } }) {" +
    " extensions { name hasUpdate } } }";
  var QUERY_INSTALL =
    "mutation($ids: [String!]!) { updateExtensions(input: { ids: $ids, patch: { install: true } }) {" +
    " extensions { name isInstalled } } }";
  var QUERY_SEARCH =
    "mutation($source: LongString!, $query: String!) {" +
    " fetchSourceManga(input: { source: $source, type: SEARCH, query: $query, page: 1 }) {" +
    " mangas { id url title } } }";
  var QUERY_MANGA =
    "query($id: Int!) { manga(id: $id) { id url title realUrl thumbnailUrl sourceId source { name lang homeUrl extension { pkgName } } }" +
    " settings { kcefEnabled } }";
  var QUERY_FETCH_CHAPTERS =
    "mutation($id: Int!) { fetchChapters(input: { mangaId: $id }) { chapters { " + CHAPTER_FIELDS + " } } }";
  var QUERY_SAVED_CHAPTERS =
    "query($id: Int!) { manga(id: $id) { chapters { nodes { " + CHAPTER_FIELDS + " } } } }";
  var QUERY_PAGES =
    "mutation($id: Int!) { fetchChapterPages(input: { chapterId: $id }) {" +
    " pages chapter { url manga { sourceId } } } }";

  var QUERY_CHAPTER_PAGE =
    "query($id: Int!) { chapter(id: $id) { realUrl manga { source { extension { pkgName } } } } settings { kcefEnabled } }";

  // ---- Errors and time -------------------------------------------------------

  function failure(code, message) {
    var error = new Error(message);
    error.code = code;
    return error;
  }

  function messageOf(error) {
    return String((error && error.message) || error);
  }

  // Waits for the line to be written: Caye drops console messages that are still pending when a call ends.
  async function note(message) {
    try {
      await caye.log(message.slice(0, 900));
    } catch (error) {
      // Logs are only a help.
    }
  }

  function timeLeft(context) {
    var deadline = Date.parse((context && context.deadline) || "");
    return isFinite(deadline) ? deadline - Date.now() : 25000;
  }

  // Caye answers rate_limited when all host slots stay busy for a second, which happens
  // when the reader loads many pages at once. The call never left, so it is safe to repeat.
  async function host(context, call) {
    for (;;) {
      try {
        return await call();
      } catch (error) {
        if (!error || error.code !== "rate_limited" || timeLeft(context) < 3000) throw error;
        await caye.sleep(200 + Math.floor(Math.random() * 400));
      }
    }
  }

  // ---- Cache -----------------------------------------------------------------

  async function cacheGet(context, key) {
    try {
      var value = await host(context, function () { return caye.cache.get({ key: key }); });
      return value && value.kind === "text" ? JSON.parse(value.text) : null;
    } catch (error) {
      return null;
    }
  }

  async function cacheSet(context, key, data, ttlSeconds) {
    try {
      var value = { kind: "text", text: JSON.stringify(data) };
      await host(context, function () {
        return caye.cache.set({ key: key, value: value, ttlSeconds: ttlSeconds });
      });
    } catch (error) {
      // The cache only saves time.
    }
  }

  // ---- Connection ------------------------------------------------------------

  // Connecting asks for the address and login only. The rest comes from the form on the connection page, which
  // Caye saves as the "settings" record. Both end up in one place, as text.
  async function withSettings(context) {
    var config = {};
    Object.keys((context && context.config) || {}).forEach(function (name) { config[name] = context.config[name]; });
    try {
      var record = await host(context, function () { return caye.records.get({ key: "settings", scope: "server" }); });
      var saved = record.value.kind === "object" ? record.value.object : {};
      Object.keys(saved).forEach(function (name) {
        if (saved[name].kind === "text") config[name] = saved[name].text;
        if (saved[name].kind === "boolean") config[name] = String(saved[name].boolean);
      });
    } catch (error) {
      if (!error || error.code !== "not_found") throw error; // Nothing saved yet.
    }
    var languages = String(config.languages || "").trim();
    config.languages = languages === "*" ? "" : languages || DEFAULT_LANGUAGES;
    return {
      config: config,
      deadline: context && context.deadline,
      abilities: (context && context.abilities) || [],
      connectionId: context && context.connectionId,
    };
  }

  function settings(context) {
    return context.config;
  }

  function baseUrl(context) {
    var url = String(settings(context).url || "").trim().replace(/\/+$/, "");
    if (!/^https?:\/\//i.test(url)) {
      throw failure("needs-auth", "Set the Suwayomi address in the connection.");
    }
    return url;
  }

  // List fields arrive as a JSON array, text fields as "a, b".
  function listSetting(context, name) {
    var raw = String(settings(context)[name] || "").trim();
    var parts = null;
    if (raw.charAt(0) === "[") {
      try {
        parts = JSON.parse(raw);
      } catch (error) {
        // Read it as plain text.
      }
    }
    if (!Array.isArray(parts)) parts = raw.split(/[,;\n]/);
    return parts.map(function (part) { return String(part).trim(); }).filter(Boolean);
  }

  async function credentials(context) {
    var config = settings(context);
    if (!config.username || !config.password) return null;
    var password = await host(context, function () { return caye.secret(config.password); });
    return { username: config.username, password: password };
  }

  function basicHeader(login) {
    return "Basic " + caye.encoding.base64.encode(login.username + ":" + login.password);
  }

  function allowed(context) {
    return "version " + VERSION + ", connection: " + (context.connectionId ? "yes" : "none")
      + ", allowed by Caye: " + (context.abilities.join(", ").replace(/:\/\//g, " ") || "nothing");
  }

  async function send(context, request, timeoutMs) {
    var budget = Math.min(timeoutMs || 120000, timeLeft(context) - RESERVE_MS);
    if (budget < 500) throw failure("unavailable", "Suwayomi took too long to answer.");
    request.timeoutMs = Math.floor(budget);
    var started = Date.now();
    try {
      return await host(context, function () { return caye.http(request); });
    } catch (error) {
      if (error && error.code === "permission_denied") {
        // Caye gives this answer for a missing permission, and also for a name its DNS server does not know.
        throw failure("unavailable", "Caye does not let this connection reach Suwayomi. Check the permissions of the connection. If its address is a local name, also clear DNS-over-HTTPS server in Plugins > Settings.");
      }
      var problem = failure("unavailable", "Suwayomi did not answer. Check that it runs and that its address is right (" + messageOf(error) + ").");
      problem.timedOut = Date.now() - started > budget - 250;
      throw problem;
    }
  }

  function graphqlRequest(context, query, variables, authorization) {
    var headers = { "Content-Type": "application/json", Accept: "application/json" };
    if (authorization) headers.Authorization = authorization;
    return {
      url: baseUrl(context) + "/api/graphql",
      method: "POST",
      headers: headers,
      body: JSON.stringify({ query: query, variables: variables || {} }),
    };
  }

  // GraphQL reports a missing login as a normal answer with an "Unauthorized" error.
  function readGraphql(response) {
    if (response.status === 401) return { unauthorized: true };
    var payload = null;
    try {
      payload = JSON.parse(response.body || "");
    } catch (error) {
      // Handled below with the status.
    }
    var errors = (payload && payload.errors) || [];
    if (errors.length > 0) {
      var message = String(errors[0].message || "Unknown error")
        .replace(/^Exception while fetching data \([^)]*\) : /, "")
        .split(/\r?\n/)[0] // The rest is a Java stack trace.
        .replace(/^(?:[\w.]+(?:Exception|Error): )+/, "")
        .trim();
      if (/^unauthorized$/i.test(message)) return { unauthorized: true };
      return { error: message };
    }
    if (response.status < 200 || response.status >= 300 || !payload || !payload.data) {
      return { error: "Suwayomi answered " + response.status + " instead of its API. Check the address." };
    }
    return { data: payload.data };
  }

  // ui_login wants a token from the login mutation; basic_auth wants the password every time.
  async function signIn(context, login) {
    var query =
      "mutation($username: String!, $password: String!) {" +
      " login(input: { username: $username, password: $password }) { accessToken } }";
    var result = readGraphql(await send(context, graphqlRequest(context, query, login, "")));
    var token = result.data && result.data.login && result.data.login.accessToken;
    if (!token) throw failure("needs-auth", "Suwayomi refused this username and password.");
    var authorization = "Bearer " + token;
    await cacheSet(context, "auth", authorization, TOKEN_TTL);
    return authorization;
  }

  // Runs attempt(authorization) and signs in once if Suwayomi refuses it.
  async function withLogin(context, attempt) {
    var login = await credentials(context);
    var authorization = "";
    if (login) authorization = (await cacheGet(context, "auth")) || basicHeader(login);
    var result = await attempt(authorization);
    if (!result.unauthorized) return result;
    if (!login) {
      throw failure("needs-auth", "Suwayomi asks for a login. Add the username and password, and use basic_auth or ui_login.");
    }
    result = await attempt(await signIn(context, login));
    if (result.unauthorized) throw failure("needs-auth", "Suwayomi refused this username and password.");
    return result;
  }

  async function graphql(context, query, variables, timeoutMs) {
    var result = await withLogin(context, async function (authorization) {
      return readGraphql(await send(context, graphqlRequest(context, query, variables, authorization), timeoutMs));
    });
    if (result.error) throw failure("unavailable", result.error.slice(0, 300));
    return result.data;
  }

  // Suwayomi can show its own browser to a person at /api/v1/webview. A check passed there counts for the extension,
  // because it comes from the same address and leaves its cookies in Suwayomi. Caye offers to open HTTPS pages itself.
  function explain(context, error, site) {
    if (!error || error.code !== "unavailable" || !/cloudflare|flaresolverr|captcha|turnstile|webview/i.test(messageOf(error))) return error;
    var page = baseUrl(context) + "/api/v1/webview#" + encodeURIComponent(site || "");
    if (/^https:/i.test(page)) {
      var challenge = failure("challenge", "This site wants to check that you are a person.");
      challenge.url = page;
      return challenge;
    }
    return failure("unavailable", ("This site wants to check that you are a person (" + messageOf(error).slice(0, 120) + "). Open " + page + " and pass the check, then try again.").slice(0, 480));
  }

  // ---- Record IDs ------------------------------------------------------------

  // Suwayomi numbers its titles and chapters, and those numbers start over if its database is
  // reset. The fingerprint of the original address stops an old ID from opening another manga.
  function fingerprint(sourceId, url) {
    return caye.crypto.digest("sha256", sourceId + "|" + url, { output: "hex" }).slice(0, 10);
  }

  function makeId(id, sourceId, url) {
    return id + "-" + fingerprint(sourceId, url);
  }

  // A title has one part per language version, joined by dots. A chapter has a single part.
  function parseIds(ref) {
    return String((ref && ref.nativeId) || "").split(".").map(function (part) {
      var match = /^(\d{1,10})-([0-9a-f]{10})$/.exec(part);
      if (!match) throw failure("unsupported", "This is not a Mihon title or chapter.");
      return { id: Number(match[1]), mark: match[2] };
    });
  }

  function checkId(parsed, sourceId, url) {
    if (fingerprint(sourceId, url) !== parsed.mark) {
      throw failure("unavailable", "Suwayomi's library was reset. Choose this title's source again.");
    }
  }

  // ---- Text matching ---------------------------------------------------------

  function words(text) {
    return caye.unicode
      .fold(caye.unicode.stripDiacritics(caye.unicode.widthFold(String(text || ""))))
      .replace(/['’`]/g, "")
      .split(/[\s!-\/:-@\[-`{-~‐-―。、・「」『』！？：]+/)
      .filter(Boolean);
  }

  // 1 for the same title, less as the titles share fewer words.
  function similarity(wanted, title) {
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

  // ---- Languages and names ---------------------------------------------------

  function isEveryLanguage(lang) {
    return !lang || lang === "all" || lang === "other" || lang === "multi";
  }

  // Position of a language in the person's list, or -1 when they do not read it.
  function languageRank(lang, wanted) {
    var code = String(lang || "").toLowerCase();
    for (var i = 0; i < wanted.length; i++) {
      var item = wanted[i].toLowerCase();
      if (code === item || code.indexOf(item + "-") === 0) return i;
    }
    return -1;
  }

  function sourceLabel(name, langs) {
    var known = langs.filter(function (lang) { return !isEveryLanguage(lang); });
    return name + (known.length > 0 ? " " + known.join("/").toUpperCase() : "");
  }

  function recordName(context, title, label) {
    var name = String(title || "").trim() || "Untitled";
    if (settings(context).hideSource !== "true") name += " [" + label + "]";
    return name.slice(0, 300);
  }

  // ---- Repositories and extensions -------------------------------------------

  // "MangaBall" finds "Manga Ball", and "Mangas Origines" finds "Mangas Origines (unoriginal)".
  function squash(text) {
    return words(text).join("");
  }

  function matchExtensions(entry, extensions, languages) {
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
  async function readyExtensions(context, strict) {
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

  async function chosenGroups(context, query, strict) {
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

  // ---- Search ----------------------------------------------------------------

  async function searchSource(context, source, text, timeoutMs) {
    var key = "search:" + source.id + ":" + text.toLowerCase();
    var cached = await cacheGet(context, key);
    if (cached) return cached;
    var data = await graphql(context, QUERY_SEARCH, { source: source.id, query: text }, timeoutMs);
    var found = data.fetchSourceManga.mangas.map(function (manga) {
      return { id: makeId(manga.id, source.id, manga.url), title: manga.title, url: manga.url };
    });
    await cacheSet(context, key, found, SEARCH_TTL);
    return found;
  }

  async function search(context, query) {
    var text = String((query && query.q) || "").trim();
    if (!text) return { items: [], nextCursor: "", state: "complete" };
    var limit = Math.max(1, Math.min(200, Number(query.limit) || 25));
    // The search Caye sends to test a connection.
    var strict = text === "test" && query.limit === 1;

    var groups = await chosenGroups(context, query, strict);
    var jobs = [];
    groups.forEach(function (group, rank) {
      group.sources.forEach(function (source, order) {
        jobs.push({ group: group, rank: rank, source: source, order: order });
      });
    });
    jobs = jobs.slice(0, MAX_SOURCES);

    var wanted = words(text);
    var titles = {};
    var problems = [];
    var blocked = null;

    function add(job, manga, position) {
      var key = job.rank + "|" + manga.url;
      var score = similarity(wanted, manga.title);
      var title = titles[key];
      if (!title) {
        title = titles[key] = { score: -1, rank: job.rank, position: position, group: job.group, versions: [] };
      }
      if (score > title.score) {
        title.score = score;
        title.name = manga.title;
      }
      title.position = Math.min(title.position, position);
      title.versions.push({ order: job.order, id: manga.id, lang: job.source.lang });
    }

    // Returns the sources that ran out of time.
    async function ask(waiting, timeoutMs) {
      var late = [];
      var next = 0;
      async function worker() {
        while (next < waiting.length) {
          var job = waiting[next];
          next += 1;
          try {
            if (timeLeft(context) < RESERVE_MS + 1000) throw failure("unavailable", "Not enough time left.");
            job.started = true;
            var found = await searchSource(context, job.source, text, timeoutMs);
            answered += 1;
            job.done = true;
            for (var i = 0; i < found.length; i++) add(job, found[i], i);
          } catch (error) {
            if (error && error.code === "needs-auth") throw error;
            job.done = !(error && error.timedOut);
            if (!job.done) late.push(job);
            problems.push(sourceLabel(job.group.name, [job.source.lang]) + ": " + messageOf(error));
            blocked = blocked || explain(context, error, job.source.homeUrl);
          }
        }
      }
      var workers = [];
      for (var i = 0; i < Math.min(SEARCHES_AT_ONCE, waiting.length); i++) workers.push(worker());
      await Promise.all(workers);
      return late;
    }

    var answered = 0;
    if (timeLeft(context) < RESERVE_MS + 1000) throw failure("unavailable", "Caye is busy. Try again in a moment.");
    // A site that is down would hold back every search, and the searches after it would run out of time.
    var slow = (await cacheGet(context, "slow")) || {};
    var awake = strict ? jobs : jobs.filter(function (job) { return !(slow[job.source.id] > Date.now()); });
    if (awake.length === 0) awake = jobs;
    var all = ask(awake, SEARCH_TIMEOUT_MS);
    all.catch(function () {}); // Nobody may be waiting any more when it ends.
    var late = await Promise.race([all, caye.sleep(SEARCH_PATIENCE_MS).then(function () { return answered > 0 && !strict ? [] : all; })]);
    if (answered === 0 && late.length > 0 && timeLeft(context) > RESERVE_MS + 3000) {
      // Suwayomi loads an extension on its first use, which can take longer than a search.
      await note("No source answered in time, asking again: " + late.length);
      problems = [];
      await ask(late.slice(0, SEARCHES_AT_ONCE));
    }
    var asleep = jobs.filter(function (job) { return job.started && !job.done; });
    if (answered > 0 && asleep.length > 0) {
      asleep.forEach(function (job) { slow[job.source.id] = Date.now() + SLOW_TTL * 1000; });
      await cacheSet(context, "slow", slow, SLOW_TTL);
      await note("Left out for " + SLOW_TTL / 60 + " minutes, too slow: " + asleep.map(function (job) { return sourceLabel(job.group.name, [job.source.lang]); }).join(", "));
    }
    var incomplete = jobs.some(function (job) { return !job.done; });

    if (problems.length > 0) {
      console.warn(("Mihon sources that failed: " + problems.join(" | ")).slice(0, 900));
      if (answered === 0) {
        if (blocked && blocked.message.indexOf("check that you are a person") !== -1) throw blocked;
        throw failure("unavailable", ("No Mihon source answered. " + problems[0]).slice(0, 400));
      }
    }

    var exact = {};
    Object.keys(titles).forEach(function (key) {
      if (titles[key].score === 1) exact[titles[key].rank] = true;
    });
    var items = Object.keys(titles)
      .map(function (key) { return titles[key]; })
      // Sites pad their results with other titles. Kept without an exact match: it may be a translated name.
      .filter(function (title) {
        var has = words(title.name);
        return !exact[title.rank] || wanted.every(function (word) { return has.indexOf(word) !== -1; });
      })
      .sort(function (a, b) { return b.score - a.score || a.rank - b.rank || a.position - b.position; })
      .slice(0, limit)
      .map(function (title) {
        var versions = title.versions.sort(function (a, b) { return a.order - b.order; });
        var langs = versions.map(function (version) { return version.lang; });
        return {
          ref: {
            providerId: PROVIDER_ID,
            type: "manga",
            nativeId: versions.map(function (version) { return version.id; }).join("."),
          },
          name: recordName(context, title.name, sourceLabel(title.group.name, langs)),
        };
      });
    if (!strict) {
      await rememberConnection(context);
      await cacheSet(context, "found:" + text.toLowerCase(), items.map(function (item) { return { id: item.ref.nativeId, name: item.name }; }), SEARCH_TTL);
    }
    return { items: items, nextCursor: "", state: problems.length > 0 || incomplete ? "partial" : "complete" };
  }

  // ---- Title and chapters ----------------------------------------------------

  function browserNeed(pkgName) {
    var name = String(pkgName || "").replace(/^eu\.kanade\.tachiyomi\.extension\./, "");
    return NEED_BROWSER.indexOf(name) !== -1 ? "always" : MAY_NEED_BROWSER.indexOf(name) !== -1 ? "sometimes" : "";
  }

  function isBlocked(source, suwayomi) {
    return !!suwayomi && suwayomi.kcefEnabled === false && !!source && !!source.extension && browserNeed(source.extension.pkgName) === "always";
  }

  async function loadManga(context, part) {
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

  function langOf(manga) {
    return (manga.source && manga.source.lang) || "";
  }

  async function read(context, ref) {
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
  async function list(context, ref) {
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
  async function chapterList(context, ref) {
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

  // ---- Pages -----------------------------------------------------------------

  async function loadPages(context, ref) {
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

  async function find(context, ref) {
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

  async function resolve(context, input) {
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

  // ---- Pages shown in Caye (assets/panel.mjs) -------------------------------

  async function requireAdmin() {
    var me = await caye.request("getMe");
    if (me.role !== "owner" && me.role !== "administrator") {
      throw failure("unsupported", "Only administrators can change these settings.");
    }
  }

  // The pages cannot reach Suwayomi, so images travel inside the answer. Returns "" without a usable image.
  async function picture(context, path) {
    if (typeof path !== "string" || path.charAt(0) !== "/") return "";
    try {
      var response = await withLogin(context, async function (authorization) {
        var answer = await send(context, {
          url: baseUrl(context) + path,
          mode: "base64",
          headers: authorization ? { Authorization: authorization } : {},
        }, SEARCH_TIMEOUT_MS);
        return answer.status === 401 ? { unauthorized: true } : answer;
      });
      var type = String((response.headers && response.headers["content-type"]) || "").split(";")[0].trim();
      if (response.status !== 200 || !/^image\/(jpg|jpeg|png|webp|gif|avif)$/i.test(type)) return "";
      return "data:" + type.replace("image/jpg", "image/jpeg") + ";base64," + response.bodyBase64;
    } catch (error) {
      if (error && error.code === "needs-auth") throw error;
      return "";
    }
  }

  // Width and height from the first bytes of a JPEG, PNG or WebP image, or null.
  function imageSize(base64) {
    var data = atob(base64.slice(0, 400000));
    function byte(at) { return data.charCodeAt(at) || 0; }
    function big(at) { return byte(at) * 256 + byte(at + 1); }
    function little(at) { return byte(at) + byte(at + 1) * 256; }
    if (data.slice(1, 4) === "PNG") return { width: big(18), height: big(22) };
    if (data.slice(0, 4) === "RIFF") {
      var kind = data.slice(12, 16);
      if (kind === "VP8X") return { width: little(24) + 1, height: little(27) + 1 };
      if (kind === "VP8 ") return { width: little(26) % 16384, height: little(28) % 16384 };
      return { width: (little(21) % 16384) + 1, height: ((little(22) >> 6) + (byte(24) % 16) * 1024) + 1 };
    }
    if (byte(0) !== 255 || byte(1) !== 216) return null;
    for (var at = 2; at < data.length; at += 2 + big(at + 2)) {
      var marker = byte(at + 1);
      if (marker >= 192 && marker <= 207 && marker !== 196 && marker !== 200 && marker !== 204) {
        return { width: big(at + 7), height: big(at + 5) };
      }
    }
    return null;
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

  function field(input, name) {
    var object = (input && input.input && input.input.kind === "object" && input.input.object) || {};
    return object[name] && object[name].kind === "text" ? object[name].text : "";
  }

  function reply(value) {
    return { value: { kind: "text", text: JSON.stringify(value) } };
  }

  // Failures are part of the answer, so that the page can show the real message.
  async function panel(context, input) {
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

  // Caye starts the actions of a page without a connection, and only a connection may reach Suwayomi. This action
  // needs none: it starts the real one with the connection the page names, or else with the last one searched.
  async function relay(context, input) {
    try {
      var connectionId = field(input, "connectionId");
      if (!connectionId) connectionId = (await caye.records.get({ key: "connection", scope: "server" })).value.text;
      var result = await caye.request("runAction", {
        path: { actionId: PANEL_ACTION },
        body: { targetIds: [], connectionId: connectionId, input: input.input },
      });
      return { value: result.value };
    } catch (error) {
      await note("Page " + field(input, "op") + " could not start: [" + ((error && error.code) || "error") + "] " + messageOf(error));
      return reply({ error: messageOf(error) });
    }
  }

  async function rememberConnection(context) {
    if (!context.connectionId || (await cacheGet(context, "connection")) === context.connectionId) return;
    try {
      await caye.records.set({ key: "connection", scope: "server", value: { kind: "text", text: context.connectionId } });
      await cacheSet(context, "connection", context.connectionId, SETUP_TTL);
    } catch (error) {
      await note("Could not remember the connection: " + messageOf(error)); // Only covers and chapters need it.
    }
  }

  // Every failure also goes to the plugin's logs, since Caye may show the person a shorter message.
  function ready(method) {
    return async function (context, input) {
      var started = Date.now();
      try {
        return await method(await withSettings(context), input);
      } catch (error) {
        await note(method.name + " failed after " + (Date.now() - started) + " ms: [" + ((error && error.code) || "error") + "] " + messageOf(error));
        throw error;
      }
    };
  }

  caye.register(PROVIDER_ID, {
    source: { search: ready(search), read: ready(read), list: ready(chapterList), find: ready(find), resolve: ready(resolve) },
    action: { run: panel },
  });
  caye.register(RELAY_ID, { action: { run: relay } });
})();
