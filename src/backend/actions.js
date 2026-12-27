// The action the pages start, and the connection it needs.
import { PANEL_ACTION } from "./constants.js"
import { failure, messageOf, note } from "./runtime.js"

export function field(input, name) {
  var object = (input && input.input && input.input.kind === "object" && input.input.object) || {};
  return object[name] && object[name].kind === "text" ? object[name].text : "";
}

export function reply(value) {
  return { value: { kind: "text", text: JSON.stringify(value) } };
}

// Caye starts the actions of a page without a connection, and only a connection may reach Suwayomi. So the action
// starts itself again with the connection the page names, or else with the last one searched.
export async function startAgain(input) {
  var connectionId = field(input, "connectionId") || (await lastConnection());
  if (!connectionId) throw failure("needs-auth", "Connect Mihon bridge under Plugins > Connected services first.");
  var result = await caye.request("runAction", {
    path: { actionId: PANEL_ACTION },
    body: { targetIds: [], connectionId: connectionId, input: input.input },
  });
  return { value: result.value };
}

async function lastConnection() {
  try {
    return (await caye.records.get({ key: "connection", scope: "server" })).value.text;
  } catch (error) {
    if (error && error.code === "not_found") return "";
    throw error;
  }
}

// Caye's window for choosing a title does not say which connection it searches, but it always searches first.
export async function rememberConnection(context) {
  try {
    if (!context.connectionId || (await lastConnection()) === context.connectionId) return;
    await caye.records.set({
      key: "connection",
      scope: "server",
      label: "Last connection used",
      value: { kind: "text", text: context.connectionId },
    });
  } catch (error) {
    await note("Could not remember the connection: " + messageOf(error)); // Only covers and chapters need it.
  }
}
