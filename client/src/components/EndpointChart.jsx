import { useState } from "react";
import { Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { fetchUsage } from "../api.js";
import { formatCompact, formatNumber } from "../format.js";

const PALETTE = ["#0e5aa7", "#5f9ed6", "#2f9e8f", "#b980e0", "#e0a03c", "#7a8ea6"];

const SHORT_NAMES = {
  "/v1/chat/completions": "Chat",
  "/v1/embeddings": "Embeddings",
  "/v1/ocr": "OCR",
  "/v1/rerank": "Re-rank",
  "/v1/audio/transcriptions": "Audio",
  "/v1/search": "Search",
};

export default function EndpointChart({ period, keyId, model, endpointActive, endpoints = [] }) {
  const [rows, setRows] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [computedLabel, setComputedLabel] = useState("");

  async function compute() {
    if (endpointActive || endpoints.length === 0) return;
    const now = Date.now();
    const endTime = Math.floor(now / 1000);
    const startTime = Math.floor((now - period * 86_400_000) / 1000);
    setLoading(true);
    setError(null);
    try {
      const results = await Promise.allSettled(
        endpoints.map((ep) => fetchUsage({ startTime, endTime, keyId, model, endpoint: ep }))
      );
      const computed = results.map((r, i) => {
        const buckets = r.status === "fulfilled" ? r.value : [];
        const sum = (k) => buckets.reduce((a, b) => a + (Number(b?.[k]) || 0), 0);
        return {
          name: endpoints[i],
          short: SHORT_NAMES[endpoints[i]] ?? endpoints[i].replace("/v1/", ""),
          tokens: sum("total_tokens"),
          requests: sum("requests"),
          failed: r.status === "rejected",
        };
      });
      setRows(computed.sort((a, b) => b.tokens - a.tokens));
      const days = Math.floor((endTime - startTime) / 86_400);
      setComputedLabel(`Répartition calculée à l'instant, sur la période sélectionnée (${days} j).`);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="card" aria-label="Répartition par endpoint">
      <div className="endpoint-header">
        <div>
          <h2>Répartition des tokens par endpoint</h2>
          {rows ? (
            <p className="muted status-time">{computedLabel}</p>
          ) : (
            <p className="note endpoint-hint">
              Graphique optionnel : un appel supplémentaire par endpoint est nécessaire
              (chargé uniquement si vous cliquez « Calculer »).
            </p>
          )}
        </div>
        <button
          type="button"
          className="refresh-button"
          onClick={compute}
          disabled={loading || endpointActive}
        >
          {loading ? "Calcul en cours…" : rows ? "↻ Recalculer" : "Calculer la répartition"}
        </button>
      </div>

      {endpointActive && (
        <p className="note">
          Le filtre « Endpoint » est actif : la répartition serait réduite à un seul endpoint.
          Retirez le filtre pour répartir sur l'ensemble.
        </p>
      )}

      {error && (
        <p className="inline-error" role="alert">
          {error.message}
        </p>
      )}

      {rows &&
        (() => {
          const pieData = rows
            .filter((r) => r.tokens + r.requests > 0)
            .map((r) => ({ ...r, value: r.tokens }));
          const total = pieData.reduce((a, r) => a + r.tokens, 0);
          const hasFailed = rows.some((r) => r.failed);
          return (
            <>
              {hasFailed && (
                <p className="inline-error">Certains endpoints n'ont pas répondu à l'appel.</p>
              )}
              {pieData.length === 0 ? (
                <p className="empty-state">
                  Aucune consommation détectée sur la période pour ces endpoints.
                </p>
              ) : (
                <div className="endpoint-layout">
                  <ResponsiveContainer width="100%" height={250}>
                    <PieChart>
                      <Pie
                        data={pieData}
                        dataKey="value"
                        nameKey="short"
                        cx="50%"
                        cy="50%"
                        outerRadius={90}
                        innerRadius={48}
                        paddingAngle={2}
                      >
                        {pieData.map((entry, idx) => (
                          <Cell key={entry.name} fill={PALETTE[idx % PALETTE.length]} />
                        ))}
                      </Pie>
                      <Tooltip
                        formatter={(value, _n, item) =>
                          `${formatCompact(value)} tokens (${(((item?.payload?.tokens || 0) / total) * 100).toFixed(1)} %)`
                        }
                      />
                      <Legend />
                    </PieChart>
                  </ResponsiveContainer>
                  <table className="data-table endpoint-table">
                    <thead>
                      <tr>
                        <th>Endpoint</th>
                        <th className="num">Tokens</th>
                        <th className="num">Requêtes</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r) => (
                        <tr key={r.name} className={r.failed ? "row-dim" : ""}>
                          <td>
                            <code className="model-id">{r.short}</code>
                          </td>
                          <td className="num">{formatNumber(r.tokens)}</td>
                          <td className="num">{formatNumber(r.requests)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          );
        })()}
    </section>
  );
}
