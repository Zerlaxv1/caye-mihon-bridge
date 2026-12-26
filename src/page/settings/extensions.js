// The Extensions tab.
import { languageName, moved, plain, plural, speaks } from "../format.js"
import { h, React, ui } from "../host.js"
import { Choice, describe, Logo, Name, offered, Remove, useIcons } from "./parts.js"

export function Extensions({ data, draft, change, call, apply, busy }) {
  const [search, setSearch] = React.useState("")
  const [language, setLanguage] = React.useState("mine")
  const [adults, setAdults] = React.useState(draft.adult)
  const [shown, setShown] = React.useState(20)

  const found = React.useMemo(() => {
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
