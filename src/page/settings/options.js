// The Options tab.
import { h, ui } from "../host.js"

export function Options({ draft, change }) {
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
