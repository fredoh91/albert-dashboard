/* ============================================================
 * Albert Dashboard — serveur Express « tout-en-un »
 *  - API     : relais vers l'API Albert (DINUM) en ajoutant CÔTÉ
 *              SERVEUR l'en-tête Authorization. Tous les endpoints
 *              sont sur liste blanche stricte ; l'écriture
 *              (POST/PATCH/DELETE) est OPT-IN par ALBERT_ALLOW_WRITE.
 *  - Statique : sert le build client (client/dist) + fallback SPA.
 * La clé API ne quitte jamais ce processus : elle est lue dans
 * process.env.ALBERT_API_KEY (fichier server/.env via dotenv).
 * ============================================================ */

"use strict";

// Charge le fichier .env situé À CÔTÉ de ce fichier (indépendant du cwd :
// permet de lancer `node server/server.js` depuis n'importe où).
require("dotenv").config({ path: require("path").join(__dirname, ".env") });

const fs = require("fs");
const path = require("path");
const express = require("express");

const PORT = Number(process.env.PORT) || 3001;
// En production, le serveur ne doit être joignable que par Apache : écoute en
// boucle locale uniquement (HOST surchargeable via l'environnement systemd).
const HOST = process.env.HOST || "127.0.0.1";
const ALBERT_BASE_URL =
  process.env.ALBERT_BASE_URL || "https://albert.api.etalab.gouv.fr/v1";
// Base « plateforme » (racine, HORS /v1) pour /health, /health/models, /metrics.
const PLATFORM_BASE_URL =
  process.env.ALBERT_PLATFORM_URL || "https://albert.api.etalab.gouv.fr";
const API_KEY = process.env.ALBERT_API_KEY;

// L'écriture est OPT-IN et désactivée par défaut : sans ALBERT_ALLOW_WRITE=1,
// le serveur garde exactement son comportement actuel (lecture seule, 405).
const ALLOW_WRITE =
  process.env.ALBERT_ALLOW_WRITE === "1" || process.env.ALBERT_ALLOW_WRITE === "true";

// Build React servi par Express (option « tout-en-un »). STATIC_DIR permet de
// pointer vers un autre emplacement en production sans modifier le code.
const STATIC_DIR =
  process.env.STATIC_DIR || path.resolve(__dirname, "..", "client", "dist");

// Liste blanche stricte (GET) des endpoints /v1 proxifiables.
const ENDPOINTS = [
  "usage",
  "me",
  "keys",
  "models",
  "limits",
  "organizations/me",
  "collections",
  "documents",
];
// Endpoints « plateforme » servis à la RACINE (hors /v1), sans Authorization.
const PLATFORM_ENDPOINTS = ["health", "health/models"];

const app = express();

// Parse du corps JSON pour les routes d'écriture (POST/PATCH). Limite 1 Mo.
app.use(express.json({ limit: "1mb" }));

/* --- 1. Statique : sert le build client (index.html, assets/…) ---
 * Express serveur de fichiers : ne traite que GET/HEAD et ne touche jamais
 * /api ; les autres méthodes lui passent simplement. */
app.use(express.static(STATIC_DIR));

/* --- 2. Garde-fous APPLIQUÉS AUX SEULES ROUTES /api/* ---
 * (le statique doit être accessible même si la clé manque) */
app.use("/api", (req, res, next) => {
  const method = req.method;
  const WRITE_METHODS = ["POST", "PATCH", "DELETE"];
  if (WRITE_METHODS.includes(method) && !ALLOW_WRITE) {
    return res.status(405).json({
      error:
        "Méthode non autorisée : l'écriture est désactivée (variable ALBERT_ALLOW_WRITE non définie). Le serveur est en lecture seule.",
    });
  }
  if (!["GET", ...WRITE_METHODS].includes(method)) {
    return res.status(405).json({ error: `Méthode ${method} non autorisée.` });
  }
  if (!API_KEY) {
    return res.status(500).json({
      error:
        "ALBERT_API_KEY n'est pas configurée côté serveur. Créez le fichier server/.env (modèle : server/.env.example) puis relancez le serveur.",
    });
  }
  next();
});

// Informations locales au client (aucune donnée sensible) : l'UI affiche ou
// masque les contrôles d'écriture selon cette réponse.
app.get("/api/config", (req, res) => {
  res.json({ app: "albert-dashboard", writeEnabled: ALLOW_WRITE });
});

/* --- Transmet la query string brute, sans la décoder (start_time, endpoint=%2Fv1%2F...) */
function rawQuery(req) {
  const idx = req.originalUrl.indexOf("?");
  return idx === -1 ? "" : req.originalUrl.slice(idx + 1);
}

/**
 * Relaie une requête vers l'API Albert.
 * @param {object} opts
 * @param {string} opts.endpoint      chemin à concaténer à `base`
 * @param {string} [opts.queryString] query string brute (« a=1&b=2 » ou "")
 * @param {string} [opts.method]      GET (défaut) / POST / PATCH / DELETE
 * @param {object} [opts.body]        corps JSON (routes d'écriture)
 * @param {string} [opts.base]        ALBERT_BASE_URL (/v1) ou PLATFORM_BASE_URL (racine)
 */
async function proxyToAlbert(opts) {
  const {
    endpoint,
    queryString = "",
    method = "GET",
    body,
    base = ALBERT_BASE_URL,
    res,
  } = opts;
  const url = `${base}/${endpoint}${queryString ? `?${queryString}` : ""}`;
  console.log(`[proxy] ${method} ${url}`);

  const headers = { Accept: "application/json" };
  // Authorization envoyée dès qu'une clé est configurée (indispensable sur
  // /v1 et aussi sur /health/models et /metrics, qui exigent l'authentification).
  if (API_KEY) headers.Authorization = `Bearer ${API_KEY}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";

  let upstream;
  try {
    upstream = await fetch(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    console.error("[proxy] erreur réseau :", err.message);
    return res.status(502).json({
      error: "Le proxy ne parvient pas à joindre l'API Albert.",
      detail: err.message,
    });
  }

  const upstreamType = upstream.headers.get("content-type") || "";
  const text = await upstream.text();

  // Corps transmis tel quel : vide (204…), texte brut (Prometheus) ou JSON.
  if (!text) return res.status(upstream.status).end();
  if (!upstreamType.includes("json")) {
    return res
      .status(upstream.status)
      .type(upstreamType || "text/plain")
      .send(text);
  }
  try {
    return res.status(upstream.status).send(JSON.parse(text));
  } catch {
    return res.status(upstream.status).send({
      error: `Réponse non-JSON reçue de l'API Albert (HTTP ${upstream.status}).`,
      raw: text.slice(0, 500),
    });
  }
}

/* --- Routage GET : endpoints /v1 de la liste blanche --- */
for (const endpoint of ENDPOINTS) {
  app.get(`/api/${endpoint}`, (req, res) => {
    proxyToAlbert({ endpoint, queryString: rawQuery(req), res });
  });
}

/* --- Routage GET : sous-ressources à paramètre de chemin (lecture seule) --- */
app.get("/api/collections/:collection_id", (req, res) =>
  proxyToAlbert({
    endpoint: `collections/${req.params.collection_id}`,
    queryString: rawQuery(req),
    res,
  })
);
app.get("/api/documents/:document_id", (req, res) =>
  proxyToAlbert({
    endpoint: `documents/${req.params.document_id}`,
    queryString: rawQuery(req),
    res,
  })
);
app.get("/api/documents/:document_id/chunks", (req, res) =>
  proxyToAlbert({
    endpoint: `documents/${req.params.document_id}/chunks`,
    queryString: rawQuery(req),
    res,
  })
);

/* --- Routage GET : endpoints « plateforme » à la RACINE (hors /v1) --- */
for (const endpoint of PLATFORM_ENDPOINTS) {
  app.get(`/api/${endpoint}`, (req, res) => {
    proxyToAlbert({ endpoint, queryString: rawQuery(req), base: PLATFORM_BASE_URL, res });
  });
}
// /metrics est du texte brut (Prometheus) : jamais encodé en JSON.
app.get("/api/metrics", (req, res) => {
  proxyToAlbert({ endpoint: "metrics", queryString: rawQuery(req), base: PLATFORM_BASE_URL, res });
});

/* --- Écriture sur les clefs — OPT-IN via ALBERT_ALLOW_WRITE --- */
if (ALLOW_WRITE) {
  app.post("/api/keys", (req, res) => {
    proxyToAlbert({ endpoint: "keys", method: "POST", body: req.body ?? {}, res });
  });
  app.patch("/api/keys/:key_id", (req, res) => {
    proxyToAlbert({
      endpoint: `keys/${req.params.key_id}`,
      method: "PATCH",
      body: req.body ?? {},
      res,
    });
  });
  app.delete("/api/keys/:key_id", (req, res) => {
    proxyToAlbert({ endpoint: `keys/${req.params.key_id}`, method: "DELETE", res });
  });
}

/* --- 3. /api inconnue → 404 JSON (jamais le fallback SPA) --- */
app.use("/api", (req, res) => {
  res.status(404).json({
    error:
      "Route inconnue ou non autorisée. Endpoints GET : /api/usage, /api/me, /api/keys, /api/models, /api/limits, /api/organizations/me, /api/collections, /api/documents, /api/collections/:id, /api/documents/:id, /api/documents/:id/chunks, /api/health, /api/health/models, /api/metrics, /api/config. Écriture (si ALBERT_ALLOW_WRITE=1) : /api/keys (POST) et /api/keys/:id (PATCH/DELETE).",
  });
});

/* --- 4. Fallback SPA : toute autre requête GET reçoit index.html --- */
app.use((req, res) => {
  if (req.method !== "GET") {
    return res.status(405).json({
      error: "Méthode non autorisée (GET uniquement dans ce serveur Express).",
    });
  }
  const indexFile = path.join(STATIC_DIR, "index.html");
  if (!fs.existsSync(indexFile)) {
    return res.status(404).json({
      error:
        "Build client introuvable (client/dist absent). Lancez `npm run build` (ou `VITE_BASE_PATH=/albert-dashboard/ npm run build` en production) puis redémarrez le serveur.",
    });
  }
  res.sendFile(indexFile);
});

/* --- Gestion des erreurs inattendues --- */
app.use((err, req, res, next) => {
  console.error("[server] erreur interne :", err);
  res.status(500).json({ error: "Erreur interne du serveur.", detail: err.message });
});

app.listen(PORT, HOST, () => {
  console.log(`[server] Albert Dashboard — serveur prêt sur http://${HOST}:${PORT}`);
  console.log(`[server] statique servi depuis : ${STATIC_DIR}`);
  if (!API_KEY) {
    console.warn(
      "[server] AVERTISSEMENT : ALBERT_API_KEY non définie, les routes /api refuseront les requêtes (HTTP 500)."
    );
  }
});
