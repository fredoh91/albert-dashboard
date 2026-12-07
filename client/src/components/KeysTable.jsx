import { useState } from "react";
import { createKey, deleteKey, updateKey } from "../api.js";
import { formatDate, toDate } from "../format.js";

// Noms de champs « date » possibles renvoyés par l'API selon les clefs.
const CREATED_FIELDS = ["created", "created_at", "date_created", "create_time", "timestamp"];
const EXPIRES_FIELDS = ["expires", "expiration", "expiry"];

function firstDate(obj, fields) {
  for (const field of fields) {
    const d = toDate(obj?.[field]);
    if (d) return d;
  }
  return null;
}

function statusOf(revoked, expires) {
  if (revoked) return { code: "revoked", label: "Révoquée" };
  if (!expires || expires.getTime() > Date.now()) return { code: "active", label: "Active" };
  return { code: "expired", label: "Expirée" };
}

// Normalise la réponse de POST /keys : l'API peut renvoyer l'objet directement
// ou l'envelopper dans { data }. `resp` est ce que renvoie le proxy.
function unwrap(resp) {
  if (!resp || typeof resp !== "object") return resp;
  if ("value" in resp) return resp;
  if (resp.data && typeof resp.data === "object" && "value" in resp.data) return resp.data;
  return resp;
}

export default function KeysTable({
  keys,
  selectedKeyId,
  onSelectKey,
  writeEnabled = false,
  onKeysChanged,
}) {
  // Formulaire de création
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [neverExpires, setNeverExpires] = useState(true);
  const [newExpires, setNewExpires] = useState("");
  // Action en cours (création / renommage / révocation) — désactive l'ensemble.
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null); // { kind: "error"|"ok", text }
  // Valeur affichée une seule fois juste après la création.
  const [createdKey, setCreatedKey] = useState(null);
  // Confirmation de révocation — ne s'affiche que pour la ligne concernée.
  const [revokeConfirmId, setRevokeConfirmId] = useState(null);
  // Renommage inline
  const [renamingId, setRenamingId] = useState(null);
  const [renameValue, setRenameValue] = useState("");

  async function handleCreate(evt) {
    evt.preventDefault();
    const name = newName.trim();
    if (!name) {
      setFeedback({ kind: "error", text: "Le nom de la clef est obligatoire." });
      return;
    }
    const payload = { name };
    if (!neverExpires) {
      if (!newExpires) {
        setFeedback({ kind: "error", text: "Choisissez une date d'expiration (ou laissez « sans expiration »)." });
        return;
      }
      const d = new Date(`${newExpires}T23:59:59`);
      if (Number.isNaN(d.getTime())) {
        setFeedback({ kind: "error", text: "La date d'expiration est invalide." });
        return;
      }
      payload.expires = Math.floor(d.getTime() / 1000); // timestamp Unix (secondes)
    }

    setBusy(true);
    setFeedback(null);
    try {
      const resp = await createKey(payload);
      const key = unwrap(resp);
      if (key && key.value) setCreatedKey(key);
      setNewName("");
      setNeverExpires(true);
      setNewExpires("");
      setCreating(false);
      setFeedback({ kind: "ok", text: "Clef créée." });
      onKeysChanged();
    } catch (err) {
      setFeedback({ kind: "error", text: err.message });
    } finally {
      setBusy(false);
    }
  }

  async function handleRename(key) {
    const name = renameValue.trim();
    if (!name) {
      setFeedback({ kind: "error", text: "Le nom ne peut pas être vide." });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      await updateKey(key.id, { name });
      setRenamingId(null);
      setRenameValue("");
      setFeedback({ kind: "ok", text: "Clef renommée." });
      onKeysChanged();
    } catch (err) {
      setFeedback({ kind: "error", text: err.message });
    } finally {
      setBusy(false);
    }
  }

  async function handleRevoke(key) {
    setBusy(true);
    setFeedback(null);
    try {
      await deleteKey(key.id); // DELETE /v1/keys/{key_id} = révocation
      if (String(key.id) === String(selectedKeyId)) onSelectKey("");
      setFeedback({ kind: "ok", text: "Clef révoquée." });
      onKeysChanged();
    } catch (err) {
      setFeedback({ kind: "error", text: err.message });
    } finally {
      setBusy(false);
      setRevokeConfirmId(null);
    }
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(createdKey.value);
      setFeedback({ kind: "ok", text: "Valeur copiée dans le presse-papiers." });
    } catch {
      setFeedback({ kind: "error", text: "Copie impossible — copiez la valeur manuellement." });
    }
  }

  const startRename = (key) => {
    setRenamingId(key.id);
    setRevokeConfirmId(null);
    setRenameValue(key.name || "");
    setFeedback(null);
  };

  const list = Array.isArray(keys) ? keys : [];

  return (
    <section className="card table-card key-table" aria-label="Clefs API du compte">
      <div className="table-card-head">
        <h2>Clefs API</h2>
        {writeEnabled && (
          <button
            type="button"
            className="btn btn-small"
            disabled={busy}
            onClick={() => {
              setCreating((v) => !v);
              setFeedback(null);
            }}
          >
            {creating ? "Annuler" : "＋ Nouvelle clef"}
          </button>
        )}
      </div>

      {feedback && (
        <p
          className={`inline-msg ${feedback.kind === "error" ? "inline-error" : "inline-ok"}`}
          role="status"
        >
          {feedback.text}
        </p>
      )}

      {creating && (
        <form className="key-form" onSubmit={handleCreate} aria-label="Créer une clef API">
          <div className="field">
            <label htmlFor="key-new-name">Nom</label>
            <input
              id="key-new-name"
              type="text"
              value={newName}
              onChange={(evt) => setNewName(evt.target.value)}
              placeholder="ex. Automatisation dev"
              autoFocus
              required
            />
          </div>
          <div className="field key-expires-field">
            <span>Expiration</span>
            <label className="key-never">
              <input
                type="checkbox"
                checked={neverExpires}
                onChange={(evt) => setNeverExpires(evt.target.checked)}
              />
              Sans expiration
            </label>
            {!neverExpires && (
              <input
                type="date"
                value={newExpires}
                onChange={(evt) => setNewExpires(evt.target.value)}
                min={new Date().toISOString().slice(0, 10)}
              />
            )}
          </div>
          <div className="key-form-actions">
            <button type="submit" className="btn" disabled={busy}>
              {busy ? "Création…" : "Créer la clef"}
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={busy}
              onClick={() => setCreating(false)}
            >
              Annuler
            </button>
          </div>
        </form>
      )}

      {createdKey && (
        <div className="key-value-box" role="status">
          <div className="key-value-head">
            <strong>Clef créée — « {createdKey.name || "(sans nom)"} »</strong>
            <button type="button" className="btn btn-small" onClick={handleCopy}>
              Copier
            </button>
          </div>
          <code className="key-value">{createdKey.value}</code>
          <p className="note">
            Cette valeur ne sera <strong>plus jamais affichée</strong> une fois cette boîte fermée.
            Conservez-la précieusement.
          </p>
          <button
            type="button"
            className="btn btn-ghost btn-small"
            onClick={() => setCreatedKey(null)}
          >
            Fermer
          </button>
        </div>
      )}

      {list.length === 0 ? (
        <p className="empty-state">Aucune clef API renvoyée par l'API.</p>
      ) : (
        <>
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Id</th>
                  <th>Nom</th>
                  <th>Créée</th>
                  <th>Expiration</th>
                  <th>Statut</th>
                  {writeEnabled && <th className="num">Actions</th>}
                </tr>
              </thead>
              <tbody>
                {list.map((k) => {
                  const created = firstDate(k, CREATED_FIELDS);
                  const expires = firstDate(k, EXPIRES_FIELDS);
                  const status = statusOf(k.revoked, expires);
                  const selected = k.id != null && k.id === selectedKeyId;
                  const renaming = k.id != null && renamingId === k.id;
                  const confirming = k.id != null && revokeConfirmId === k.id;
                  return (
                    <tr
                      key={k.id ?? k.name ?? String(k.created ?? "")}
                      className={selected ? "selected clickable" : "clickable"}
                      onClick={() => onSelectKey(selected ? "" : k.id)}
                      title={
                        selected
                          ? "Cliquer pour retirer le filtre sur cette clef"
                          : "Cliquer pour filtrer la consommation de cette clef"
                      }
                    >
                      <td>
                        <code className="key-id">{k.id ?? "—"}</code>
                      </td>
                      <td>
                        {renaming ? (
                          <span className="inline-rename">
                            <input
                              type="text"
                              value={renameValue}
                              onChange={(evt) => setRenameValue(evt.target.value)}
                              onKeyDown={(evt) => {
                                if (evt.key === "Enter") handleRename(k);
                                if (evt.key === "Escape") setRenamingId(null);
                              }}
                              autoFocus
                            />
                            <button
                              type="button"
                              className="btn btn-small"
                              disabled={busy}
                              onClick={(evt) => {
                                evt.stopPropagation();
                                handleRename(k);
                              }}
                            >
                              Valider
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-small"
                              disabled={busy}
                              onClick={(evt) => {
                                evt.stopPropagation();
                                setRenamingId(null);
                              }}
                            >
                              Annuler
                            </button>
                          </span>
                        ) : (
                          <>
                            {k.name || "(clef anonyme)"}
                            {writeEnabled && !confirming && (
                              <button
                                type="button"
                                className="icon-btn rename-btn"
                                title="Renommer cette clef"
                                disabled={busy}
                                onClick={(evt) => {
                                  evt.stopPropagation();
                                  startRename(k);
                                }}
                              >
                                ✎
                              </button>
                            )}
                          </>
                        )}
                      </td>
                      <td>{created ? formatDate(created) : "—"}</td>
                      <td>{expires ? formatDate(expires) : "Aucune"}</td>
                      <td>
                        <span className={`badge badge-${status.code}`}>{status.label}</span>
                      </td>
                      {writeEnabled && (
                        <td className="num">
                          {confirming ? (
                            <span className="confirm-revoke">
                              <span className="confirm-revoke-text">Révocation définitive ?</span>
                              <button
                                type="button"
                                className="btn btn-danger btn-small"
                                disabled={busy}
                                onClick={(evt) => {
                                  evt.stopPropagation();
                                  handleRevoke(k);
                                }}
                              >
                                Confirmer
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost btn-small"
                                disabled={busy}
                                onClick={(evt) => {
                                  evt.stopPropagation();
                                  setRevokeConfirmId(null);
                                }}
                              >
                                Annuler
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-danger-ghost btn-small"
                              disabled={busy || Boolean(renaming)}
                              onClick={(evt) => {
                                evt.stopPropagation();
                                setRevokeConfirmId(k.id);
                              }}
                            >
                              Révoquer
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="note">
            Cliquez sur une ligne pour appliquer le filtre « Clé » correspondant (nouveau clic pour
            l'enlever). La valeur d'une clef n'est affichée qu'une seule fois, au moment de sa
            création.
          </p>
        </>
      )}
    </section>
  );
}
