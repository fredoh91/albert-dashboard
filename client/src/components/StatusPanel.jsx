import { useCallback, useEffect, useState } from "react";
import { fetchHealth, fetchHealthModels, fetchMetrics } from "../api.js";

// Statut /health : ok → badge vert, sinon ambre.
function healthBadge(status) {
  if (!status) return { cls: "unknown", label: "Inconnu" };
  if (String(status).toLowerCase() === "ok") return { cls: "green", label: "OK" };
  return { cls: "amber", label: String(status) };
}

function modelStatusBadge(status) {
  const s = String(status ?? "").toLowerCase();
  if (s === "green") return { cls: "green", label: "Opérationnel" };
  if (s === "amber" || s === "degraded") return { cls: "amber", label: "Dégradé" };
  if (s === "red" || s === "down") return { cls: "red", label: "Inaccessible" };
  return { cls: "unknown", label: status || "—" };
}

export default function StatusPanel() {
  const [health, setHealth] = useState(null);
  const [modelHealth, setModelHealth] = useState([]);
  const [metrics, setMetrics] = useState({ ok: null, status: 0, content: "" });
  const [lastRefresh, setLastRefresh] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setLoading(true);
    setError(null);
    setLastRefresh(new Date());

    // Les métriques (/metrics) échouent selon le rôle de la clé : elles sont
    // tolérées (401/403 = droits insuffisants), pas les deux autres.
    Promise.allSettled([
      fetchHealth({ signal }),
      fetchHealthModels({ signal }),
      fetchMetrics({ signal }),
    ])
      .then(([h, hm, m]) => {
        setHealth(h.status === "fulfilled" ? h.value : null);
        setModelHealth(hm.status === "fulfilled" ? hm.value.items : []);
        if (m.status === "fulfilled") setMetrics(m.value);
        else if (m.reason?.name !== "AbortError")
          setMetrics({ ok: false, status: 0, content: m.reason.message });

        const hardFailures = [h, hm].filter(
          (r) => r.status === "rejected" && r.reason?.name !== "AbortError"
        );
        if (hardFailures.length) setError(hardFailures[0].reason);
      })
      .finally(() => {
        if (!signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const hb = healthBadge(health?.status);
  const refreshLabel = lastRefresh
    ? lastRefresh.toLocaleTimeString("fr-FR")
    : "…";

  return (
    <>
      <section className="card" aria-label="État de l'API">
        <div className="status-row">
          <div>
            <h2>État de l'API Albert</h2>
            <p className="status-line">
              <span className={`status-dot ${hb.cls}`} aria-hidden="true" />
              <strong>{hb.label}</strong>
              {health?.version && <span className="muted"> · v{health.version}</span>}
            </p>
          </div>
          <div className="status-actions">
            <button type="button" className="refresh-button" onClick={load} disabled={loading}>
              ↻ Actualiser
            </button>
            <span className="muted status-time">
              Dernière vérification : {refreshLabel}
            </span>
          </div>
        </div>
        {error && (
          <p className="inline-error" role="alert">
            <strong>Erreur :</strong> {error.message}
          </p>
        )}
      </section>

      <section className="card table-card" aria-label="Santé des modèles">
        <h2>Santé des modèles</h2>
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>Modèle</th>
                <th>Statut</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={2} className="empty-state">Chargement…</td>
                </tr>
              ) : modelHealth.length === 0 ? (
                <tr>
                  <td colSpan={2} className="empty-state">
                    Aucun statut renvoyé par <code>/health/models</code>.
                  </td>
                </tr>
              ) : (
                modelHealth.map((m) => {
                  const badge = modelStatusBadge(m.status);
                  return (
                    <tr key={m.id}>
                      <td><code className="model-id">{m.id}</code></td>
                      <td><span className={`badge badge-${badge.cls}`}>{badge.label}</span></td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <p className="note">
          Source : <code>/health/models</code> — statut renvoyé par la plateforme pour chaque
          modèle (green / amber / red).
        </p>
      </section>
      <section className="card" aria-label="Métriques Prometheus">
        <h2>Métriques Prometheus</h2>
        {metrics.ok === true ? (
          <pre className="metrics-pre">{metrics.content}</pre>
        ) : (
          <p className="inline-error">
            {metrics.status === 403
              ? "Accès refusé : la clé API du serveur ne dispose pas des droits administrateur requis pour lire /metrics (HTTP 403)."
              : metrics.status === 401
                ? "Non authentifié : /metrics exige une clé API valide (HTTP 401)."
                : metrics.status === 404
                  ? "Endpoint /metrics indisponible sur ce déploiement."
                  : `Métriques indisponibles (${metrics.status || "pas de réponse"}).`}
          </p>
        )}
        <p className="note">
          Source : <code>/metrics</code> — exposé à la racine de la plateforme, réservé aux
          utilisateurs disposant de droits administrateur.
        </p>
      </section>
    </>
  );
}
