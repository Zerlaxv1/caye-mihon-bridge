// Caye's React and components, shared by every part of the settings page.
export let React

export let ui

export let bridge

// Written without JSX: h(component, props, ...children).
export let h

export function bind(host) {
  React = host.React
  ui = host.ui
  bridge = host.bridge
  h = React.createElement
}
