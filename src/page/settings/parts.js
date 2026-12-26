// Small pieces used by several tabs.
import { inTurn } from "../ask.js"
import { languageName } from "../format.js"
import { h, React, ui } from "../host.js"

const icons = new Map()

export function Remove({ label, onClick }) {
  return h(ui.Button, { variant: "ghost", size: "sm", "aria-label": "Remove " + label, onClick }, "Remove")
}

export function Choice({ label, value, items, onChange, placeholder }) {
  return h(ui.Select, { value, items, onValueChange: onChange },
    h(ui.SelectTrigger, { "aria-label": label }, h(ui.SelectValue, { placeholder })),
    h(ui.SelectContent, null, items.map((item) => h(ui.SelectItem, { key: item.value, value: item.value }, item.label))))
}

// Icons come through the plugin, so only those in view are asked for.
export function useIcons(call, wanted) {
  const [, refresh] = React.useState(0)
  const key = wanted.filter(Boolean).join()
  React.useEffect(() => {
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

export function Logo({ extension }) {
  const source = icons.get(extension.icon)
  return h("div", { className: "mihon-logo", "aria-hidden": true }, source ? h("img", { src: source, alt: "" }) : extension.name.slice(0, 1).toUpperCase())
}

export function Name({ extension }) {
  return h(React.Fragment, null, extension.name,
    extension.adult ? h(ui.Badge, { variant: "outline" }, "18+") : null,
    extension.off ? h(ui.Badge, { variant: extension.off === "always" ? "warning" : "outline" }, extension.off === "always" ? "Needs a browser" : "May need a browser") : null,
    extension.gone ? h(ui.Badge, { variant: "warning" }, "No longer offered") : null,
    extension.update ? h(ui.Badge, { variant: "secondary" }, "Update") : null)
}

export const describe = (extension) => languageName(extension.lang) + (extension.version ? " · " + extension.version : "")

export const offered = (data) => [...new Set(data.extensions.map((extension) => extension.lang))]
  .filter((code) => languageName(code) !== "Many languages")
  .map((code) => ({ value: code, label: languageName(code) }))
  .sort((a, b) => a.label.localeCompare(b.label))
