// Logique pure de l'onglet « Répartition » : agrégations des buckets /usage
// par clef API puis par modèle, construction de la série quotidienne empilée,
// tris et pourcentages. Aucun rendu React ici — uniquement des fonctions
// testables unitairement.

function toNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

export function sumTokens(buckets) {
  return (buckets || []).reduce((acc, b) => acc + toNumber(b?.total_tokens), 0);
}

export function sumRequests(buckets) {
  return (buckets || []).reduce((acc, b) => acc + toNumber(b?.requests), 0);
}

// Clé de jour calendaire locale (YYYY-MM-DD), identique à usageSeries.js.
function dayKey(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

// Timestamp (secondes) du début de la journée calendaire locale.
function dayStartSeconds(tsSeconds) {
  const d = new Date(tsSeconds * 1000);
  const start = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.floor(start.getTime() / 1000);
}

// Regroupe les buckets d'une clef par jour calendaire (Map jour -> total_tokens).
export function groupDailyBuckets(buckets) {
  const map = new Map();
  for (const b of buckets || []) {
    const s = toNumber(b?.start_time);
    if (s <= 0) continue;
    const k = dayKey(new Date(s * 1000));
    map.set(k, (map.get(k) || 0) + toNumber(b?.total_tokens));
  }
  return map;
}

/**
 * Rattache les résultats « un appel par clef » en lignes triées par tokens
 * décroissant. Ne conserve que les clefs réellement actives sur la période
 * (tokens ou requêtes > 0) ; les appels en échec sont marqués `failed: true`.
 *
 * @param {Array} results [{ keyId, name, ok, buckets }]
 * @returns {Array} [{ keyId, name, tokens, requests, failed }] trié par tokens décroissant.
 */
export function aggregateByKey(results) {
  return (results || [])
    .map((r) => ({
      keyId: r.keyId,
      name: r.name || r.keyId,
      tokens: r.ok ? sumTokens(r.buckets) : 0,
      requests: r.ok ? sumRequests(r.buckets) : 0,
      failed: !r.ok,
    }))
    .filter((r) => r.tokens + r.requests > 0)
    .sort((a, b) => b.tokens - a.tokens);
}

/**
 * Ne garde que les n premiers éléments d'une liste triée et regroupe le reste
 * dans une ligne « Autres … » (id "__other__"), ce qui évite des graphiques
 * saturés quand il y a beaucoup de clefs.
 */
export function topNWithOther(items, n) {
  const list = items || [];
  if (list.length <= n) return list;
  const top = list.slice(0, n);
  const rest = list.slice(n);
  const other = rest.reduce(
    (acc, r) => {
      acc.tokens += r.tokens;
      acc.requests += r.requests;
      return acc;
    },
    { keyId: "__other__", name: "Autres clés", tokens: 0, requests: 0, failed: rest.some((r) => r.failed) }
  );
  return [...top, other];
}

/**
 * Construit la série quotidienne empilée par clef : un point par jour calendaire
 * de la période, avec une propriété par clef (ou "__other__") contenant ses
 * tokens, plus un total. Les jours sans activité restent à zéro.
 *
 * @param {Array} dayEntries [{ keyId, tokensByDay: Map }]
 * @param {{startTime:number, endTime:number}} period Bornes (Unix secondes).
 * @returns {Array} [{ start_time, label, [keyId]: tokens, __other__?, total }]
 */
export function buildDailyStackByKey(dayEntries, { startTime, endTime }) {
  const out = [];
  const cursor = new Date(dayStartSeconds(startTime) * 1000);
  const stop = dayStartSeconds(endTime || Date.now() / 1000);

  for (let guard = 0; cursor.getTime() / 1000 <= stop && guard <= 3660; guard += 1) {
    const ts = Math.floor(cursor.getTime() / 1000);
    const point = { start_time: ts, total: 0 };
    for (const entry of dayEntries || []) {
      const v = entry.tokensByDay.get(dayKey(cursor)) || 0;
      point[entry.keyId] = v;
      point.total += v;
    }
    out.push(point);
    cursor.setDate(cursor.getDate() + 1);
  }
  return out;
}

/**
 * Rattache les résultats « un appel par (clef, modèle) » en entrées par clef,
 * chacune avec sa liste de modèles triée par tokens décroissant.
 *
 * @param {Array} resultsByKey [{ keyId, name, results: [{ model, ok, buckets }] }]
 * @returns {Array} [{ keyId, name, total, models: [{ model, tokens, requests, failed }], failedModels }]
 */
export function aggregateByModel(resultsByKey) {
  return (resultsByKey || []).map((entry) => {
    const okResults = entry.results.filter((r) => r.ok);
    const models = entry.results
      .filter((r) => r.ok)
      .map((r) => ({
        model: r.model,
        tokens: sumTokens(r.buckets),
        requests: sumRequests(r.buckets),
        failed: false,
      }))
      .filter((m) => m.tokens + m.requests > 0)
      .sort((a, b) => b.tokens - a.tokens);
    const failedModels = entry.results.filter((r) => !r.ok).map((r) => r.model);
    return {
      keyId: entry.keyId,
      name: entry.name,
      total: okResults.reduce((acc, r) => acc + sumTokens(r.buckets), 0),
      models,
      failedModels,
    };
  });
}

/** Pourcentage d'une part sur un total (0 si le total est nul ou non fini). */
export function toPercent(part, total) {
  const t = toNumber(total);
  if (t <= 0) return 0;
  return (toNumber(part) / t) * 100;
}
