import { useEffect, useRef, useState } from "react";
import { fetchCollections, fetchDocumentChunks, fetchDocumentsPage } from "../api.js";
import { formatBytes, formatCompact } from "../format.js";

// Libellés & classes de visibilité d'une collection.
function visibilityOf(visibility) {
  const v = String(visibility ?? "").toLowerCase();
  if (v === "public") return { cls: "public", label: "Publique" };
  if (v === "private") return { cls: "private", label: "Privée" };
  if (v === "org" || v === "organization") return { cls: "org", label: "Organisation" };
  return { cls: "unknown", label: visibility || "—" };
}

export default function LibraryPanel() {
  const [collections, setCollections] = useState([]);
  const [collectionsTotal, setCollectionsTotal] = useState(null);
  const [libLoading, setLibLoading] = useState(true);
  const [libError, setLibError] = useState(null);

  const [selected, setSelected] = useState(null); // collection choisie
  const [docs, setDocs] = useState([]);
  const [docsTotal, setDocsTotal] = useState(null);
  const [docsOffset, setDocsOffset] = useState(0);
  const [docsLoading, setDocsLoading] = useState(false);
  const [docsError, setDocsError] = useState(null);

  const [activeDoc, setActiveDoc] = useState(null); // document dont on voit les chunks
  const [expandedChunk, setExpandedChunk] = useState(null);
  const [chunks, setChunks] = useState([]);
  const [chunksLoading, setChunksLoading] = useState(false);
  const [chunksError, setChunksError] = useState(null);

  // Séquentiel pour ignorer les réponses obsolètes (double-clic, changement rapide).
  const seqRef = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setLibLoading(true);
    setLibError(null);
    fetchCollections({ signal })
      .then((res) => {
        setCollections(res.items);
        setCollectionsTotal(res.total);
      })
      .catch((err) => {
        if (err.name !== "AbortError") setLibError(err);
      })
      .finally(() => {
        if (!signal.aborted) setLibLoading(false);
      });
    return () => controller.abort();
  }, []);

  async function loadDocuments(collectionId, reset) {
    const seq = ++seqRef.current;
    setDocsLoading(true);
    setDocsError(null);
    const offset = reset ? 0 : docsOffset;
    try {
      const res = await fetchDocumentsPage(collectionId, { offset });
      if (seq !== seqRef.current) return;
      setDocs((prev) => (reset ? res.items : [...prev, ...res.items]));
      setDocsTotal(res.total);
      setDocsOffset(offset + res.items.length);
    } catch (err) {
      if (seq === seqRef.current) setDocsError(err);
    } finally {
      if (seq === seqRef.current) setDocsLoading(false);
    }
  }

  function selectCollection(collection) {
    setActiveDoc(null);
    setChunks([]);
    setSelected(collection);
    loadDocuments(collection.id, true);
  }

  async function toggleChunks(doc) {
    if (activeDoc === doc.id) {
      setActiveDoc(null);
      setChunks([]);
      setExpandedChunk(null);
      return;
    }
    const seq = ++seqRef.current;
    setActiveDoc(doc.id);
    setChunksLoading(true);
    setChunksError(null);
    try {
      const items = await fetchDocumentChunks(doc.id);
      if (seq !== seqRef.current) return;
      setChunks(items);
    } catch (err) {
      if (seq === seqRef.current) setChunksError(err);
    } finally {
      if (seq === seqRef.current) setChunksLoading(false);
    }
  }

  return (
    <>
      <section className="card table-card" aria-label="Bibliothèque RAG">
        <div className="lib-header">
          <div>
            <h2>Bibliothèque RAG</h2>
            <p className="muted status-time">
              {collectionsTotal != null
                ? `${formatCompact(collectionsTotal)} collection${collectionsTotal > 1 ? "s" : ""} accessible${collectionsTotal > 1 ? "s" : ""} (liste plafonnée à 100)`
                : "Collections accessibles par cette clé."}
            </p>
          </div>
        </div>

        {libLoading ? (
          <div className="loading-box">
            <div className="spinner" aria-hidden="true" />
            <p>Chargement des collections…</p>
          </div>
        ) : libError ? (
          <p className="inline-error" role="alert">
            {libError.message}
          </p>
        ) : collections.length === 0 ? (
          <p className="empty-state">Aucune collection renvoyée par <code>/api/collections</code>.</p>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Nom</th>
                  <th>Visibilité</th>
                  <th className="num">Documents</th>
                  <th className="num">Taille</th>
                </tr>
              </thead>
              <tbody>
                {collections.map((c) => {
                  const vis = visibilityOf(c.visibility);
                  const desc =
                    c.description && c.description.length > 130
                      ? `${c.description.slice(0, 130)}…`
                      : c.description;
                  return (
                    <tr
                      key={c.id}
                      className={selected?.id === c.id ? "selected clickable" : "clickable"}
                      onClick={() => selectCollection(c)}
                      title="Cliquer pour parcourir les documents de cette collection"
                    >
                      <td>
                        <div className="collection-name">{c.name}</div>
                        {desc && <div className="collection-desc">{desc}</div>}
                      </td>
                      <td>
                        <span className={`badge badge-vis-${vis.cls}`}>{vis.label}</span>
                      </td>
                      <td className="num">{formatCompact(c.documents)}</td>
                      <td className="num">{formatBytes(c.size)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="note">
          Source : <code>/api/collections</code> (lecture seule). Cliquez sur une collection pour
          parcourir ses documents, puis sur «&nbsp;Chunks&nbsp;» pour consulter le contenu indexé.
        </p>
      </section>
      {selected && (
        <section className="card table-card" aria-label={`Documents de ${selected.name}`}>
          <div className="lib-header">
            <div>
              <h2>Documents — {selected.name}</h2>
              <p className="muted status-time">
                {docsTotal != null ? formatCompact(docsTotal) : "…"} document
                {(docsTotal ?? 0) > 1 ? "s" : ""} · {formatCompact(docs.length)} chargé
                {docs.length > 1 ? "s" : ""}
              </p>
            </div>
            <button type="button" className="refresh-button" onClick={() => setSelected(null)}>
              ← Autre collection
            </button>
          </div>

          {docsLoading && docs.length === 0 ? (
            <div className="loading-box">
              <div className="spinner" aria-hidden="true" />
              <p>Chargement des documents…</p>
            </div>
          ) : docsError ? (
            <p className="inline-error" role="alert">
              {docsError.message}
            </p>
          ) : docs.length === 0 ? (
            <p className="empty-state">Aucun document dans cette collection.</p>
          ) : (
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Id</th>
                    <th>Nom du document</th>
                    <th className="num">Taille</th>
                    <th className="num">Chunks</th>
                    <th>Aperçu</th>
                  </tr>
                </thead>
                <tbody>
                  {docs.map((d) => (
                    <tr key={d.id}>
                      <td>
                        <code className="key-id" title={String(d.id)}>
                          {d.id}
                        </code>
                      </td>
                      <td className="doc-name">{d.name}</td>
                      <td className="num">{formatBytes(d.size)}</td>
                      <td className="num">{d.chunks ?? "—"}</td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-small"
                          onClick={() => toggleChunks(d)}
                          disabled={chunksLoading && activeDoc === d.id}
                        >
                          {activeDoc === d.id
                            ? chunksLoading
                              ? "Chargement…"
                              : "Masquer"
                            : "Chunks"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {docs.length > 0 && docsTotal != null && docsOffset < docsTotal && (
            <div className="lib-more">
              <button
                type="button"
                className="btn"
                onClick={() => loadDocuments(selected.id, false)}
                disabled={docsLoading}
              >
                {docsLoading
                  ? "Chargement…"
                  : `Charger la suite (${formatCompact(docs.length)}/${formatCompact(docsTotal)})`}
              </button>
            </div>
          )}
          <p className="note">
            Source : <code>/api/documents?collection_id=…</code>. Les documents sont chargés par
            pages de 100.
          </p>
        </section>
      )}

      {activeDoc && (
        <section className="card" aria-label="Chunks du document">
          <div className="lib-header">
            <div>
              <h2>Chunks du document #{activeDoc}</h2>
              <p className="muted status-time">
                {chunks.length} chunk{chunks.length > 1 ? "s" : ""}
              </p>
            </div>
            <button type="button" className="refresh-button" onClick={() => setActiveDoc(null)}>
              Fermer
            </button>
          </div>
          {chunksLoading ? (
            <p className="empty-state">Chargement des chunks…</p>
          ) : chunksError ? (
            <p className="inline-error" role="alert">
              {chunksError.message}
            </p>
          ) : chunks.length === 0 ? (
            <p className="empty-state">Aucun chunk pour ce document.</p>
          ) : (
            chunks.map((ch, idx) => {
              const isExpanded = expandedChunk === ch.id;
              const full = ch.content || "";
              const content = isExpanded ? full : `${full.slice(0, 280)}${full.length > 280 ? "…" : ""}`;
              const meta =
                ch.metadata && typeof ch.metadata === "object" ? Object.entries(ch.metadata) : [];
              return (
                <article key={`${ch.id}-${idx}`} className="chunk-box">
                  <header className="chunk-head">
                    <code className="model-id">#{ch.id}</code>
                    <button
                      type="button"
                      className="btn btn-small"
                      onClick={() => setExpandedChunk(isExpanded ? null : ch.id)}
                    >
                      {isExpanded ? "Réduire" : "Afficher tout"}
                    </button>
                  </header>
                  <pre className="chunk-content">{content}</pre>
                  {meta.length > 0 && (
                    <dl className="chunk-meta">
                      {meta.slice(0, 8).map(([k, v]) => (
                        <div key={k} className="chunk-meta-item">
                          <dt>{k}</dt>
                          <dd>{String(v)}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                </article>
              );
            })
          )}
        </section>
      )}
    </>
  );
}
