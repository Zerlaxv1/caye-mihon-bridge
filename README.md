# Mihon bridge for Caye

[Français](README.fr.md)

Read manga in [Caye](https://usecaye.com) with Mihon extensions.

> **Requires [Suwayomi](https://github.com/Suwayomi/Suwayomi-Server)**, a separate program to run next to Caye. The plugin does nothing without it.

Mihon extensions are Android programs, and Caye plugins only run JavaScript. So Suwayomi runs them. Once it is started you never need to open it: repositories, extensions and languages are all set in Caye.

This plugin contains no extension and no manga: you add your own repositories. It is not affiliated with Caye, Mihon, Suwayomi or Keiyoushi.

## Install

### 1. Run Suwayomi next to Caye

Version 2.3.2223 or newer.

```yaml
services:
  suwayomi:
    image: ghcr.io/suwayomi/suwayomi-server:stable
    volumes:
      - ./suwayomi:/home/suwayomi/.local/share/Tachidesk
    ports:
      - "127.0.0.1:4567:4567"
    restart: unless-stopped
```

The port is only open on the server itself, because Suwayomi has no password by default. Expect about 400 MB of memory.

If Caye also runs in a container, put both on the same Docker network and remove `ports`.

**To solve captchas from Caye**, Suwayomi needs an `https` address, for example behind your reverse proxy. Always protect it with a password then:

```yaml
    environment:
      - AUTH_MODE=ui_login
      - AUTH_USERNAME=choose-a-name
      - AUTH_PASSWORD=choose-a-password
```

### 2. Install the plugin

You also need the **Manga** plugin and a catalog (**AniList** or **MyAnimeList**), both under **Plugins > Browse**.

In Caye, under **Plugins**, choose **Add repository** and give this address:

```text
Zerlaxv1/caye-mihon-bridge
```

Then install **Mihon bridge** from it. Caye will offer the next versions by itself. You can also download the `.caye.zip` of the [latest release](https://github.com/Zerlaxv1/caye-mihon-bridge/releases/latest) and choose it under **Plugins > Add plugin**.

The package is not signed, so Caye asks you to confirm. It also asks you to approve:

- **code in Caye's pages**: the settings page and the window for choosing a title use Caye's own components;
- `api.read` and `api.actions`: checking who may change the settings, and starting its own action with the right connection.

### 3. Connect Suwayomi

Under **Plugins > Connected services > Connect service**, choose **Mihon bridge** and give the address of Suwayomi:

- its `https` address if it has one;
- otherwise `http://127.0.0.1:4567`, or `http://suwayomi:4567` when Caye runs in a container.

The username and password are only needed if your Suwayomi asks for them.

**"Caye does not let this connection reach Suwayomi"** although everything is allowed? Clear **DNS-over-HTTPS server** under **Plugins > Settings > Network and cache**. That server does not know local names such as `suwayomi`.

### 4. Choose your extensions

Open the connection. **Mihon extensions** has four tabs:

- **Extensions**: search one and press **Use**. Drag your favourites to the top of **In use**. 18+ extensions stay hidden until you tick **18+**.
- **Languages**: the languages to search, the preferred one first.
- **Repositories**: the same addresses as in Mihon, such as one ending in `index.pb`.
- **Options**: 18+ content, the site after each title, FlareSolverr.

**Save** also installs what is missing, and tells you what went wrong. If Suwayomi is still installing when time runs out, wait a minute and press **Try again**.

## Read

On the page of a manga, open **Read from** and choose **Mihon bridge**. To change the title or the site, press **Wrong match?**. Caye's window shows the cover, the site and the chapters of every result.

Caye has no setting for that: the plugin adds it to the rows of the window. If an update of Caye changes the window, it goes back to showing names only.

A site that takes too long to answer is left out for 15 minutes, so that it does not slow down the others. It is often one behind Cloudflare.

**Tiny images with several pages in one?** Some sites serve long strips instead of pages. In the reader, open **Reading settings** and pick **Continuous scroll** with **Fit width**. Caye remembers it for that title only.

## Cloudflare and captchas

When a site wants to check that you are human, the plugin points to the `webview` page of Suwayomi. It shows the site in the browser of the server: you pass the check there, and the extension benefits from it. With an `https` address Caye offers to open that page. With an `http` one the error contains the link.

**FlareSolverr** passes Cloudflare checks by itself. Start without it. If the checks come back too often, install it and put its address, as seen from Suwayomi, under **Options**.

## Extensions that need a browser

A few extensions open their site in a browser built into Suwayomi (`KCEF_ENABLED`). When it is off, they are greyed out, because their chapters cannot open.

No catalog says which ones: the list is in `src/backend/browser.js` and comes from reading the source of the Keiyoushi extensions. A newer extension, or one from another repository, may be missing.

## Good to know

- Removing an extension does not uninstall it from Suwayomi, the plugin only stops using it. Removing a repository really removes it.
- Only administrators can change the settings. Each person chooses their own site for a title.
- A search asks 24 sources at most, one per site and language. List a few extensions rather than a whole repository.
- If you erase the data of Suwayomi, choose the source of each manga again.
- If Suwayomi asks for a password, use its `basic_auth` or `ui_login` mode. `simple_login` is not supported.
- The covers in Caye's window show on the web and Desktop, not in the mobile app.

## Development

Everything is plain JavaScript, in small files:

- `src/backend`: what runs on the server. `index.js` lists what Caye can call.
- `src/page`: what shows in Caye, that is the settings page and the additions to the window for choosing a title.
- `test`: the tests, with a fake Caye and a fake Suwayomi.

Caye wants a single `backend.js` and a single `assets/panel.mjs`, so `build.mjs` puts them together with esbuild. With Node.js 22 or newer:

```sh
npm install
npm test
```

To try a change on a server, create a link under **Plugins > Development**, run `npm run build`, then the `caye package dev` command Caye shows, from this folder.

To publish a version, change `version` and `releaseNotes` in `manifest.json`, run `npm run release`, publish the ZIP as release `v<version>` on GitHub, and only then push `index.json`.

## License

[MIT](LICENSE)
