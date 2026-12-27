# Mihon bridge pour Caye

[English](README.md)

Lis des mangas dans Caye avec les extensions Mihon.

> **Nécessite [Suwayomi](https://github.com/Suwayomi/Suwayomi-Server)**, un programme à part à lancer à côté de Caye. Sans lui, le plugin ne fait rien.

Les extensions Mihon sont des programmes Android et Caye n'exécute que du JavaScript : c'est donc Suwayomi qui les fait tourner. Une fois lancé, tu n'as plus besoin de l'ouvrir : dépôts et extensions se règlent dans Caye.

Ce plugin ne contient ni extension ni manga : tu ajoutes toi-même tes dépôts. Il n'est affilié ni à Caye, ni à Mihon, ni à Suwayomi, ni à Keiyoushi.

## Installation

### 1. Lancer Suwayomi sur le serveur de Caye

Il faut la version 2.3.2223 ou plus récente.

```yaml
services:
  suwayomi:
    image: ghcr.io/suwayomi/suwayomi-server:stable
    environment:
      - TZ=Europe/Paris
    volumes:
      - ./suwayomi:/home/suwayomi/.local/share/Tachidesk
    ports:
      - "127.0.0.1:4567:4567"
    restart: unless-stopped
```

Le port n'est ouvert que sur le serveur lui-même, car Suwayomi n'a pas de mot de passe par défaut. Compte environ 400 Mo de mémoire.

Si Caye tourne lui aussi dans un conteneur, mets les deux sur le même réseau Docker et retire `ports`.

**Pour résoudre les captchas depuis Caye**, Suwayomi doit avoir une adresse en `https`, par exemple derrière ton reverse proxy. Dans ce cas, protège-le toujours par un mot de passe :

```yaml
    environment:
      - AUTH_MODE=ui_login
      - AUTH_USERNAME=choisis-un-nom
      - AUTH_PASSWORD=choisis-un-mot-de-passe
```

### 2. Installer le plugin

Il faut aussi le plugin **Manga** et un catalogue (**AniList** ou **MyAnimeList**), à prendre dans **Plugins > Browse**.

Dans Caye, dans **Plugins**, choisis **Add repository** et donne cette adresse :

```text
Zerlaxv1/caye-mihon-bridge
```

Installe ensuite **Mihon bridge** depuis ce dépôt. Caye proposera les versions suivantes tout seul. Tu peux aussi télécharger le `.caye.zip` de la [dernière version](https://github.com/Zerlaxv1/caye-mihon-bridge/releases/latest) et le choisir dans **Plugins > Add plugin**.

Le paquet n'est pas signé, Caye demande donc de confirmer. Il demande aussi d'approuver :

- **du code dans les pages de Caye** : la page des réglages et la fenêtre de choix utilisent les composants de Caye ;
- `api.read` et `api.actions` : vérifier qui a le droit de changer les réglages, et relancer sa propre action avec la bonne connexion.

### 3. Connecter Suwayomi

Dans **Plugins > Connected services > Connect service**, choisis **Mihon bridge** et donne seulement l'adresse de Suwayomi :

- son adresse `https` s'il en a une ;
- sinon `http://127.0.0.1:4567`, ou `http://suwayomi:4567` si Caye est dans un conteneur.

Le nom et le mot de passe ne servent que si Suwayomi en demande.

**« Caye does not let this connection reach Suwayomi »** alors que tout est coché ? Vide **DNS-over-HTTPS server** dans **Plugins > Settings > Network and cache**. Ce DNS ne connaît pas les noms locaux comme `suwayomi`.

### 4. Choisir les extensions

Ouvre la connexion. La partie **Mihon extensions** a quatre onglets :

- **Extensions** : cherche une extension et clique sur **Use**. Glisse tes préférées en haut de **In use**. Les extensions 18+ sont cachées tant que tu ne coches pas **18+**.
- **Languages** : les langues cherchées, la préférée en premier.
- **Repositories** : les mêmes adresses que dans Mihon, par exemple une adresse en `index.pb`.
- **Options** : contenu 18+, nom du site après chaque titre, FlareSolverr.

**Save** enregistre, installe ce qui manque et dit ce qui n'a pas marché. Si Suwayomi installe encore quand le temps est écoulé, attends une minute et clique sur **Try again**.

## Lire

Sur la page d'un manga, ouvre **Read from** et choisis **Mihon bridge**. Pour changer de titre ou de site, clique sur **Wrong match?**. La fenêtre de Caye montre la couverture et les chapitres par langue de chaque résultat.

Caye n'a pas de réglage pour ça : le plugin ajoute ces infos dans les lignes de la fenêtre. Si une mise à jour de Caye la change, elle réaffichera seulement les noms.

Un site qui met trop de temps à répondre est laissé de côté pendant 15 minutes, pour ne pas ralentir les autres. C'est souvent un site protégé par Cloudflare.

**Des images minuscules, avec plusieurs pages collées ?** Certains sites fournissent de longues bandes au lieu de pages, comme Anime-Sama pour BTOOOM!. Dans le lecteur, ouvre **Reading settings** et choisis **Continuous scroll** avec **Fit width**. Caye retient ce choix pour ce titre seulement.

## Cloudflare et captchas

Quand un site veut vérifier que tu es humain, le plugin renvoie vers la page `webview` de Suwayomi. Elle affiche le site dans le navigateur du serveur : tu passes la vérification là, et l'extension en profite.

- Avec une adresse `https`, Caye te propose d'ouvrir cette page.
- Avec une adresse `http`, le message d'erreur contient le lien. Il faut pouvoir joindre Suwayomi depuis ton navigateur.

**FlareSolverr** passe les vérifications Cloudflare tout seul. Commence sans. Si elles reviennent trop souvent, installe-le et mets son adresse, vue depuis Suwayomi, dans l'onglet **Options**. Vider ce champ le désactive dans Suwayomi.

## Extensions qui ont besoin d'un navigateur

Quelques extensions, comme Japscan ou Scan-Manga, ouvrent le site dans un navigateur intégré à Suwayomi (`KCEF_ENABLED`). S'il est désactivé, elles sont grisées dans les réglages et dans la fenêtre de choix, car leurs chapitres ne peuvent pas s'ouvrir.

Aucun catalogue ne donne cette information : la liste est dans `src/backend/browser.js`, relevée dans le code des extensions de Keiyoushi. Une extension plus récente, ou d'un autre dépôt, peut donc manquer.

## Bon à savoir

- Retirer une extension ne la désinstalle pas de Suwayomi, le plugin arrête seulement de s'en servir. Retirer un dépôt l'enlève vraiment.
- Seuls les administrateurs peuvent changer les réglages. Le choix du site est propre à chaque personne.
- Une recherche interroge au plus 24 sources, une par site et par langue. Liste quelques extensions plutôt que tout un dépôt.
- Si tu effaces les données de Suwayomi, il faut choisir de nouveau la source de chaque manga.
- Si Suwayomi demande un mot de passe, utilise son mode `basic_auth` ou `ui_login`. Le mode `simple_login` n'est pas pris en charge.

## Développement

Tout est en JavaScript, en petits fichiers :

- `src/backend` : ce qui tourne sur le serveur. `index.js` liste ce que Caye peut appeler.
- `src/page` : ce qui s'affiche dans Caye, c'est-à-dire la page des réglages et les ajouts à la fenêtre de choix.
- `test` : les tests, avec un faux Caye et un faux Suwayomi.

Caye veut un seul `backend.js` et un seul `assets/panel.mjs` : `build.mjs` les assemble avec esbuild. Avec Node.js 22 ou plus récent :

```sh
npm install
npm test
```

Avec un lien de développement (**Plugins > Development**, identifiant `zerlaxv1.mihon-bridge`), lance `npm run build`, puis dans ce dossier la commande `caye package dev` que Caye affiche.

Pour publier une version : change `version` et `releaseNotes` dans `manifest.json`, lance `npm run release`, publie le ZIP dans une release GitHub `v<version>`, et seulement ensuite pousse `index.json`.
