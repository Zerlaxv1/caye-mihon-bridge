// Draws a page of assets/panel.mjs without a browser: just enough of React to run its components and read the text.
export function createRenderer() {
  const states = new Map()
  let path = "", at = 0, dirty = false, effects = []
  const slot = (make) => {
    const key = path + "#" + at++
    if (!states.has(key)) states.set(key, make())
    return [states.get(key), key]
  }
  const React = {
    Fragment: Symbol("fragment"),
    createElement: (type, props, ...children) => ({ type, props: { ...props, ...(children.length && { children }) } }),
    useState(first) {
      const [value, key] = slot(() => typeof first === "function" ? first() : first)
      return [value, (next) => { states.set(key, typeof next === "function" ? next(states.get(key)) : next); dirty = true }]
    },
    useMemo: (make) => make(),
    useEffect(run, deps) {
      const [last, key] = slot(() => null)
      if (last && deps && deps.every((dep, index) => dep === last[index])) return
      states.set(key, deps ?? [])
      effects.push(run)
    },
  }
  // Components of Caye are drawn as plain tags. Those that take functions for their rows get them called.
  const ui = new Proxy({}, { get: (_, name) => String(name) })

  function draw(node, where) {
    if (node === null || node === undefined || typeof node === "boolean") return ""
    if (Array.isArray(node)) return node.map((child, index) => draw(child, where + "/" + (child?.props?.key ?? index))).join(" ")
    if (typeof node !== "object") return String(node)
    const { type, props } = node
    if (typeof type === "function") {
      const before = [path, at]
      path = where + "/" + type.name; at = 0
      const made = type(props)
      const inside = path;
      [path, at] = before
      return draw(made, inside)
    }
    const rows = type === "ReorderList" ? props.items.map((item, index) => { props.handleLabel(item); return draw(props.renderItem(item, index), where + "/row" + index) }) : []
    const shown = ["title", "description", "label", "detail", "facts", "control", "lead", "action", "actions", "children"].map((name) => draw(props[name], where + "/" + String(type) + "." + name))
    buttons.push(...(type === "Button" ? [{ text: draw(props.children, where), ...props }] : []))
    return [...shown, ...rows].filter(Boolean).join(" ")
  }

  let buttons = []
  const button = (label) => buttons.find((entry) => (entry["aria-label"] ?? entry.text) === label)
  async function render(View, props) {
    let html = ""
    for (let turn = 0; turn < 20; turn++) {
      dirty = false; effects = []; buttons = []
      html = draw({ type: View, props }, "")
      effects.forEach((run) => run())
      for (let wait = 0; wait < 40 && !dirty; wait++) await new Promise((done) => setTimeout(done, 10))
      if (!dirty) break
    }
    return { text: html.replace(/\s+/g, " "), button, press: (label) => button(label).onClick() }
  }
  return { React, ui, render }
}
