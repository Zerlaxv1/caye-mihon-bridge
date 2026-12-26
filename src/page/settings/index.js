// The settings page, shown on the page of the connection and drawn with Caye's own components.
import { ask } from "../ask.js"
import { plural } from "../format.js"
import { bridge, h, React, ui } from "../host.js"
import { Extensions } from "./extensions.js"
import { Languages } from "./languages.js"
import { Options } from "./options.js"
import { Repositories } from "./repositories.js"

const TABS = { extensions: ["Extensions", Extensions], languages: ["Languages", Languages], repositories: ["Repositories", Repositories], options: ["Options", Options] }

export function Settings({ connectionId }) {
  const call = (op, input) => ask(bridge, op, input, connectionId)
  const [data, setData] = React.useState(null)
  const [draft, setDraft] = React.useState(null)
  const [saved, setSaved] = React.useState("")
  const [failure, setFailure] = React.useState("")
  const [busy, setBusy] = React.useState("Loading the extensions…")
  const [status, setStatus] = React.useState(null)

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
  React.useEffect(() => { load() }, [connectionId])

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
