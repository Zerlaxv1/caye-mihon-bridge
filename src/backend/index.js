// Mihon extensions are Android packages, so they cannot run in Caye's JavaScript
// sandbox. A Suwayomi server runs them, and this plugin talks to its API.
//
// Caye starts every call in a fresh VM: anything kept between calls goes in caye.cache.
import { relay } from "./actions.js"
import { chapterList } from "./chapters.js"
import { PROVIDER_ID, RELAY_ID } from "./constants.js"
import { find, resolve } from "./pages.js"
import { panel } from "./panel.js"
import { messageOf, note } from "./runtime.js"
import { search } from "./search.js"
import { withSettings } from "./settings.js"
import { read } from "./titles.js"

// Every failure also goes to the plugin's logs, since Caye may show the person a shorter message.
function ready(method) {
  return async function (context, input) {
    var started = Date.now();
    try {
      return await method(await withSettings(context), input);
    } catch (error) {
      await note(method.name + " failed after " + (Date.now() - started) + " ms: [" + ((error && error.code) || "error") + "] " + messageOf(error));
      throw error;
    }
  };
}

caye.register(PROVIDER_ID, {
  source: { search: ready(search), read: ready(read), list: ready(chapterList), find: ready(find), resolve: ready(resolve) },
  action: { run: panel },
});
caye.register(RELAY_ID, { action: { run: relay } });
