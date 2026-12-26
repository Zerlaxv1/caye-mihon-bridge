// What this plugin adds to Caye's pages: the settings on the connection page, drawn with Caye's own components
// (host.ui), and the covers and chapters in Caye's window for choosing the title of a source.
// Written without JSX so that the plugin needs no build step.

const PLUGIN = "zerlaxv1.mihon-bridge"

// Only the layout Caye has no component for.
export const styles = `
.mihon-stack { display: flex; flex-direction: column; gap: 20px; min-width: 0; }
.mihon-tools { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.mihon-tools > [data-grow] { flex: 1 1 220px; min-width: 0; }
.mihon-settings { padding-inline-end: 12px; }
.mihon-header { position: sticky; top: 0; z-index: 20; padding-bottom: 12px; background: var(--card); }
.mihon-footer { position: sticky; bottom: 0; z-index: 20; padding: 12px 0; background: var(--card); }
.mihon-off > :is([data-slot="item-media"], [data-slot="item-content"]) { opacity: .55; }
.mihon-logo { display: grid; place-items: center; width: 40px; height: 40px; flex: none; overflow: hidden; border-radius: 10px; background: var(--muted); color: var(--muted-foreground); }
.mihon-logo img, .mihon-cover img { display: block; width: 100%; height: 100%; object-fit: cover; }
.mihon-cover { width: 48px; aspect-ratio: 2 / 3; flex: none; overflow: hidden; border-radius: 6px; background: var(--muted); }
@media (min-width: 640px) { [data-slot="title-match-dialog"]:has(.mihon-cover) { max-width: min(calc(100% - 2rem), 620px); } }
`

// ---- Asking backend.js ------------------------------------------------------

const text = (value) => ({ kind: "text", text: value })

// Runs one operation of backend.js, through the action that brings the connection along.
async function ask(bridge, op, data = {}, connectionId = "") {
  const fields = { op: text(op), data: text(JSON.stringify(data)), ...(connectionId && { connectionId: text(connectionId) }) }
  const start = () => bridge.action(PLUGIN + ":relay-panel", { kind: "object", object: fields })
  // Caye refuses a call when every place is taken. The call never started, so it is safe to ask again.
  const again = async (error) => {
    if (!/capacity/i.test(error?.message ?? "")) throw error
    await new Promise((done) => setTimeout(done, 1500))
    return start()
  }
  const result = await start().catch(again).catch(again)
  if (result?.value?.kind !== "text") throw new Error("Caye did not return an answer.")
  const answer = JSON.parse(result.value.text)
  if (answer.error) throw new Error(answer.error)
  return answer
}

// ---- Helpers ----------------------------------------------------------------

const languages = new Intl.DisplayNames(["en"], { type: "language" })
function languageName(code) {
  if (!code || code === "all" || code === "other" || code === "multi") return "Many languages"
  try { return languages.of(code) } catch { return code }
}
const speaks = (lang, code) => lang === code || lang.startsWith(code + "-")
const plain = (value) => value.toLowerCase().normalize("NFD").replace(/[^\p{L}\p{N}]/gu, "")
const plural = (count, word) => count.toLocaleString("en") + " " + word + (count === 1 ? "" : "s")
const range = (entry) => entry.first === undefined ? "extras" : entry.first === entry.last ? String(entry.first) : entry.first + "–" + entry.last
const summary = (more) => more.chapters ? [plural(more.chapters, "chapter"), ...more.languages.map((entry) => languageName(entry.lang) + " " + range(entry))].join(" · ") : "No chapter"
const moved = (list, from, to) => {
  const next = [...list]
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}

// Background work goes one call at a time: Caye runs few calls at once for all plugins together.
let last = Promise.resolve()
const inTurn = (job) => (last = last.then(job, job))

// Asks for the covers and chapters of these titles, a few per call, and shows each one as it comes. Those of slow
// sites come back with only their cover at first, and are asked again at the end. Failures are not kept.
async function loadTitles(bridge, ids, still, show) {
  const late = []
  async function load(list, patient) {
    for (let at = 0; at < list.length && still(); at += 4) {
      const group = list.slice(at, at + 4)
      await inTurn(async () => {
        if (!still()) return
        let found = {}
        let problem = "No answer."
        try {
          found = (await ask(bridge, "titles", { ids: group, patient })).titles
        } catch (error) {
          problem = error.message
        }
        for (const id of group) {
          const details = found[id] ?? { problem, languages: [], chapters: 0 }
          if (details.pending) late.push(id)
          else if (!details.problem) titles.set(id, details)
          show(id, details)
        }
      })
    }
  }
  for (const id of ids) if (titles.has(id)) show(id, titles.get(id))
  await load(ids.filter((id) => !titles.has(id)), false)
  await load(late.splice(0), true)
}

const icons = new Map()
const titles = new Map() // Covers and chapters already asked for, by the ID of the title.

export default function surface(host) {
  return host.page ? completeWindow(host) : settingsPage(host)
}

function settingsPage({ React, ui, bridge }) {
  const h = React.createElement
  const { useEffect, useMemo, useState } = React

  function Remove({ label, onClick }) {
    return h(ui.Button, { variant: "ghost", size: "sm", "aria-label": "Remove " + label, onClick }, "Remove")
  }

  function Choice({ label, value, items, onChange, placeholder }) {
    return h(ui.Select, { value, items, onValueChange: onChange },
      h(ui.SelectTrigger, { "aria-label": label }, h(ui.SelectValue, { placeholder })),
      h(ui.SelectContent, null, items.map((item) => h(ui.SelectItem, { key: item.value, value: item.value }, item.label))))
  }

  // ---- Settings, on the connection page -------------------------------------

  function Settings({ connectionId }) {
    const call = (op, input) => ask(bridge, op, input, connectionId)
    const [data, setData] = useState(null)
    const [draft, setDraft] = useState(null)
    const [saved, setSaved] = useState("")
    const [failure, setFailure] = useState("")
    const [busy, setBusy] = useState("Loading the extensions…")
    const [status, setStatus] = useState(null)

    function accept(answer) {
      const next = {
        repos: answer.repos.map((repo) => repo.url),
        extensions: [...answer.chosen, ...answer.unknown],
        languages: answer.languages,
        adult: answer.adult,
        hideSource: answer.hideSource,
        flaresolverr: answer.flaresolverr,
      }
      // "off" says how much an extension misses the browser of Suwayomi while that is turned off.
      const extensions = answer.extensions.map((extension) => ({ ...extension, off: answer.browser ? "" : extension.browser }))
      setData({ ...answer, extensions, byId: new Map(extensions.map((extension) => [extension.id, extension])) })
      setDraft(next)
      setSaved(JSON.stringify(next))
      return next
    }

    async function load() {
      setFailure("")
      setBusy("Loading the extensions…")
      try {
        const answer = await call("settings", { refresh: true })
        accept(answer)
        setStatus(answer.problem ? { tone: "warning", message: answer.problem } : null)
      } catch (error) {
        setFailure(error.message)
      }
      setBusy("")
    }
    useEffect(() => { load() }, [connectionId])

    async function apply(message, op, input, done) {
      setBusy(message)
      setStatus(null)
      try {
        const answer = await call(op, input)
        const next = accept(answer)
        setStatus(answer.problem ? { tone: "failure", message: answer.problem } : { tone: "success", message: done(next) })
      } catch (error) {
        setStatus({ tone: "failure", message: error.message })
      }
      setBusy("")
    }

    if (!data) {
      return h(ui.ListState, { status: failure ? "failed" : "loading", rows: 4, loadingLabel: busy, failure, retryLabel: "Try again", onRetry: load })
    }

    const change = (edit) => { setStatus(null); setDraft({ ...draft, ...edit }) }
    const dirty = JSON.stringify(draft) !== saved
    const failed = status?.tone === "failure"
    const save = () => apply("Saving and installing…", "save",
      { ...draft, removed: data.repos.map((repo) => repo.url).filter((url) => !draft.repos.includes(url)) },
      (next) => next.extensions.length ? "Saved. " + plural(next.extensions.length, "extension") + " ready." : "Saved.")
    const view = { data, draft, change, call, apply, busy }

    return h("div", { className: "mihon-stack mihon-settings" },
      h(ui.Tabs, { defaultValue: "extensions" },
        h("div", { className: "mihon-header" }, h(ui.TabsList, null, Object.entries(TABS).map(([id, [label]]) => h(ui.TabsTrigger, { key: id, value: id }, label)))),
        Object.entries(TABS).map(([id, [, Tab]]) => h(ui.TabsContent, { key: id, value: id, className: "mihon-stack" }, h(Tab, view)))),
      h("div", { className: "mihon-tools mihon-footer" },
        h("div", { "data-grow": "", role: "status" },
          busy ? h(ui.StatusText, { tone: "busy" }, busy)
            : status ? h(ui.StatusText, { tone: status.tone, wrap: true }, status.message)
              : dirty ? h(ui.StatusText, null, "You have unsaved changes.") : null),
        dirty && !busy ? h(ui.Button, { variant: "ghost", onClick: () => { setStatus(null); setDraft(JSON.parse(saved)) } }, "Discard") : null,
        h(ui.Button, { disabled: Boolean(busy) || (!dirty && !failed), onClick: save }, failed && !dirty ? "Try again" : "Save")))
  }

  // Icons come through the plugin, so only those in view are asked for.
  function useIcons(call, wanted) {
    const [, refresh] = useState(0)
    const key = wanted.filter(Boolean).join()
    useEffect(() => {
      let open = true
      const missing = [...new Set(key ? key.split(",") : [])].filter((name) => !icons.has(name))
      for (let at = 0; at < missing.length; at += 12) {
        inTurn(async () => {
          const group = missing.slice(at, at + 12).filter((name) => !icons.has(name))
          if (!open || !group.length) return
          const answer = await call("icons", { icons: group }).catch(() => ({ icons: {} }))
          for (const name of group) icons.set(name, answer.icons[name] ?? "")
          if (open) refresh((count) => count + 1)
        })
      }
      return () => { open = false }
    }, [key])
  }

  function Logo({ extension }) {
    const source = icons.get(extension.icon)
    return h("div", { className: "mihon-logo", "aria-hidden": true }, source ? h("img", { src: source, alt: "" }) : extension.name.slice(0, 1).toUpperCase())
  }

  function Name({ extension }) {
    return h(React.Fragment, null, extension.name,
      extension.adult ? h(ui.Badge, { variant: "outline" }, "18+") : null,
      extension.off ? h(ui.Badge, { variant: extension.off === "always" ? "warning" : "outline" }, extension.off === "always" ? "Needs a browser" : "May need a browser") : null,
      extension.gone ? h(ui.Badge, { variant: "warning" }, "No longer offered") : null,
      extension.update ? h(ui.Badge, { variant: "secondary" }, "Update") : null)
  }

  const describe = (extension) => languageName(extension.lang) + (extension.version ? " · " + extension.version : "")

  function Extensions({ data, draft, change, call, apply, busy }) {
    const [search, setSearch] = useState("")
    const [language, setLanguage] = useState("mine")
    const [adults, setAdults] = useState(draft.adult)
    const [shown, setShown] = useState(20)

    const found = useMemo(() => {
      const wanted = plain(search)
      // The first language, then the extensions that cover many, then the other languages.
      const rank = (extension) => languageName(extension.lang) === "Many languages" ? 0.5 : draft.languages.findIndex((code) => speaks(extension.lang, code))
      const mine = language === "mine" && draft.languages.length > 0
      const list = data.extensions.filter((extension) =>
        (adults || !extension.adult) && !extension.gone && !draft.extensions.includes(extension.id)
        && (!wanted || plain(extension.name).includes(wanted))
        && (language === "any" || (language === "mine" ? !mine || rank(extension) >= 0 : extension.lang === language)))
      return mine ? list.sort((a, b) => rank(a) - rank(b)) : list
    }, [data, draft, search, language, adults])

    const chosen = draft.extensions.map((id) => data.byId.get(id) ?? { id, name: id, missing: true })
    const listed = found.slice(0, shown)
    const updates = data.extensions.filter((extension) => extension.update).map((extension) => extension.id)
    useIcons(call, [...chosen, ...listed].map((extension) => extension.icon))

    const blocked = chosen.filter((extension) => extension.off === "always").map((extension) => extension.name)
    const dimmed = (extension) => extension.off === "always" ? "mihon-off" : undefined

    return h(React.Fragment, null,
      blocked.length ? h(ui.Alert, { variant: "warning" },
        h(ui.AlertTitle, null, blocked.join(", ") + " can't open any chapter"),
        h(ui.AlertDescription, null, "This needs the built-in browser of Suwayomi, which is off. Set KCEF_ENABLED to true for Suwayomi and restart it, or remove " + (blocked.length > 1 ? "these extensions." : "this extension."))) : null,
      h(ui.ResourceList, {
        title: "In use",
        description: chosen.length ? "Drag to put your favourites first in the results." : null,
        action: updates.length ? h(ui.Button, { variant: "secondary", size: "sm", disabled: Boolean(busy), onClick: () => apply("Updating…", "update", { ids: updates }, () => "Up to date.") }, "Update " + updates.length) : null,
        empty: "Nothing chosen, so every installed extension is used.",
      }, chosen.length ? h(ui.ReorderList, {
        variant: "flush",
        items: chosen,
        getId: (extension) => extension.id,
        handleLabel: (extension) => "Move " + extension.name,
        onMove: (from, to) => change({ extensions: moved(draft.extensions, from, to) }),
        renderItem: (extension) => h(ui.ResourceRow, {
          className: dimmed(extension),
          lead: h(Logo, { extension }),
          title: h(Name, { extension }),
          detail: extension.missing ? "Not in your repositories" : describe(extension),
          facts: extension.missing || extension.installed ? null : "Installs when you save",
          actions: h(Remove, { label: extension.name, onClick: () => change({ extensions: draft.extensions.filter((id) => id !== extension.id) }) }),
        }),
      }) : null),

      h("h2", { className: "text-heading text-foreground", style: { marginBottom: -8 } }, "Add extensions"),
      h("div", { className: "mihon-tools" },
        h("div", { "data-grow": "" }, h(ui.Input, { type: "search", value: search, placeholder: "Search " + plural(data.extensions.length, "extension"), "aria-label": "Search extensions", onChange: (event) => { setSearch(event.target.value); setShown(20) } })),
        h(Choice, { label: "Language of the extensions", value: language, onChange: (value) => { setLanguage(value); setShown(20) },
          items: [{ value: "mine", label: "My languages" }, { value: "any", label: "Any language" }, ...offered(data)] }),
        h(ui.Label, null, h(ui.Checkbox, { checked: adults, onCheckedChange: (value) => { setAdults(value === true); setShown(20) } }), "18+")),
      h(ui.ResourceList, { empty: data.extensions.length ? "No extension matches." : "Add a repository first, then save." },
        listed.map((extension) => h(ui.ResourceRow, {
          key: extension.id,
          className: dimmed(extension),
          lead: h(Logo, { extension }),
          title: h(Name, { extension }),
          detail: describe(extension),
          facts: extension.installed ? "Installed" : null,
          actions: h(ui.Button, { variant: "secondary", size: "sm", disabled: extension.off === "always", "aria-label": "Use " + extension.name, onClick: () => change({ extensions: [...draft.extensions, extension.id] }) }, "Use"),
        }))),
      found.length > shown ? h(ui.Button, { variant: "ghost", onClick: () => setShown(shown + 40) }, "Show more (" + (found.length - shown).toLocaleString("en") + ")") : null)
  }

  const offered = (data) => [...new Set(data.extensions.map((extension) => extension.lang))]
    .filter((code) => languageName(code) !== "Many languages")
    .map((code) => ({ value: code, label: languageName(code) }))
    .sort((a, b) => a.label.localeCompare(b.label))

  function Languages({ data, draft, change }) {
    const codes = draft.languages
    return h(React.Fragment, null,
      h(ui.ResourceList, {
        title: "Languages",
        description: codes.length ? "Only these are searched. Drag the one you prefer to the top." : null,
        empty: "Every language is searched.",
      }, codes.length ? h(ui.ReorderList, {
        variant: "flush",
        items: codes.map((id) => ({ id, name: languageName(id) })),
        getId: (language) => language.id,
        handleLabel: (language) => "Move " + language.name,
        onMove: (from, to) => change({ languages: moved(codes, from, to) }),
        renderItem: (language) => h(ui.ResourceRow, {
          title: language.name,
          actions: h(Remove, { label: language.name, onClick: () => change({ languages: codes.filter((code) => code !== language.id) }) }),
        }),
      }) : null),
      h("div", { className: "mihon-tools" },
        h(Choice, { label: "Add a language", value: null, placeholder: "Add a language", items: offered(data).filter((item) => !codes.includes(item.value)), onChange: (code) => code && change({ languages: [...codes, code] }) })))
  }

  function Repositories({ data, draft, change }) {
    const [url, setUrl] = useState("")
    const address = url.trim()
    const valid = /^https?:\/\/\S+$/i.test(address) && !draft.repos.includes(address)
    return h(React.Fragment, null,
      h(ui.ResourceList, { title: "Repositories", description: "The same addresses as in Mihon. They end in index.pb, repo.json or index.min.json.", empty: "No repository yet." },
        draft.repos.map((repo) => h(ui.ResourceRow, {
          key: repo,
          title: data.repos.find((known) => known.url === repo)?.name || "New repository",
          detail: repo,
          actions: h(Remove, { label: repo, onClick: () => change({ repos: draft.repos.filter((other) => other !== repo) }) }),
        }))),
      h("form", { className: "mihon-tools", onSubmit: (event) => { event.preventDefault(); if (valid) { change({ repos: [...draft.repos, address] }); setUrl("") } } },
        h("div", { "data-grow": "" }, h(ui.Input, { type: "url", value: url, placeholder: "https://…/index.pb", "aria-label": "Repository address", onChange: (event) => setUrl(event.target.value) })),
        h(ui.Button, { type: "submit", variant: "secondary", disabled: !valid }, "Add")))
  }

  function Options({ draft, change }) {
    const toggle = (name, label, description) => h(ui.SettingsRow, {
      label, description, inline: true,
      control: h(ui.Switch, { checked: draft[name], "aria-label": label, onCheckedChange: (value) => change({ [name]: value }) }),
    })
    return h(ui.SettingsSection, { title: "Options" },
      toggle("adult", "Always search 18+ extensions", "When off, only people who allow adult content in Caye get results from them."),
      toggle("hideSource", "Hide the site after each title", "Caye's own search window normally shows it, such as Black Lagoon [MangaDex FR/EN]."),
      h(ui.SettingsRow, {
        label: "FlareSolverr address", stacked: true,
        description: "Optional, as seen from Suwayomi. Helps with sites behind Cloudflare. Empty turns it off.",
        control: h(ui.Input, { type: "url", value: draft.flaresolverr, placeholder: "http://flaresolverr:8191", "aria-label": "FlareSolverr address", onChange: (event) => change({ flaresolverr: event.target.value.trim() }) }),
      }))
  }

  const TABS = { extensions: ["Extensions", Extensions], languages: ["Languages", Languages], repositories: ["Repositories", Repositories], options: ["Options", Options] }

  return function MihonBridge({ context }) {
    // Caye may offer this section on every connection. It only belongs on this plugin's own.
    return context?.providerId?.startsWith(PLUGIN + ":") === false ? null : h(Settings, { connectionId: context?.connectionId })
  }
}

// ---- Caye's window for choosing the title of a source --------------------------

// That window only shows names. This adds the cover, the site and the chapters to its rows, and nothing else: Caye
// still draws the list and saves the choice. When Caye changes the window, it simply stays as Caye made it.
const WINDOW = '[data-slot="title-match-dialog"]'
const ROW = 'button[data-slot="item"]'

function completeWindow({ bridge, page }) {
  const rows = new Map()
  let timer = 0

  function dress(row) {
    const dialog = row.closest(WINDOW)
    const title = row.querySelector('[data-slot="item-title"]')
    const content = row.querySelector('[data-slot="item-content"]')
    if (!title?.firstChild || !content || !dialog.querySelector('[data-slot="dialog-title"], [data-slot="sheet-title"]')?.textContent.includes("Mihon bridge")) return

    // Caye has no place for the site, so it comes at the end of the name. Here it gets its own line.
    const full = title.textContent
    const [, name, label] = /^(.*?)(?: \[([^\]]*)\])?$/s.exec(full)
    const cover = make("div", "mihon-cover skeleton")
    const site = make("p", "text-left text-sm font-normal", label ?? "")
    const line = make("p", "line-clamp-2 text-left text-sm font-normal text-muted-foreground", "Counting chapters…")
    title.firstChild.nodeValue = name
    row.prepend(cover)
    content.append(site, line)
    const entry = { full, cover, site, line, id: "" }
    const choose = () => entry.id && adviseOn(entry.id)
    row.addEventListener("click", choose)
    rows.set(row, entry)
    timer ||= setTimeout(() => fill(dialog).catch((error) => console.warn("Mihon bridge:", error)), 30)

    return () => {
      rows.delete(row)
      row.removeEventListener("click", choose)
      for (const node of [cover, site, line]) node.remove()
      if (title.firstChild?.nodeValue === name) title.firstChild.nodeValue = full
      row.style.opacity = ""
    }
  }

  async function fill(dialog) {
    timer = 0
    const { items } = await ask(bridge, "find", { q: dialog.querySelector("input")?.value ?? "" })
    // The rows only carry names. Titles with the same name are in the same order in both lists.
    const byId = new Map()
    for (const row of dialog.querySelectorAll(ROW)) {
      const entry = rows.get(row)
      const at = entry ? items.findIndex((item) => item.name === entry.full) : -1
      if (at < 0) continue
      const [{ id }] = items.splice(at, 1)
      if (entry.id !== id) byId.set(id, { row, entry })
      entry.id = id
    }
    await loadTitles(bridge, [...byId.keys()], () => dialog.isConnected && [...byId.values()].some(({ row, entry }) => rows.get(row) === entry), (id, more) => {
      const { row, entry } = byId.get(id)
      if (more.cover || !more.pending) entry.cover.classList.remove("skeleton")
      if (more.cover && !entry.cover.firstChild) entry.cover.append(Object.assign(new Image(), { src: more.cover, alt: "" }))
      entry.site.textContent ||= more.site ?? ""
      if (more.pending) return
      entry.line.textContent = more.blocked ? "Can't be opened: Suwayomi's browser is off" : more.problem || summary(more)
      if (more.blocked || (!more.problem && !more.chapters)) row.style.opacity = "0.55"
    })
  }

  // Some sites join several pages into long images, which Caye shows tiny until the layout is changed.
  async function adviseOn(id) {
    const { strips } = await ask(bridge, "format", { id }).catch(() => ({}))
    if (strips) bridge.toast({ title: "Long images on this site", message: "In the reader, open Reading settings, then pick Continuous scroll and Fit width. Caye remembers it for this manga.", tone: "info" })
  }

  return page.watch(WINDOW + " " + ROW, dress)
}

function make(tag, className, content = "") {
  const node = document.createElement(tag)
  node.className = className
  node.textContent = content
  return node
}
