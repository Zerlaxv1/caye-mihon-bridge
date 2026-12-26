// Caye's window for choosing the title of a source only shows names. This adds the cover, the site and the chapters
// to its rows, and nothing else: Caye still draws the list and saves the choice. When Caye changes the window, it
// simply stays as Caye made it.
import { ask } from "./ask.js"
import { summary } from "./format.js"
import { loadTitles } from "./load-titles.js"

const WINDOW = '[data-slot="title-match-dialog"]'

const ROW = 'button[data-slot="item"]'

export function completeWindow({ bridge, page }) {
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
