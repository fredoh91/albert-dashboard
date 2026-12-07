import { toDate } from "../format.js";

export default function Header({ me, org, loading }) {
  const expires = toDate(me?.expires);
  const expiresLabel = expires ? expires.toLocaleDateString("fr-FR") : "—";
  const organizationLabel =
    org?.name || (me?.organization_id != null ? `#${me.organization_id}` : null);

  return (
    <header className="header">
      <div>
        <h1>Albert Dashboard</h1>
        <p className="subtitle">Consommation de tokens de l'API Albert (DINUM)</p>
      </div>

      {loading ? (
        <div className="header-meta">Chargement de l'identité…</div>
      ) : me ? (
        <div className="header-meta">
          <span className="user-name">{me.name || me.email || "Utilisateur inconnu"}</span>
          {me.email && <span className="user-email">{me.email}</span>}
          {organizationLabel && (
            <span className="meta-item" title={org?.id != null ? `Id organisation : ${org.id}` : undefined}>
              Organisation : <strong>{organizationLabel}</strong>
              {typeof org?.users === "number" && <span className="muted"> · {org.users} util.</span>}
            </span>
          )}
          <span className="meta-item">
            Expiration : <strong>{expiresLabel}</strong>
          </span>
        </div>
      ) : (
        <div className="header-meta">Identité indisponible</div>
      )}
    </header>
  );
}
