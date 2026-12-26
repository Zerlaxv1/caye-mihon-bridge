// The Languages tab.
import { languageName, moved } from "../format.js"
import { h, React, ui } from "../host.js"
import { Choice, offered, Remove } from "./parts.js"

export function Languages({ data, draft, change }) {
  const codes = draft.languages
  return h(React.Fragment, null,
    h(ui.ResourceList, {
      title: "Languages",
      description: codes.length ? "Only these are searched. Drag the one you prefer to the top." : null,
      empty: "Every language is searched.",
    }, codes.length ? h(ui.ReorderList, {
      variant: "flush",
      items: codes.map((id) => ({ id, name: languageName(id) })),
      getId: (language) => language.id,
      handleLabel: (language) => "Move " + language.name,
      onMove: (from, to) => change({ languages: moved(codes, from, to) }),
      renderItem: (language) => h(ui.ResourceRow, {
        title: language.name,
        actions: h(Remove, { label: language.name, onClick: () => change({ languages: codes.filter((code) => code !== language.id) }) }),
      }),
    }) : null),
    h("div", { className: "mihon-tools" },
      h(Choice, { label: "Add a language", value: null, placeholder: "Add a language", items: offered(data).filter((item) => !codes.includes(item.value)), onChange: (code) => code && change({ languages: [...codes, code] }) })))
}
