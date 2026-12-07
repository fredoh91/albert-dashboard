# Albert Dashboard

Tableau de bord local de la consommation de tokens de l'API **Albert** (DINUM, `https://albert.api.etalab.gouv.fr`).

Monorepo 100 % JavaScript composé de deux workspaces npm :

- `server/` — proxy **Express** (lecture seule par défaut) qui porte la clé API
  et relaie les requêtes vers l'API Albert (règle le blocage CORS). L'écriture
  des clefs API (création / renommage / révocation) est un **opt-in** :
  `ALBERT_ALLOW_WRITE=1` dans `server/.env`, sinon le proxy répond 405.
- `client/` — application **Vite + React + Recharts** qui interroge le proxy.

```
albert-dashboard/
├── package.json          # workspaces, scripts dev / build / start
├── server/
│   ├── package.json
│   ├── .env.example
│   ├── .env              # ALBERT_API_KEY=sk-... (à créer, jamais commité)
│   └── server.js         # Proxy Express
└── client/
    ├── package.json
    ├── vite.config.js    # proxy /api -> http://localhost:3001
    ├── index.html
    └── src/
        ├── main.jsx
        ├── App.jsx
        ├── api.js        # fetchers vers /api/* (aucune clé ici)
        ├── format.js     # formatage fr-FR
        ├── breakdown.js  # agrégations pures de l'onglet Répartition
        └── components/   # Header, Tabs, Filters, KpiCards, KeysTable, LimitsTable, ModelsTable, UsageChart, UsageTable, EndpointChart, DistributionPanel, LibraryPanel, StatusPanel
```

## Prérequis

- Node.js ≥ 18 (le `fetch` natif est utilisé côté serveur).

## Installation

```bash
npm install
```

## Configuration de la clé API

1. Copier `server/.env.example` vers `server/.env`.
2. Coller votre clé dans `server/.env` : `ALBERT_API_KEY=sk-...`
3. (Optionnel) autoriser la gestion des clefs API (création / renommage /
   révocation) : ajouter `ALBERT_ALLOW_WRITE=1` dans `server/.env`. Sans cette
   variable, le proxy reste en **lecture seule** (405) et l'UI masque les
   contrôles d'écriture (bouton « ＋ Nouvelle clef », renommage, révocation).

La clé ne doit **jamais** être commitée (exclue par le `.gitignore`) ni
apparaître dans le bundle React : elle ne circule qu'entre le proxy et l'API.

## Démarrage

| Commande        | Effet                                        |
|-----------------|----------------------------------------------|
| `npm run dev`   | proxy via nodemon (`:3001`) + Vite dev (`:5173`) |
| `npm run build` | build de production du client                |
| `npm start`     | proxy (`:3001`) + `vite preview` (`:4173`)   |

## Fonctionnalités

- Identité du compte (`/v1/me`) : nom, courriel, organisation, expiration.
- Proxy (liste blanche) : `usage`, `me`, `keys`, `models`, **`limits`**,
  `organizations/me`, `collections`, `documents`, `health`, `health/models`,
  `metrics` — `/v1/limits` expose la correspondance officielle
  `router_id` (numérique) → modèle et les quotas par routeur.
- Navigation par **onglets** : « Tokens », « Répartition », « Clefs API »,
  « Limites du compte », « Modèles », « Bibliothèque », « Statut » (avec
  compteur sur chaque onglet).
  - Onglet **Tokens** — barre de filtres intégrée (période 7 / 30 / 90 / 365 jours,
    clé `/v1/keys` paginé, modèle `/v1/models`, endpoint en bonus), puis KPIs
    (tokens consommés, requêtes, jours avec activité, coût estimé), graphique
    « tokens par jour » (barres empilées prompt + complétion, Recharts) et
    tableau détaillé par jour (tri décroissant, ligne de totaux, formatage fr-FR).
  - Onglet **Répartition** — par période propre à l'onglet (défaut 30 j, boutons
    7 / 30 / 90 / 365), répartition des tokens **par clé** (camembert + tableau)
    et **par clé puis par modèle** (grille de donuts). `/v1/usage` étant agrégé
    au niveau du compte (ni `key_id` ni `model` dans les buckets), la répartition
    est calculée côté client par **multi-appels ciblés en lots parallèles bornés
    (6)**, via `Promise.allSettled` et `AbortController`. Les barres quotidiennes
    empilées sont limitées aux 8 clés les plus actives + « Autres clés » (résidu),
    et **masquées sur 365 jours** (illisible) au profit du seul camembert.
  - Onglet **Clefs API** — liste complète (pagination), id, nom, dates de
    création et d'expiration, statut active/expirée/révoquée, sélection d'une
    clef par clic de ligne (jamais la valeur de la clef). Si `ALBERT_ALLOW_WRITE=1`
    est posé côté serveur (opt-in) : création (« ＋ Nouvelle clef », avec ou sans
    date d'expiration, la valeur n'est affichée **qu'une seule fois**, juste
    après la création), renommage inline et révocation avec confirmation.
  - Onglet **Limites du compte** — une ligne par routeur (source `/v1/limits`) :
    colonnes **Modèle**, **Router_id** (id numérique, maîtrisé en vis-à-vis),
    et plafonds **rpm / rpd / tpm / tpd** avec le quota restant (« reste … »
    affiché dès qu'une partie a été consommée). L'endpoint `/v1/limits` fournit
    officiellement la correspondance `router_id` (numérique) → nom du modèle
    (ex. `#342 → bge-m3`).
  - Onglet **Modèles** — catalogue `/v1/models` : id, type, alias, contexte
    maximal, coûts prompt / complétion, fournisseur.
  - Onglet **Bibliothèque** — collections RAG (lecture seule, `/v1/collections`),
    documents (`/v1/documents`, pages de 100) et chunks (aperçu du contenu +
    métadonnées).
  - Onglet **Statut** — `/health` et `/health/models` (badges vert/ambre/rouge) et
    `/metrics` (texte Prometheus, réservé aux comptes administrateur ; 401/403
    tolérés et expliqués).
- Filtres : période (7 / 30 / 90 / 365 jours), clé (`/v1/keys`, paginé),
  modèle (`/v1/models`), endpoint (bonus) — intégrés à l'onglet « Tokens ».
- Bandeaux d'erreur clairs (401 / 403 / 422 / 429…) et états de chargement.

## Sécurité

Application destinée à un usage **local ou réseau interne protégé**. Le proxy
expose la consommation du compte avec la clé API : ne pas déployer sur Internet
sans ajouter un niveau d'authentification supplémentaire.

## Déploiement Apache

Guide complet pour le serveur Debian (projet hors Docroot, Alias sur `client/dist`,
reverse-proxy `/api` et service systemd) : voir **[DEPLOIEMENT.md](DEPLOIEMENT.md)**.

Rappel des commandes clés :

```bash
cd /production/ansm/react/albert-dashboard
npm ci
VITE_BASE_PATH=/albert-dashboard/ npm run build   # préfixe sous-répertoire
```
