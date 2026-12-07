import { useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { fetchUsage } from "../api.js";
import {
  aggregateByKey,
  aggregateByModel,
  buildDailyStackByKey,
  groupDailyBuckets,
  toPercent,
  topNWithOther,
} from "../breakdown.js";
import { formatCompact, formatNumber } from "../format.js";

const PERIODS = [7, 30, 90, 365];
const BATCH = 6; // appels parallèles bornés vers le proxy
const MAX_STACK_KEYS = 8; // barres lisibles : 8 clefs + « Autres »

// Palette étendue partagée entre le donut des clefs, les barres empilées et les
// donuts « par modèle », pour que les couleurs restent cohérentes.
const PALETTE = [
  "#0e5aa7", "#2f9e8f", "#b980e0", "#e0a03c", "#5f9ed6",
  "#c0566b", "#7a8ea6", "#3fa34d", "#b15e2e", "#5b6ee0",
  "#c97b2d", "#7a52b3", "#1d7a8a", "#a04848", "#4a7dbd",
];

const shortDate = (ts) =>
  new Date(ts * 1000).toLocaleDateString("fr-FR", {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
  });

export default function DistributionPanel({ keys = [], models = [], period, onPeriodChange }) {
  const [keyRows, setKeyRows] = useState(null); // répartition par clef (triée)
  const [dailyStack, setDailyStack] = useState(null); // série journalière empilée
  const [modelBreakdown, setModelBreakdown] = useState(null); // par clef -> modèles
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [progress, setProgress] = useState("");
  const [reloadToken, setReloadToken] = useState(0);


  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let cancelled = false;

    async function run() {
      setLoading(true);
      setError(null);
      setKeyRows(null);
      setDailyStack(null);
      setModelBreakdown(null);

      const now = Date.now();
      const endTime = Math.floor(now / 1000);
      const startTime = Math.floor((now - period * 86_400_000) / 1000);

      // Étape 1 — un appel /usage par clef, en lots parallèles bornés.
      const items = keys.map((k) => ({
        keyId: String(k?.id),
        name: k?.name || String(k?.id),
      }));
      if (items.length === 0) {
        setLoading(false);
        return;
      }

      const keyResults = [];
      for (let i = 0; i < items.length && !signal.aborted; i += BATCH) {
        const batch = items.slice(i, i + BATCH);
        const settled = await Promise.allSettled(
          batch.map((it) => fetchUsage({ startTime, endTime, keyId: it.keyId, signal }))
        );
        settled.forEach((r, idx) => {
          const ok = r.status === "fulfilled";
          keyResults.push({
            keyId: batch[idx].keyId,
            name: batch[idx].name,
            ok,
            buckets: ok ? r.value : [],
          });
        });
        setProgress(`Répartition par clé : ${keyResults.length}/${items.length}`);
      }
      if (signal.aborted || cancelled) return;

      const sorted = aggregateByKey(keyResults);
      setKeyRows(sorted);
      if (sorted.length === 0) {
        setProgress("");
        setLoading(false);
        return; // aucune activité sur la période : rien d'autre à calculer
      }

      // Étape 1 bis — série journalière empilée (top N + « Autres »).
      const byId = new Map(keyResults.filter((r) => r.ok).map((r) => [r.keyId, r.buckets]));
      const stackItems = topNWithOther(sorted, MAX_STACK_KEYS);
      const included = new Set(stackItems.map((s) => s.keyId));
      const dayEntries = stackItems.map((item) => {
        if (item.keyId === "__other__") {
          const merged = new Map();
          for (const r of keyResults) {
            if (included.has(r.keyId) || !r.ok) continue;
            for (const [d, v] of groupDailyBuckets(r.buckets)) {
              merged.set(d, (merged.get(d) || 0) + v);
            }
          }
          return { keyId: item.keyId, tokensByDay: merged };
        }
        return { keyId: item.keyId, tokensByDay: groupDailyBuckets(byId.get(item.keyId)) };
      });
      setDailyStack(buildDailyStackByKey(dayEntries, { startTime, endTime }));

      // Étape 2 — ventilation par modèle pour chaque clef active.
      const active = sorted.filter((r) => r.tokens + r.requests > 0);
      const catalog = models.map((m) => String(m?.id)).filter(Boolean);
      const modelResults = [];
      if (active.length > 0 && catalog.length > 0) {
        for (let ki = 0; ki < active.length && !signal.aborted; ki += 1) {
          const key = active[ki];
          const perModel = [];
          for (let mi = 0; mi < catalog.length && !signal.aborted; mi += BATCH) {
            const batch = catalog.slice(mi, mi + BATCH);
            const settled = await Promise.allSettled(
              batch.map((mid) =>
                fetchUsage({ startTime, endTime, keyId: key.keyId, model: mid, signal })
              )
            );
            settled.forEach((r, idx) => {
              const ok = r.status === "fulfilled";
              perModel.push({ model: batch[idx], ok, buckets: ok ? r.value : [] });
            });
            setProgress(
              `Ventilation par modèle : clef ${ki + 1}/${active.length}, modèle ${perModel.length}/${catalog.length}`
            );
          }
          if (signal.aborted || cancelled) return;
          modelResults.push({ keyId: key.keyId, name: key.name, results: perModel });
        }
      }
      if (signal.aborted || cancelled) return;

      setModelBreakdown(aggregateByModel(modelResults));
      setProgress("");
      setLoading(false);
    }

    run().catch((err) => {
      if (err?.name !== "AbortError" && !cancelled) setError(err);
      if (!signal.aborted) {
        setProgress("");
        setLoading(false);
      }
    });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [period, keys, models, reloadToken]);

  const stackItems = useMemo(() => (keyRows ? topNWithOther(keyRows, MAX_STACK_KEYS) : []), [keyRows]);
  // Points du graphique en barres : on ajoute le libellé de date (axe X).
  const chartData = useMemo(
    () => (dailyStack || []).map((p) => ({ ...p, label: shortDate(p.start_time) })),
    [dailyStack]
  );
  const pieData = useMemo(
    () =>
      keyRows
        ? keyRows
            .map((r) => ({ keyId: r.keyId, name: r.name, value: r.tokens, requests: r.requests }))
            .filter((d) => d.value > 0 || d.requests > 0)
        : [],
    [keyRows]
  );
  const failedCount = useMemo(() => (keyRows ? keyRows.filter((r) => r.failed).length : 0), [keyRows]);
  const totalKeyTokens = useMemo(
    () => (keyRows ? keyRows.reduce((a, r) => a + r.tokens, 0) : 0),
    [keyRows]
  );
  const totalKeyRequests = useMemo(
    () => (keyRows ? keyRows.reduce((a, r) => a + r.requests, 0) : 0),
    [keyRows]
  );

  const periodSelector = (
    <div className="distribution-toolbar card">
      <fieldset className="period-buttons">
        <legend>Période</legend>
        {PERIODS.map((p) => (
          <button
            key={p}
            type="button"
            className={p === period ? "active" : ""}
            onClick={() => onPeriodChange(p)}
          >
            {p} j
          </button>
        ))}
      </fieldset>
      <p className="muted status-time">
        {loading
          ? progress || "Calcul en cours…"
          : "Répartition calculée à l'instant, sur la période sélectionnée (tous les graphiques de cet onglet)."}
      </p>
    </div>
  );

  return (
    <div className="distribution-panel">
      {periodSelector}

      {loading && (
        <div className="loading-box">
          <div className="spinner" aria-hidden="true" />
          <p>Calcul de la répartition…</p>
          {progress && <p className="muted status-time">{progress}</p>}
        </div>
      )}

      {!loading && error && (
        <section className="card" aria-label="Erreur de répartition">
          <h2>Répartition</h2>
          <p className="inline-error" role="alert">
            {error.message}
          </p>
          <button
            type="button"
            className="refresh-button"
            onClick={() => setReloadToken((t) => t + 1)}
          >
            Réessayer
          </button>
        </section>
      )}

      {!loading && !error && keyRows && keyRows.length === 0 && (
        <section className="card" aria-label="Répartition">
          <h2>Répartition</h2>
          <p className="empty-state">
            Aucune activité détectée sur la période pour les clefs du compte.
          </p>
        </section>
      )}

      {!loading && !error && keyRows && keyRows.length > 0 && (
        <>
  <section className="card" aria-label="Répartition des tokens par clé">
    <div className="endpoint-header">
      <div>
        <h2>Répartition des tokens par clé</h2>
        <p className="note endpoint-hint">
          Total : {formatNumber(totalKeyTokens)} tokens · {formatNumber(totalKeyRequests)} requêtes
          sur {period} jours.
        </p>
      </div>
    </div>

    {failedCount > 0 && (
      <p className="inline-error">
        {failedCount} clef(s) n'ont pas répondu à l'appel de répartition (comptées à zéro).
      </p>
    )}

    <div className="endpoint-layout">
      {/* outerRadius en % : Recharts le borne à min(largeur, hauteur utile)/2,
          donc le donut rétrécit si la légende passe sur plusieurs lignes au
          lieu de déborder et d'être tronqué par le haut. */}
      <ResponsiveContainer width="100%" height={300}>
        <PieChart>
          <Pie
            data={pieData}
            dataKey="value"
            nameKey="name"
            cx="50%"
            cy="50%"
            outerRadius="94%"
            innerRadius="52%"
            paddingAngle={2}
          >
            {pieData.map((entry, idx) => (
              <Cell key={entry.keyId} fill={PALETTE[idx % PALETTE.length]} />
            ))}
          </Pie>
          <Tooltip
            formatter={(value, _n, item) =>
              `${formatNumber(value)} tokens (${toPercent(item?.payload?.value, totalKeyTokens).toFixed(1)} %)`
            }
          />
          <Legend
            iconType="circle"
            iconSize={10}
            wrapperStyle={{ fontSize: 12, lineHeight: "18px", paddingTop: 6 }}
          />
        </PieChart>
      </ResponsiveContainer>

      <table className="data-table endpoint-table">
        <thead>
          <tr>
            <th>Clé</th>
            <th className="num">Tokens</th>
            <th className="num">%</th>
            <th className="num">Requêtes</th>
          </tr>
        </thead>
        <tbody>
          {pieData.map((r) => (
            <tr key={r.keyId}>
              <td>
                <code className="key-id">{r.name}</code>
              </td>
              <td className="num">{formatNumber(r.value)}</td>
              <td className="num">{toPercent(r.value, totalKeyTokens).toFixed(1)} %</td>
              <td className="num">{formatNumber(r.requests)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th>Total</th>
            <th className="num">{formatNumber(totalKeyTokens)}</th>
            <th className="num">100 %</th>
            <th className="num">{formatNumber(totalKeyRequests)}</th>
          </tr>
        </tfoot>
      </table>
    </div>
  </section>
  {period < 365 ? (
    <section className="card" aria-label="Tokens par jour et par clé">
      <h2>Tokens par jour et par clé</h2>
      {stackItems.some((s) => s.keyId === "__other__") && (
        <p className="note">
          Les {MAX_STACK_KEYS} clefs les plus actives sont affichées, les autres sont regroupées en
          « Autres clés » pour rester lisible.
        </p>
      )}
      <ResponsiveContainer width="100%" height={330}>
        <BarChart data={chartData} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#dde4ec" />
          <XAxis dataKey="label" tick={{ fontSize: 12, fill: "#5f6f7d" }} minTickGap={32} />
          <YAxis
            tickFormatter={(v) => formatCompact(v)}
            tick={{ fontSize: 12, fill: "#5f6f7d" }}
            width={64}
          />
          <Tooltip
            cursor={{ fill: "rgba(14, 90, 167, 0.08)" }}
            formatter={(value, name, item) => {
              const dayTotal = item?.payload?.total || 0;
              const pct = dayTotal > 0 ? ((Number(value) || 0) / dayTotal) * 100 : 0;
              return `${formatNumber(value)} tokens (${pct.toFixed(1)} % du jour)`;
            }}
            labelFormatter={(label) => `Date : ${label}`}
          />
          <Legend />
          {stackItems.map((item, idx) => (
            <Bar
              key={item.keyId}
              dataKey={item.keyId}
              name={item.name}
              stackId="keys"
              fill={PALETTE[idx % PALETTE.length]}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </section>
  ) : (
    <section className="card" aria-label="Tokens par jour et par clé">
      <h2>Tokens par jour et par clé</h2>
      <p className="note">
        Les barres quotidiennes sont masquées pour la période 365 jours : trop de jours pour rester
        lisible. Le camembert « Répartition des tokens par clé » ci-dessus donne la répartition
        globale sur la période.
      </p>
    </section>
  )}
  <section className="card" aria-label="Par clé : répartition par modèle">
    <h2>Par clé : répartition par modèle</h2>
    {!modelBreakdown || modelBreakdown.length === 0 ? (
      <p className="empty-state">
        Aucune ventilation par modèle disponible (défaut de clef active ou de catalogue de modèles).
      </p>
    ) : (
      <div className="distribution-grid">
        {modelBreakdown.map((key) => {
          const modelsData = key.models
            .map((m) => ({ ...m, value: m.tokens }))
            .filter((m) => m.value > 0);
          return (
            <div key={key.keyId} className="distribution-key-card">
              <div className="distribution-key-head">
                <strong className="distribution-key-name" title={key.keyId}>
                  {key.name}
                </strong>
                <span className="muted status-time">{formatNumber(key.total)} tokens</span>
              </div>

              {key.failedModels.length > 0 && (
                <p className="inline-error distribution-inline-error">
                  {key.failedModels.length} modèle(s) sans réponse à l'appel.
                </p>
              )}

              {modelsData.length === 0 ? (
                <p className="muted distribution-none">Aucun modèle avec activité.</p>
              ) : (
                <>
                  <ResponsiveContainer width="100%" height={180}>
                    <PieChart>
                      <Pie
                        data={modelsData}
                        dataKey="value"
                        nameKey="model"
                        cx="50%"
                        cy="50%"
                        outerRadius="85%"
                        innerRadius="40%"
                        paddingAngle={2}
                      >
                        {modelsData.map((m, idx) => (
                          <Cell key={m.model} fill={PALETTE[idx % PALETTE.length]} />
                        ))}
                      </Pie>
                      <Tooltip
                        formatter={(value, _n, item) =>
                          `${formatNumber(value)} tokens (${toPercent(item?.payload?.value, key.total).toFixed(1)} %)`
                        }
                      />
                    </PieChart>
                  </ResponsiveContainer>
                  <ul className="distribution-model-list">
                    {modelsData.map((m) => (
                      <li key={m.model}>
                        <code className="model-id" title={m.model}>
                          {m.model}
                        </code>
                        <span className="num">{formatNumber(m.tokens)}</span>
                        <span className="num muted">{toPercent(m.value, key.total).toFixed(1)} %</span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          );
        })}
      </div>
    )}
  </section>
        </>
      )}
    </div>
  );
}


