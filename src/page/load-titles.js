// Covers and chapters of search results.
import { ask, inTurn } from "./ask.js"

const titles = new Map() // Covers and chapters already asked for, by the ID of the title.

// Asks for the covers and chapters of these titles, a few per call, and shows each one as it comes. Those of slow
// sites come back with only their cover at first, and are asked again at the end. Failures are not kept.
export async function loadTitles(bridge, ids, still, show) {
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
