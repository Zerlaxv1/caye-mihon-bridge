// IDs, limits and how long things are kept.
export var PROVIDER_ID = "zerlaxv1.mihon-bridge:source";

export var PAGES_ID = "pages";

export var RELAY_ID = "zerlaxv1.mihon-bridge:relay";

export var PANEL_ACTION = "zerlaxv1.mihon-bridge:panel";

// Filled in from manifest.json by build.mjs.
export var VERSION = PLUGIN_VERSION;

export var DEFAULT_LANGUAGES = "fr, en";

export var MAX_SOURCES = 24;

export var MAX_LANGUAGES = 8; // How many language versions of a title fit in one record ID.

export var SEARCHES_AT_ONCE = 5; // Caye gives a plugin 8 host calls at once, shared by everyone.

export var SEARCH_TIMEOUT_MS = 10000;

export var SEARCH_PATIENCE_MS = 7000; // Once a site has answered, how long the others may take.

export var SLOW_TTL = 900; // How long a site that did not answer is left out.

export var RESERVE_MS = 1500; // Kept free to answer before Caye stops the call.

export var SETUP_TTL = 12 * 3600;

export var SETUP_RETRY_TTL = 600;

export var SEARCH_TTL = 600;

export var CHAPTERS_TTL = 300;

export var PAGES_TTL = 3600;

export var TOKEN_TTL = 240; // Suwayomi access tokens last 5 minutes by default.

export var TITLE_TIMEOUT_MS = 12000;

export var TITLE_PATIENCE_MS = 2500;

export var MAX_COVER = 3000000; // Some sites give covers of several megabytes, too heavy for a small picture.

export var ICON_PATH = "/api/v1/extension/icon/";

export var PAGE_LIST_LIFETIME_MS = 2 * 3600 * 1000;
