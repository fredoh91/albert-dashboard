// Utilitaires de formatage (nombres et dates en français).

export function toNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

export function formatNumber(value) {
  return toNumber(value).toLocaleString("fr-FR", { maximumFractionDigits: 0 });
}

export function formatCurrency(value) {
  return toNumber(value).toLocaleString("fr-FR", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

// Date formatée française ("—" si invalide).
export function formatDate(value) {
  const d = toDate(value);
  return d ? d.toLocaleDateString("fr-FR") : "—";
}

// Accepte un timestamp Unix (en secondes), un timestamp millisecondes ou une chaîne ISO.
export function toDate(value) {
  if (value == null || value === "") return null;
  if (typeof value === "number") return new Date(value < 1e12 ? value * 1000 : value);
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

// Impact environnemental : énergie en kWh (3 décimales max) et émissions kgCO₂e.
export function formatEnergy(kWh) {
  return `${toNumber(kWh).toLocaleString("fr-FR", { maximumFractionDigits: 3 })} kWh`;
}

export function formatCo2(kg) {
  return `${toNumber(kg).toLocaleString("fr-FR", { maximumFractionDigits: 3 })} kgCO₂e`;
}

// Octets lisibles (o / Ko / Mo / Go / To).
export function formatBytes(bytes) {
  const n = toNumber(bytes);
  if (n <= 0) return "0 o";
  const units = ["o", "Ko", "Mo", "Go", "To"];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  const digits = i === 0 ? 0 : 1;
  return `${v.toLocaleString("fr-FR", { maximumFractionDigits: digits })} ${units[i]}`;
}

// Nombre compact pour les très grandes valeurs (1 829 410 → "1,83 M").
export function formatCompact(value) {
  const n = toNumber(value);
  const abs = Math.abs(n);
  if (abs >= 1e9) return `${(n / 1e9).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} Md`;
  if (abs >= 1e6) return `${(n / 1e6).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} M`;
  if (abs >= 1e3) return `${(n / 1e3).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} k`;
  return formatNumber(n);
}
