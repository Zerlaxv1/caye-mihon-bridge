// Turning data into words.
export const languages = new Intl.DisplayNames(["en"], { type: "language" })

export function languageName(code) {
  if (!code || code === "all" || code === "other" || code === "multi") return "Many languages"
  try { return languages.of(code) } catch { return code }
}

export const speaks = (lang, code) => lang === code || lang.startsWith(code + "-")

export const plain = (value) => value.toLowerCase().normalize("NFD").replace(/[^\p{L}\p{N}]/gu, "")

export const plural = (count, word) => count.toLocaleString("en") + " " + word + (count === 1 ? "" : "s")

const range = (entry) => entry.first === undefined ? "extras" : entry.first === entry.last ? String(entry.first) : entry.first + "–" + entry.last

export const summary = (more) => more.chapters ? [plural(more.chapters, "chapter"), ...more.languages.map((entry) => languageName(entry.lang) + " " + range(entry))].join(" · ") : "No chapter"

export const moved = (list, from, to) => {
  const next = [...list]
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}
