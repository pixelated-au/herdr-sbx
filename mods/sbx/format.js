// Small text helpers for the sbx mod.

/** A translucent version of a theme color. Non-hex colors pass through. */
export const tint = (color, alpha = "24") => (/^#[0-9a-f]{6}$/i.test(color || "") ? color + alpha : color);

/** An RFC 3339 time as ms since the epoch, or 0. sbx writes nanoseconds: keep three digits. */
export function time(value) {
  if (!value) return 0;
  const ms = Date.parse(String(value).replace(/(\.\d{3})\d+/, "$1"));
  return Number.isFinite(ms) ? ms : 0;
}

/** "just now", "5m ago", "3h ago", "2d ago", "3w ago", "4mo ago". Empty for no time. */
export function ago(ms, now = Date.now()) {
  if (!ms) return "";
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  if (d < 14) return `${d}d ago`;
  if (d < 60) return `${Math.round(d / 7)}w ago`;
  return `${Math.round(d / 30)}mo ago`;
}

/** A home folder becomes "~", on this machine or another. */
export const shortPath = (path) => String(path || "")
  .replace(/^\/(?:Users|home)\/[^/]+(?=\/|$)/, "~")
  .replace(/^[A-Za-z]:\\Users\\[^\\]+/, "~");

export const baseName = (path) => String(path || "").replace(/[\\/]+$/, "").split(/[\\/]/).pop() || "";

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The first line with text in it, without sbx's "error: " prefix. */
export const firstLine = (text) => (String(text || "").split(/\r?\n/).map((x) => x.trim()).find(Boolean) || "").replace(/^error:\s*/i, "");
