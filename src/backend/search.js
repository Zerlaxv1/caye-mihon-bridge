// Searching a title on every site.
import { rememberConnection } from "./actions.js"
import { MAX_SOURCES, PROVIDER_ID, RESERVE_MS, SEARCH_PATIENCE_MS, SEARCH_TIMEOUT_MS, SEARCH_TTL, SEARCHES_AT_ONCE, SLOW_TTL } from "./constants.js"
import { chosenGroups } from "./extensions.js"
import { makeId } from "./ids.js"
import { recordName, similarity, sourceLabel, words } from "./names.js"
import { QUERY_SEARCH } from "./queries.js"
import { cacheGet, cacheSet, failure, messageOf, note, timeLeft } from "./runtime.js"
import { explain, graphql } from "./suwayomi.js"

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

export async function search(context, query) {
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
