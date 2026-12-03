// One poller and one snapshot for every copy of the mod (the tab-bar button,
// the panel, the dialog). Module state is shared by copies, so the copies only
// ask for a refresh and redraw when `changed()` resolves.
import { exec, hc, notify, shared, setShared } from "herdr";
import { time, plural, firstLine } from "./format.js";

export const MOD = "sbx";
export const POLL_MS = 15000;
const DIAGNOSE_MS = 5 * 60 * 1000;
const STALE_MS = 45000; // a refresh whose copy closed mid-way stops blocking the next one
const SEEN = "sbx.seen"; // shared: { "<machine>|<sandbox>|<host>": last_seen ms } the person marked seen

export const state = { machines: [], loaded: false, loading: false, at: 0, hasButton: false };
const mem = { started: 0, waiters: [], remote: [], diagnose: {}, known: {}, details: {}, demo: null };

/** Resolves the next time the snapshot changes. */
export const changed = () => new Promise((resolve) => mem.waiters.push(resolve));

function emit() {
  const waiting = mem.waiters;
  mem.waiters = [];
  for (const resolve of waiting) resolve();
}

const json = (r) => { try { return JSON.parse(r.stdout); } catch { return null; } };
const failed = (e) => ({ code: -1, stdout: "", stderr: String(e?.message ?? e) });
const sbx = (on, args, timeout = 20000) => exec("sbx", ["--no-input", ...args, "--json"], { on, timeout });
const seenMap = () => { const v = shared(SEEN); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; };

/** running | stopped | busy (a state in motion) | error | other. */
export function statusKind(status) {
  const s = String(status || "").toLowerCase();
  if (s === "running") return "running";
  if (s === "stopped" || s === "exited" || s === "created") return "stopped";
  if (/error|fail|dead|unhealthy|crash/.test(s)) return "error";
  if (/ing$/.test(s) || s === "pending") return "busy";
  return "other";
}

function portsOf(ports) {
  if (!Array.isArray(ports)) return [];
  return ports.map((p) => (typeof p === "string" ? p
    : `${p.host_ip ? `${p.host_ip}:` : ""}${p.host_port ?? "?"} → ${p.sandbox_port ?? "?"}${p.protocol ? `/${p.protocol}` : ""}`));
}

function sandboxOf(raw, mkey, policy, approvals, seen) {
  const name = String(raw.name ?? raw.id ?? "?");
  // The policy log names a sandbox by its name in `sandbox_id`.
  const mine = (e) => e && [e.sandbox_id, e.sandbox, e.sandbox_name].some((v) => v && (v === name || v === raw.id));
  const blocked = (policy?.blocked ?? []).filter(mine).map((b) => {
    const host = String(b.host ?? b.resource ?? "?"), last = time(b.last_seen), key = `${mkey}|${name}|${host}`;
    return {
      key, host, reason: String(b.reason ?? ""), rule: String(b.rule ?? ""), proxy: String(b.proxy_type ?? ""), count: Number(b.count) || 1,
      first: time(b.first_seen), last, fresh: !((seen[key] ?? -1) >= last),
    };
  }).sort((a, b) => b.last - a.last);
  // A blocked host that waits for an answer is one problem, not two: the approval's
  // title is the host, so it is folded into that host's row.
  const waiting = approvals.filter(mine);
  for (const b of blocked) b.pending = waiting.some((a) => a.title === b.host);
  const hosts = new Set(blocked.map((b) => b.host));
  const asks = waiting.filter((a) => !hosts.has(a.title)).map((a, i) => ({
    id: String(a.id ?? ""), title: String(a.title ?? a.id ?? `approval ${i + 1}`),
    detail: String(a.detail ?? "").split(/\r?\n/).map((x) => x.trim()).filter(Boolean).pop() ?? "", created: time(a.created_at),
  }));
  const workspaces = (raw.workspaces ?? []).map(String);
  const status = String(raw.status ?? raw.state ?? "unknown");
  return {
    key: `${mkey}|${name}`, name, id: String(raw.id ?? ""), agent: String(raw.agent ?? ""),
    status, kind: statusKind(status), detached: raw.detached === true,
    workspace: (workspaces[0] ?? "").replace(/:ro$/, ""), mounts: workspaces.length,
    ports: portsOf(raw.ports), created: time(raw.created_at), used: time(raw.last_used_at),
    blocked, allowed: (policy?.allowed ?? []).filter(mine).length, approvals: asks,
  };
}

/** What is wrong with one sandbox: [{ level: "error" | "warn", text }]. */
export function sandboxIssues(s) {
  const out = [];
  const fresh = s.blocked.filter((b) => b.fresh).length;
  if (s.kind === "error") out.push({ level: "error", text: s.status });
  if (fresh) out.push({ level: "error", text: `${fresh} blocked` });
  if (s.approvals.length) out.push({ level: "warn", text: s.approvals.length === 1 ? "approval" : `${s.approvals.length} approvals` });
  return out;
}

/** What is wrong with a machine's sbx: [{ level: "error" | "warn" | "info", text, detail }]. */
export function machineIssues(m) {
  const out = [];
  if (m.phase === "error") out.push({ level: "error", text: "sbx failed here", detail: m.note });
  if (m.phase === "unreachable") out.push({ level: "warn", text: "Could not run sbx here", detail: m.note });
  if (m.phase === "down") out.push({ level: "info", text: `The sandbox daemon is ${m.note}`, detail: "Start it with: sbx daemon start" });
  for (const c of m.checks) {
    if (c.status === "fail" || c.status === "error") out.push({ level: "error", text: `${c.name}: ${c.message}`, detail: c.hint || c.detail });
  }
  if (m.approvals.length) out.push({ level: "warn", text: `${plural(m.approvals.length, "approval")} pending`, detail: "Review with: sbx policy approval ls" });
  if (m.policyNote) out.push({ level: "warn", text: "Policy log unavailable", detail: m.policyNote });
  return out;
}

/** Totals over every machine. A problem is a sandbox with issues, or a machine error or warning. */
export function summary(machines = state.machines) {
  let total = 0, running = 0, problems = 0;
  for (const m of machines) {
    problems += machineIssues(m).filter((i) => i.level !== "info").length;
    for (const s of m.sandboxes) {
      total += 1;
      if (s.kind === "running") running += 1;
      if (sandboxIssues(s).length) problems += 1;
    }
  }
  return { total, running, problems };
}

const blank = (m) => ({
  key: m.name ?? "", name: m.name ?? null, state: m.state ?? "", phase: "loading", note: "",
  sandboxes: [], approvals: [], checks: [], policyNote: "",
});

async function machineList() {
  try {
    const r = await hc(["machine", "ls", "--json"]);
    if (r.code === 0) mem.remote = (JSON.parse(r.stdout).machines ?? []).filter((m) => !m.temporary);
  } catch { /* keep the last list */ }
  return [{ name: null, state: "connected" }, ...mem.remote.map((m) => ({ name: m.name, state: m.state }))];
}

async function probe(m, force) {
  const out = { ...blank(m), phase: "ok" };
  const key = out.key;
  if (m.name && m.state !== "connected") {
    out.phase = "offline"; out.note = String(m.state || "asleep").replace(/_/g, " ");
    return out;
  }
  // Ask the daemon first: `sbx ls` would start a stopped daemon, a status question must not.
  let st;
  try { st = await sbx(m.name, ["daemon", "status"]); } catch (e) {
    out.note = String(e?.message ?? e);
    out.phase = /no such file|not found|os error 2|cannot find/i.test(out.note) ? "missing" : "unreachable";
    return out;
  }
  const daemon = json(st);
  if (!daemon?.status) {
    out.phase = "error"; out.note = firstLine(st.stderr) || firstLine(st.stdout) || "sbx daemon status gave no answer";
    return out;
  }
  if (daemon.status !== "running") { out.phase = "down"; out.note = String(daemon.status); return out; }

  const last = mem.diagnose[key];
  const diagnoseDue = force || !last || Date.now() - last.at > DIAGNOSE_MS;
  const [ls, log, pending, dg] = await Promise.all([
    sbx(m.name, ["ls"]).catch(failed),
    sbx(m.name, ["policy", "log"]).catch(failed),
    sbx(m.name, ["policy", "approval", "ls"]).catch(failed),
    diagnoseDue ? sbx(m.name, ["diagnose"], 60000).catch(failed) : null,
  ]);

  const listed = json(ls);
  const rows = Array.isArray(listed) ? listed : Array.isArray(listed?.sandboxes) ? listed.sandboxes : null;
  if (ls.code !== 0 || !rows) {
    out.phase = "error"; out.note = firstLine(ls.stderr) || firstLine(ls.stdout) || "sbx ls gave no list";
    return out;
  }
  const policy = json(log);
  if (log.code !== 0 || !policy) out.policyNote = firstLine(log.stderr) || "sbx policy log gave no answer";
  const approvalRows = json(pending);
  const approvals = Array.isArray(approvalRows) ? approvalRows : [];
  if (dg) {
    const report = json(dg);
    mem.diagnose[key] = {
      at: Date.now(),
      checks: (report?.checks ?? []).filter((c) => c.status !== "pass" && c.status !== "skip").map((c) => ({
        name: String(c.name ?? c.id ?? "check"), status: String(c.status), message: String(c.message ?? ""),
        detail: String(c.detail ?? ""), hint: String(c.hint ?? ""),
      })),
    };
  }
  out.checks = mem.diagnose[key]?.checks ?? [];

  const seen = seenMap();
  out.sandboxes = rows.map((raw) => sandboxOf(raw, key, policy, approvals, seen));
  const names = new Set(rows.flatMap((raw) => [raw.name, raw.id]).filter(Boolean));
  out.approvals = approvals.filter((a) => ![a.sandbox_name, a.sandbox_id, a.sandbox].some((v) => names.has(v)));
  const rank = (s) => (sandboxIssues(s).length ? 0 : s.kind === "running" ? 1 : s.kind === "busy" ? 2 : s.kind === "stopped" ? 4 : 3);
  out.sandboxes.sort((a, b) => rank(a) - rank(b) || b.used - a.used || a.name.localeCompare(b.name));
  return out;
}

// A toast for hosts blocked since the last look at this machine; never for what was
// already blocked when the app started.
function announce(m) {
  if (m.phase !== "ok") return;
  const before = mem.known[m.key];
  const now = new Set();
  for (const s of m.sandboxes) {
    const fresh = [];
    for (const b of s.blocked) {
      now.add(b.key);
      if (before && !before.has(b.key) && b.fresh) fresh.push(b);
    }
    if (!fresh.length) continue;
    const hosts = fresh.length === 1 ? fresh[0].host : `${fresh[0].host} and ${fresh.length - 1} more`;
    notify({
      title: `${s.name}: egress blocked`,
      body: m.name ? `${hosts} · on ${m.name}` : hosts,
      level: "warning",
      action: state.hasButton ? { name: `${MOD}.show` } : { name: "mod.open", args: { name: MOD } },
    });
  }
  mem.known[m.key] = now;
}

/** Asks every machine again. Copies call this from a timer; calls inside one poll interval are skipped. */
export async function refresh(force = false) {
  const now = Date.now();
  if (state.loading && now - mem.started < STALE_MS) return;
  if (!force && state.loaded && now - state.at < POLL_MS - 1000) return;
  state.loading = true; mem.started = now;
  emit();
  try {
    const list = await machineList();
    const old = new Map(state.machines.map((m) => [m.key, m]));
    state.machines = list.map((m) => old.get(m.name ?? "") ?? blank(m));
    emit();
    await Promise.all(list.map(async (m) => {
      let next;
      try { next = await probe(m, force); } catch (e) { next = { ...blank(m), phase: "error", note: String(e?.message ?? e) }; }
      announce(next);
      const i = state.machines.findIndex((x) => x.key === next.key);
      if (i >= 0) state.machines[i] = next;
      state.loaded = true;
      emit();
    }));
  } finally {
    state.loading = false; state.at = Date.now();
    emit();
  }
}

/** Marks a sandbox's blocked hosts as seen: they stop counting until they are blocked again. */
export function markSeen(sandbox) {
  if (sandbox.demo) {
    for (const m of mem.demo?.machines ?? []) for (const s of m.sandboxes) if (s.key === sandbox.key) for (const b of s.blocked) b.fresh = false;
    emit();
    return;
  }
  const old = seenMap(), next = {};
  const listed = new Set(state.machines.filter((m) => m.phase === "ok").map((m) => m.key));
  // By key: a refresh may have replaced the row's objects since it was drawn.
  const marked = new Set(sandbox.blocked.map((b) => b.key));
  // Keep what other machines hold; for the machines just listed, only hosts still in their log.
  for (const [key, at] of Object.entries(old)) if (!listed.has(key.split("|")[0])) next[key] = at;
  for (const m of state.machines) {
    if (m.phase !== "ok") continue;
    for (const s of m.sandboxes) {
      for (const b of s.blocked) {
        if (marked.has(b.key)) b.fresh = false;
        if (!b.fresh) next[b.key] = Math.max(b.last, old[b.key] ?? 0);
      }
    }
  }
  setShared(SEEN, next);
  emit();
}

/** Loads `sbx inspect` for an opened row, at most every 30 seconds. */
export async function inspect(machine, sandbox) {
  const d = mem.details[sandbox.key], now = Date.now();
  if (d && (d.loading ? now - d.at < 25000 : now - d.at < 30000)) return;
  mem.details[sandbox.key] = { loading: true, at: now, data: d?.data ?? null, error: "" };
  emit();
  let r;
  try { r = await sbx(machine.name, ["inspect", sandbox.name]); } catch (e) { r = failed(e); }
  const data = json(r);
  const ok = data && typeof data === "object" && !Array.isArray(data);
  mem.details[sandbox.key] = { loading: false, at: Date.now(), data: ok ? data : null, error: ok ? "" : firstLine(r.stderr) || "sbx inspect gave no details" };
  emit();
}

export const detailsOf = (sandbox) => mem.details[sandbox.key] ?? null;

// ---- sample data ---------------------------------------------------------

/**
 * A made-up snapshot in sbx's own JSON shapes, for `props: { demo: true }`: a
 * screenshot or a look at the mod without showing real sandbox names and folders.
 * Shared by the demo copies; nothing is run.
 */
export function demoState() {
  if (mem.demo) return mem.demo;
  const now = Date.now(), at = (minutes) => new Date(now - minutes * 60000).toISOString();
  const row = (name, agent, status, folder, usedMin, createdMin, extra = {}) => ({
    name, id: `demo-${name}`, agent, status, workspaces: [folder], last_used_at: at(usedMin), created_at: at(createdMin), ...extra,
  });
  const build = (name, rows, policy, details, more = {}) => {
    const key = `demo:${name ?? ""}`;
    const sandboxes = rows.map((raw) => ({ ...sandboxOf(raw, key, policy, policy.approvals ?? [], {}), demo: details[raw.name] ?? {} }));
    const rank = (s) => (sandboxIssues(s).length ? 0 : s.kind === "running" ? 1 : s.kind === "stopped" ? 4 : 3);
    sandboxes.sort((a, b) => rank(a) - rank(b) || b.used - a.used);
    return { key, name, state: "connected", phase: "ok", note: "", sandboxes, approvals: [], checks: [], policyNote: "", ...more };
  };
  const local = build(null, [
    row("web-shop", "claude", "running", "/Users/sam/Projects/web-shop", 2, 190),
    row("api-server", "codex", "running", "/Users/sam/Projects/api-server", 11, 1500, { ports: ["127.0.0.1:8080->3000/tcp4"] }),
    row("docs-site", "claude", "stopped", "/Users/sam/Projects/docs-site", 4300, 9000),
    row("data-pipeline", "opencode", "stopped", "/Users/sam/Projects/data-pipeline", 15000, 40000),
  ], {
    allowed: [
      { sandbox_id: "web-shop", host: "api.anthropic.com:443", count: 41 }, { sandbox_id: "web-shop", host: "github.com:443", count: 6 },
      { sandbox_id: "api-server", host: "api.openai.com:443", count: 18 },
    ],
    approvals: [{ id: "network:demo", sandbox_name: "web-shop", title: "registry.npmjs.org:443", created_at: at(9) }],
    blocked: [
      { sandbox_id: "web-shop", host: "registry.npmjs.org:443", proxy_type: "forward", reason: "No matching allow rule (default deny)", count: 14, first_seen: at(9), last_seen: at(2) },
      { sandbox_id: "web-shop", host: "telemetry.example.com:443", proxy_type: "forward", reason: "No matching allow rule (default deny)", count: 3, first_seen: at(8), last_seen: at(6) },
    ],
  }, {
    "web-shop": { image: "claude-sandbox:latest", auth_mode: "oauth · anthropic", network_policy: { scope: "sandbox" }, sessions: 1 },
    "api-server": { image: "codex-sandbox:latest", auth_mode: "api key · openai", network_policy: { scope: "global" }, sessions: 1 },
  }, { checks: [{ name: "Binary version", status: "warn", message: "could not check for updates", detail: "", hint: "" }] });
  const remote = build("build-box", [
    row("nightly-fixes", "claude", "running", "/home/ci/Projects/monorepo", 1, 420),
    row("release-notes", "claude", "stopped", "/home/ci/Projects/release-notes", 2900, 12000),
  ], { allowed: [{ sandbox_id: "nightly-fixes", host: "api.anthropic.com:443", count: 77 }], blocked: [] }, {});
  mem.demo = {
    machines: [local, remote,
      { ...blank({ name: "old-laptop", state: "asleep" }), key: "demo:old-laptop", phase: "offline", note: "asleep" },
      { ...blank({ name: "render-box", state: "connected" }), key: "demo:render-box", phase: "missing" }],
    loaded: true, loading: false, at: now,
  };
  return mem.demo;
}
