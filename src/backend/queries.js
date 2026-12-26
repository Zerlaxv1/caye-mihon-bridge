// What is asked from Suwayomi's GraphQL API.
var CHAPTER_FIELDS = "id url name chapterNumber scanlator sourceOrder";

export var QUERY_INSTALLED =
  "{ extensionStores { nodes { indexUrl } } settings { flareSolverrEnabled flareSolverrUrl }" +
  " extensions(condition: { isInstalled: true }) { nodes { name pkgName lang" +
  " source { nodes { id name lang contentWarning homeUrl } } } } }";

export var QUERY_ADD_REPO =
  "mutation($url: String!) { addExtensionStore(input: { indexUrl: $url }) { extensionStore { name } } }";

export var QUERY_FLARESOLVERR =
  "mutation($url: String!) { setSettings(input: { settings: { flareSolverrEnabled: true, flareSolverrUrl: $url } }) {" +
  " settings { flareSolverrUrl } } }";

export var QUERY_FLARESOLVERR_OFF =
  "mutation { setSettings(input: { settings: { flareSolverrEnabled: false } }) { settings { flareSolverrUrl } } }";

export var QUERY_REMOVE_REPO =
  "mutation($url: String!) { removeExtensionStore(input: { indexUrl: $url }) { extensionStore { name } } }";

export var QUERY_AVAILABLE =
  "mutation { fetchExtensions(input: {}) { extensions { name pkgName lang isInstalled } } }";

export var QUERY_PANEL =
  "{ extensionStores { nodes { indexUrl name } } settings { flareSolverrEnabled flareSolverrUrl kcefEnabled }" +
  " extensions { nodes { name pkgName lang isInstalled hasUpdate isObsolete versionName contentWarning iconUrl } } }";

export var QUERY_UPDATE =
  "mutation($ids: [String!]!) { updateExtensions(input: { ids: $ids, patch: { update: true } }) {" +
  " extensions { name hasUpdate } } }";

export var QUERY_INSTALL =
  "mutation($ids: [String!]!) { updateExtensions(input: { ids: $ids, patch: { install: true } }) {" +
  " extensions { name isInstalled } } }";

export var QUERY_SEARCH =
  "mutation($source: LongString!, $query: String!) {" +
  " fetchSourceManga(input: { source: $source, type: SEARCH, query: $query, page: 1 }) {" +
  " mangas { id url title } } }";

export var QUERY_MANGA =
  "query($id: Int!) { manga(id: $id) { id url title realUrl thumbnailUrl sourceId source { name lang homeUrl extension { pkgName } } }" +
  " settings { kcefEnabled } }";

export var QUERY_FETCH_CHAPTERS =
  "mutation($id: Int!) { fetchChapters(input: { mangaId: $id }) { chapters { " + CHAPTER_FIELDS + " } } }";

export var QUERY_SAVED_CHAPTERS =
  "query($id: Int!) { manga(id: $id) { chapters { nodes { " + CHAPTER_FIELDS + " } } } }";

export var QUERY_PAGES =
  "mutation($id: Int!) { fetchChapterPages(input: { chapterId: $id }) {" +
  " pages chapter { url manga { sourceId } } } }";

export var QUERY_CHAPTER_PAGE =
  "query($id: Int!) { chapter(id: $id) { realUrl manga { source { extension { pkgName } } } } settings { kcefEnabled } }";
