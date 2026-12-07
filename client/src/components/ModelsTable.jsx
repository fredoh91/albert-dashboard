import { formatCurrency, formatDate, formatNumber } from "../format.js";

const TYPE_LABELS = {
  "text-generation": "Text generation",
  "text-embeddings-inference": "Embeddings",
  "text-classification": "Classification",
  "image-generation": "Image",
  "audio-transcription": "Audio transcription",
  multimodal: "Multimodal",
};

export default function ModelsTable({ models }) {
  const rows = Array.isArray(models) ? models : [];

  return (
    <section className="card table-card" aria-label="Catalogue des modèles">
      <h2>Catalogue des modèles</h2>
      <div className="table-scroll">
        <table className="data-table models-table">
          <thead>
            <tr>
              <th>Modèle</th>
              <th>Type</th>
              <th>Alias</th>
              <th className="num">Contexte max.</th>
              <th className="num">Coût prompt</th>
              <th className="num">Coût complétion</th>
              <th>Création</th>
              <th>Fournisseur</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={8} className="empty-state">
                  Aucun modèle renvoyé par l'API.
                </td>
              </tr>
            ) : (
              rows.map((m) => {
                const aliasesSource = Array.isArray(m.aliases) ? m.aliases : [];
                const aliases = aliasesSource.length ? aliasesSource.join(", ") : "—";
                return (
                  <tr key={m.id}>
                    <td>
                      <code className="model-id">{m.id}</code>
                    </td>
                    <td>{TYPE_LABELS[m.type] ?? m.type ?? "—"}</td>
                    <td className="model-aliases" title={aliases}>
                      {aliases}
                    </td>
                    <td className="num">{formatNumber(m.max_context_length)}</td>
                    <td className="num">{formatCurrency(m.costs?.prompt_tokens)}</td>
                    <td className="num">{formatCurrency(m.costs?.completion_tokens)}</td>
                    <td>{formatDate(m.created)}</td>
                    <td className="model-owned">{m.owned_by ?? "—"}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      <p className="note">
        Source : <code>/v1/models</code> (id, type, alias officiels, contexte maximal). Les coûts sont les
        tarifs par token renvoyés par l'API (0,00&nbsp;€ = tarif nul ou non renseigné).
      </p>
    </section>
  );
}
