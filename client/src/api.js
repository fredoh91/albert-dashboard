// Fetchers vers le proxy local /api/* — consommation, clefs, modèles, identité.
// Aucune clé API n'apparaît ici : le secret ne circule qu'entre le proxy
// Express et l'API Albert (côté serveur uniquement).

// Préfixe API aligné automatiquement sur le chemin de base du build
// (import.meta.env.BASE_URL) : "/api" en dev, "/albert-dashboard/api" en
// production derrière Apache. Aucune clé API n'est en jeu ici.
const BASE_URL = import.meta.env.BASE_URL || "/";
const API_ROOT = `${BASE_URL}api`;

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

const HTTP_MESSAGES = {
  401: "Clé API invalide ou refusée (HTTP 401). Vérifiez la clé renseignée dans la configuration du serveur (fichier server/.env).",
  403: "Compte expiré ou accès refusé (HTTP 403).",
  404: "Ressource introuvable (HTTP 404).",
  422: "Requête invalide (HTTP 422) : vérifiez les filtres (période, clé, modèle, endpoint).",
  429: "Quota ou débit dépassé (HTTP 429). Réessayez dans quelques instants.",
  500: "Erreur interne du proxy (HTTP 500).",
  502: "Le proxy ne parvient pas à joindre l'API Albert (HTTP 502).",
  504: "L'API Albert a pris trop de temps pour répondre (HTTP 504).",
};

function extractMessage(status, data) {
  if (data && typeof data === "object") {
    let detail = data.detail ?? data.error ?? data.message;
    if (typeof detail === "object" && detail !== null) detail = JSON.stringify(detail);
    if (typeof detail === "string" && detail.trim() && detail !== "null") return detail;
  }
  if (typeof data === "string" && data.trim()) return data;
  return HTTP_MESSAGES[status] ?? `Erreur HTTP ${status}.`;
}

async function request(path, { signal, method = "GET", body } = {}) {
  let res;
  try {
    res = await fetch(path, {
      signal,
      method,
      headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    if (err.name === "AbortError") throw err;
    throw new ApiError(
      0,
      "Impossible de joindre le serveur local (proxy). Vérifiez qu'il tourne sur le port 3001."
    );
  }

  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }

  if (!res.ok) throw new ApiError(res.status, extractMessage(res.status, data));
  return data;
}

// Boucle de pagination offset/limit (usage, clefs, documents…) tant que la page
// est pleine. maxPages borne le nombre de pages pour les grosses collections.
async function fetchAll(makeSearchParams, signal, { maxPages = 100 } = {}) {
  const items = [];
  const limit = 100;
  let offset = 0;
  let guard = 0;

  for (;;) {
    if (++guard > maxPages) break; // garde-fou anti boucle infinie
    const search = makeSearchParams(limit, offset);
    const data = await request(`${API_ROOT}/${search.base}?${search.query}`, { signal });
    const rows = Array.isArray(data?.data) ? data.data : [];
    items.push(...rows);
    const total = typeof data?.total === "number" ? data.total : null;
    offset += rows.length;
    if (rows.length < limit) break;
    if (total !== null && offset >= total) break;
  }
  return items;
}

export async function fetchUsage({ startTime, endTime, keyId = "", model = "", endpoint = "", signal } = {}) {
  return fetchAll((limit, offset) => {
    const sp = new URLSearchParams({
      start_time: String(startTime),
      end_time: String(endTime),
      limit: String(limit),
      offset: String(offset),
    });
    if (keyId) sp.set("key_id", keyId);
    if (model) sp.set("model", model);
    if (endpoint) sp.set("endpoint", endpoint);
    return { base: "usage", query: sp.toString() };
  }, signal);
}

export async function fetchKeys({ signal } = {}) {
  return fetchAll(
    (limit, offset) => ({ base: "keys", query: `limit=${limit}&offset=${offset}` }),
    signal
  );
}

export async function fetchModels({ signal } = {}) {
  const data = await request(`${API_ROOT}/models`, { signal });
  return Array.isArray(data?.data) ? data.data : [];
}

export async function fetchMe({ signal } = {}) {
  return request(`${API_ROOT}/me`, { signal });
}

// Identité de l'organisation (/v1/organizations/me).
export async function fetchOrganization({ signal } = {}) {
  return request(`${API_ROOT}/organizations/me`, { signal });
}

// Configuration locale du proxy ({ app, writeEnabled }).
export async function fetchConfig({ signal } = {}) {
  return request(`${API_ROOT}/config`, { signal });
}

// Plafonds par routeur (/v1/limits) : {router_id (numérique), model, limits:[{type,value,remaining}]}.
export async function fetchLimits({ signal } = {}) {
  const data = await request(`${API_ROOT}/limits`, { signal });
  return Array.isArray(data?.data) ? data.data : [];
}

/* ---------------- Bibliothèque RAG (lecture seule) ---------------- */

// Collections accessibles — page unique plafonnée à 100, triées par nom.
export async function fetchCollections({ signal } = {}) {
  const data = await request(`${API_ROOT}/collections?limit=100&order_by=name&offset=0`, { signal });
  return {
    items: Array.isArray(data?.data) ? data.data : [],
    total: typeof data?.total === "number" ? data.total : null,
  };
}

// Documents d'une collection — pages de 100, plafonnées (les collections géantes
// type Légifrance font des centaines de milliers de documents).
export async function fetchDocumentsPage(collectionId, { offset = 0, limit = 100, signal } = {}) {
  const query = `collection_id=${encodeURIComponent(collectionId)}&limit=${limit}&offset=${offset}`;
  const data = await request(`${API_ROOT}/documents?${query}`, { signal });
  return {
    items: Array.isArray(data?.data) ? data.data : [],
    total: typeof data?.total === "number" ? data.total : null,
  };
}

// Chunks d'un document (max 10 pages × 100 unités).
export async function fetchDocumentChunks(documentId, { signal } = {}) {
  return fetchAll(
    (limit, offset) => ({
      base: `documents/${encodeURIComponent(documentId)}/chunks`,
      query: `limit=${limit}&offset=${offset}`,
    }),
    signal,
    { maxPages: 10 }
  );
}

/* ---------------- Statut opérationnel ---------------- */

export async function fetchHealth({ signal } = {}) {
  return request(`${API_ROOT}/health`, { signal });
}

export async function fetchHealthModels({ signal } = {}) {
  const data = await request(`${API_ROOT}/health/models`, { signal });
  return { items: Array.isArray(data?.data) ? data.data : [] };
}

// /metrics (texte brut Prometheus). 401/403 possibles selon le rôle de la clé :
// l'appelant gère lui-même l'affichage, on renvoie le corps brut + le statut.
export async function fetchMetrics({ signal } = {}) {
  try {
    const res = await fetch(`${API_ROOT}/metrics`, { signal });
    return { ok: res.ok, status: res.status, content: await res.text() };
  } catch (err) {
    if (err.name === "AbortError") throw err;
    return { ok: false, status: 0, content: err.message };
  }
}

/* ---------------- Écriture des clefs (le proxy tranche selon ALBERT_ALLOW_WRITE) ---------------- */

export async function createKey(payload, { signal } = {}) {
  return request(`${API_ROOT}/keys`, { method: "POST", body: payload, signal });
}

export async function updateKey(id, patch, { signal } = {}) {
  return request(`${API_ROOT}/keys/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: patch,
    signal,
  });
}

export async function deleteKey(id, { signal } = {}) {
  return request(`${API_ROOT}/keys/${encodeURIComponent(id)}`, { method: "DELETE", signal });
}
