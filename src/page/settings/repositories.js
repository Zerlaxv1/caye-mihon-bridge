// The Repositories tab.
import { h, React, ui } from "../host.js"
import { Remove } from "./parts.js"

export function Repositories({ data, draft, change }) {
  const [url, setUrl] = React.useState("")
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
