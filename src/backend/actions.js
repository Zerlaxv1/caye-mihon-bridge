// The actions the pages start, and the connection they need.
import { PANEL_ACTION, SETUP_TTL } from "./constants.js"
import { cacheGet, cacheSet, messageOf, note } from "./runtime.js"

export function field(input, name) {
  var object = (input && input.input && input.input.kind === "object" && input.input.object) || {};
  return object[name] && object[name].kind === "text" ? object[name].text : "";
}

export function reply(value) {
  return { value: { kind: "text", text: JSON.stringify(value) } };
}

// Caye starts the actions of a page without a connection, and only a connection may reach Suwayomi. This action
// needs none: it starts the real one with the connection the page names, or else with the last one searched.
export async function relay(context, input) {
  try {
    var connectionId = field(input, "connectionId");
    if (!connectionId) connectionId = (await caye.records.get({ key: "connection", scope: "server" })).value.text;
    var result = await caye.request("runAction", {
      path: { actionId: PANEL_ACTION },
      body: { targetIds: [], connectionId: connectionId, input: input.input },
    });
    return { value: result.value };
  } catch (error) {
    await note("Page " + field(input, "op") + " could not start: [" + ((error && error.code) || "error") + "] " + messageOf(error));
    return reply({ error: messageOf(error) });
  }
}

export async function rememberConnection(context) {
  if (!context.connectionId || (await cacheGet(context, "connection")) === context.connectionId) return;
  try {
    await caye.records.set({ key: "connection", scope: "server", value: { kind: "text", text: context.connectionId } });
    await cacheSet(context, "connection", context.connectionId, SETUP_TTL);
  } catch (error) {
    await note("Could not remember the connection: " + messageOf(error)); // Only covers and chapters need it.
  }
}
