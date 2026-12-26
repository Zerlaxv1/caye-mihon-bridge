// The settings of the connection and of its page.
import { DEFAULT_LANGUAGES } from "./constants.js"
import { failure, host } from "./runtime.js"

// Connecting asks for the address and login only. The rest comes from the form on the connection page, which
// Caye saves as the "settings" record. Both end up in one place, as text.
export async function withSettings(context) {
  var config = {};
  Object.keys((context && context.config) || {}).forEach(function (name) { config[name] = context.config[name]; });
  try {
    var record = await host(context, function () { return caye.records.get({ key: "settings", scope: "server" }); });
    var saved = record.value.kind === "object" ? record.value.object : {};
    Object.keys(saved).forEach(function (name) {
      if (saved[name].kind === "text") config[name] = saved[name].text;
      if (saved[name].kind === "boolean") config[name] = String(saved[name].boolean);
    });
  } catch (error) {
    if (!error || error.code !== "not_found") throw error; // Nothing saved yet.
  }
  var languages = String(config.languages || "").trim();
  config.languages = languages === "*" ? "" : languages || DEFAULT_LANGUAGES;
  return {
    config: config,
    deadline: context && context.deadline,
    abilities: (context && context.abilities) || [],
    connectionId: context && context.connectionId,
  };
}

export function settings(context) {
  return context.config;
}

export function baseUrl(context) {
  var url = String(settings(context).url || "").trim().replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(url)) {
    throw failure("needs-auth", "Set the Suwayomi address in the connection.");
  }
  return url;
}

// List fields arrive as a JSON array, text fields as "a, b".
export function listSetting(context, name) {
  var raw = String(settings(context)[name] || "").trim();
  var parts = null;
  if (raw.charAt(0) === "[") {
    try {
      parts = JSON.parse(raw);
    } catch (error) {
      // Read it as plain text.
    }
  }
  if (!Array.isArray(parts)) parts = raw.split(/[,;\n]/);
  return parts.map(function (part) { return String(part).trim(); }).filter(Boolean);
}
