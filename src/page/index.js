// What this plugin adds to Caye's pages. Caye loads this module once for the settings and once for every screen.
import { PLUGIN } from "./ask.js"
import { bind, h } from "./host.js"
import { Settings } from "./settings/index.js"
import { completeWindow } from "./window.js"

export { styles } from "./styles.js"

export default function surface(host) {
  if (host.page) return completeWindow(host)
  bind(host)
  return function MihonBridge({ context }) {
    // Caye may offer this section on every connection. It only belongs on this plugin's own.
    return context?.providerId?.startsWith(PLUGIN + ":") === false ? null : h(Settings, { connectionId: context?.connectionId })
  }
}
