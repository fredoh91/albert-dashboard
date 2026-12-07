import { useEffect, useMemo, useState } from "react";
import {
  fetchConfig,
  fetchKeys,
  fetchLimits,
  fetchMe,
  fetchModels,
  fetchOrganization,
  fetchUsage,
} from "./api.js";
import EndpointChart from "./components/EndpointChart.jsx";
import DistributionPanel from "./components/DistributionPanel.jsx";
import Filters from "./components/Filters.jsx";
import Header from "./components/Header.jsx";
import KeysTable from "./components/KeysTable.jsx";
import KpiCards from "./components/KpiCards.jsx";
import LibraryPanel from "./components/LibraryPanel.jsx";
import LimitsTable from "./components/LimitsTable.jsx";
import ModelsTable from "./components/ModelsTable.jsx";
import StatusPanel from "./components/StatusPanel.jsx";
import Tabs from "./components/Tabs.jsx";
import UsageChart from "./components/UsageChart.jsx";
import UsageTable from "./components/UsageTable.jsx";

const ENDPOINTS = [
  "/v1/chat/completions",
  "/v1/embeddings",
  "/v1/ocr",
  "/v1/rerank",
  "/v1/audio/transcriptions",
  "/v1/search",
];

export default function App() {
  const [me, setMe] = useState(null);
  const [org, setOrg] = useState(null);
  const [config, setConfig] = useState(null);
  const [keys, setKeys] = useState([]);
  const [models, setModels] = useState([]);
  const [limits, setLimits] = useState([]);
  const [usage, setUsage] = useState([]);

  const [period, setPeriod] = useState(30);
  // Période propre à l'onglet « Répartition », indépendante du filtre Tokens.
  const [distributionPeriod, setDistributionPeriod] = useState(30);
  const [keyId, setKeyId] = useState("");
  const [model, setModel] = useState("");
  const [endpoint, setEndpoint] = useState("");
  const [tab, setTab] = useState("tokens");

  const [metaLoading, setMetaLoading] = useState(true);
  const [usageLoading, setUsageLoading] = useState(true);
  const [error, setError] = useState(null);
  // Trois jetons de rechargement distincts : rejouer l'un rejoue UNIQUEMENT son
  // effet (métadonnées, clefs API ou consommation), sans toucher aux autres.
  const [metaReloadToken, setMetaReloadToken] = useState(0);
  const [usageReloadToken, setUsageReloadToken] = useState(0);
  const [keysReloadToken, setKeysReloadToken] = useState(0);

  // Métadonnées (hors clefs) chargées au démarrage : identité, organisation,
  // configuration locale (écriture autorisée ?), catalogue et limites/routeurs.
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setMetaLoading(true);
    setError(null);

    Promise.all([
      fetchMe({ signal }),
      fetchOrganization({ signal }),
      fetchConfig({ signal }),
      fetchModels({ signal }),
      fetchLimits({ signal }),
    ])
      .then(([meData, orgData, configData, modelsData, limitsData]) => {
        setMe(meData);
        setOrg(orgData);
        setConfig(configData);
        setModels(modelsData);
        setLimits(limitsData);
      })
      .catch((err) => {
        if (err.name !== "AbortError") setError(err);
      })
      .finally(() => {
        if (!signal.aborted) setMetaLoading(false);
      });

    return () => controller.abort();
  }, [metaReloadToken]);

  // Clefs API — effet dédié, pour pouvoir les recharger seules après une
  // création / révocation sans recharger identité, modèles, etc.
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    fetchKeys({ signal })
      .then((keysData) => {
        setKeys(keysData);
        setError(null);
      })
      .catch((err) => {
        if (err.name !== "AbortError") setError(err);
      });

    return () => controller.abort();
  }, [keysReloadToken]);

  // Consommation — rechargée à chaque changement de filtre.
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setUsageLoading(true);
    setUsage([]);
    setError(null);

    const now = Date.now();
    const endTime = Math.floor(now / 1000);
    const startTime = Math.floor((now - period * 86_400_000) / 1000);

    fetchUsage({ startTime, endTime, keyId, model, endpoint, signal })
      .then(setUsage)
      .catch((err) => {
        if (err.name !== "AbortError") setError(err);
      })
      .finally(() => {
        if (!signal.aborted) setUsageLoading(false);
      });

    return () => controller.abort();
  }, [period, keyId, model, endpoint, usageReloadToken]);

  const totals = useMemo(() => {
    const sum = (key) => usage.reduce((acc, b) => acc + (Number(b[key]) || 0), 0);
    return {
      totalTokens: sum("total_tokens"),
      totalPrompt: sum("prompt_tokens"),
      totalCompletion: sum("completion_tokens"),
      totalRequests: sum("requests"),
      activeDays: usage.filter((b) => (Number(b.total_tokens) || 0) > 0).length,
      cost: usage.reduce((acc, b) => acc + (Number(b.cost) || 0), 0),
    };
  }, [usage]);

  // « Réessayer » (bannière d'erreur) : rejoue tout — métadonnées, clefs et consommation.
  const handleRetry = () => {
    setMetaReloadToken((t) => t + 1);
    setUsageReloadToken((t) => t + 1);
    setKeysReloadToken((t) => t + 1);
  };

  // « Rafraîchir » (barre de filtres) : rejoue UNIQUEMENT la consommation,
  // donc les graphs, les KPI et le tableau — sans recharger les métadonnées.
  const handleRefresh = () => setUsageReloadToken((t) => t + 1);

  // Après une création / révocation de clef réussie, on recharge UNIQUEMENT
  // la liste des clefs (pas l'identité, les modèles, ni la consommation).
  const handleKeysChanged = () => setKeysReloadToken((t) => t + 1);

  const writeEnabled = Boolean(config?.writeEnabled);

  return (
    <div className="app">
      <Header me={me} org={org} loading={metaLoading} />

      {error && (
        <div className="error-banner" role="alert">
          <div>
            <strong>Erreur :</strong> {error.message}
          </div>
          <button type="button" onClick={handleRetry}>
            Réessayer
          </button>
        </div>
      )}

      <main>
        <Tabs
          active={tab}
          onChange={setTab}
          counts={{
            tokens: usage.length,
            distribution: keys.length,
            keys: keys.length,
            limits: limits.length,
            models: models.length,
          }}
        />

        <section
          className={tab === "tokens" ? "tab-panel" : "tab-panel hidden"}
          aria-hidden={tab !== "tokens"}
        >
          <Filters
            period={period}
            onPeriodChange={setPeriod}
            keys={keys}
            keyId={keyId}
            onKeyChange={setKeyId}
            models={models}
            model={model}
            onModelChange={setModel}
            endpoints={ENDPOINTS}
            endpoint={endpoint}
            onEndpointChange={setEndpoint}
            onRefresh={handleRefresh}
            disabled={usageLoading}
          />

          {usageLoading ? (
            <div className="loading-box">
              <div className="spinner" aria-hidden="true" />
              <p>Rechargement de la consommation…</p>
            </div>
          ) : (
            <>
              <KpiCards totals={totals} />
              <UsageChart data={usage} period={period} />
              <EndpointChart
                period={period}
                keyId={keyId}
                model={model}
                endpointActive={endpoint !== ""}
                endpoints={ENDPOINTS}
              />
              <UsageTable data={usage} totals={totals} />
            </>
          )}
        </section>

        <section
          className={tab === "distribution" ? "tab-panel" : "tab-panel hidden"}
          aria-hidden={tab !== "distribution"}
        >
          {/* Montage conditionnel : évite les dizaines d'appels /usage tant que
              l'onglet Répartition n'est pas affiché. */}
          {tab === "distribution" && (
            <DistributionPanel
              keys={keys}
              models={models}
              period={distributionPeriod}
              onPeriodChange={setDistributionPeriod}
            />
          )}
        </section>

        <section
          className={tab === "keys" ? "tab-panel" : "tab-panel hidden"}
          aria-hidden={tab !== "keys"}
        >
          {metaLoading ? (
            <div className="loading-box">
              <div className="spinner" aria-hidden="true" />
              <p>Chargement des clefs…</p>
            </div>
          ) : (
            <KeysTable
              keys={keys}
              selectedKeyId={keyId}
              onSelectKey={setKeyId}
              writeEnabled={writeEnabled}
              onKeysChanged={handleKeysChanged}
            />
          )}
        </section>

        <section
          className={tab === "limits" ? "tab-panel" : "tab-panel hidden"}
          aria-hidden={tab !== "limits"}
        >
          {metaLoading ? (
            <div className="loading-box">
              <div className="spinner" aria-hidden="true" />
              <p>Chargement des limites…</p>
            </div>
          ) : (
            <LimitsTable limits={limits} />
          )}
        </section>

        <section
          className={tab === "models" ? "tab-panel" : "tab-panel hidden"}
          aria-hidden={tab !== "models"}
        >
          {metaLoading ? (
            <div className="loading-box">
              <div className="spinner" aria-hidden="true" />
              <p>Chargement du catalogue…</p>
            </div>
          ) : (
            <ModelsTable models={models} />
          )}
        </section>

        <section
          className={tab === "library" ? "tab-panel" : "tab-panel hidden"}
          aria-hidden={tab !== "library"}
        >
          <LibraryPanel />
        </section>

        <section
          className={tab === "status" ? "tab-panel" : "tab-panel hidden"}
          aria-hidden={tab !== "status"}
        >
          <StatusPanel />
        </section>
      </main>
    </div>
  );
}
