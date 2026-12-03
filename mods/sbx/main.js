// Docker Sandboxes (sbx) for the Herdr app: every sandbox on this computer and on
// the machines Herdr knows, its status, and what is wrong with it (blocked egress,
// pending approvals, a failing sbx). Three roles, by props:
//   { }                   the list, as a panel block or a mod pane
//   { role: "button" }    a tab-bar pill that shows and hides the panel, with a problem count
//   opened with mod.open  the list as a dialog
// `demo: true` on either block shows made-up sandboxes instead and runs nothing.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { theme, props, run, layout, shared, setShared, settings, window, nextCommand, checking } from "herdr";
import { MOD, POLL_MS, state, changed, refresh, summary, sandboxIssues, machineIssues, markSeen, inspect, detailsOf, demoState } from "./store.js";
import { ago, shortPath, baseName, plural, tint } from "./format.js";

const icon = (name) => `mods/${MOD}/${name}.svg`;
const mono = () => settings().font_family ?? "JetBrains Mono";
const FILTERS = ["all", "running", "problems"];
const MAX_HOSTS = 8;
const DIALOG_HEIGHT = 600;

// The block that shows the list, with the node to show and hide for it: climb from the
// block while its parent is a stack or holds nothing else (a panel column around a stack).
function locate(root) {
  let hit = null;
  const walk = (node, trail) => {
    if (!node || hit) return;
    if (node.content?.mod === MOD && node.content?.props?.role !== "button") { hit = { node, trail }; return; }
    for (const child of node.children ?? []) walk(child, [...trail, node]);
  };
  walk(root, []);
  if (!hit) return null;
  let target = hit.node, stack = null;
  for (let i = hit.trail.length - 1; i > 0; i--) {
    const parent = hit.trail[i];
    if (parent.type === "stack") { if (!stack) stack = { id: parent.id, child: target.id, active: parent.active }; }
    else if ((parent.children ?? []).length !== 1) break;
    target = parent;
  }
  if (!target.id || (stack && (!stack.id || !stack.child))) return null;
  const on = !target.hidden && !hit.node.hidden && (!stack || stack.active === stack.child);
  return { target: target.id, stack, on };
}

export default class Sbx extends View {
  init(given, cx) {
    // Read props once: props() inside a later callback can answer for another copy.
    this.props = (given && Object.keys(given).length ? given : props()) || {};
    this.role = this.props.role === "button" ? "button" : this.props.overlay ? "dialog" : "panel";
    this.open = new Set(); // sandbox keys with their details shown
    this.folded = new Set(); // machine keys folded away
    this.warnings = new Set(); // machine keys with their diagnose warnings shown
    this.copied = "";
    this.filter = "all";
    try { const saved = localStorage.getItem("filter"); if (FILTERS.includes(saved)) this.filter = saved; } catch { /* first run */ }
    if (checking()) return;
    cx.spawn(async (cx) => { for (;;) { await changed(); cx.notify(); } });
    if (this.props.demo === true) {
      this.demo = demoState();
      const first = this.demo.machines[0]?.sandboxes.find((s) => sandboxIssues(s).length);
      if (first) this.open.add(first.key); // the sample opens on its blocked sandbox
      return;
    }
    if (this.role === "button") { state.hasButton = true; this.register(); }
    cx.spawn(async (cx) => { for (;;) { const command = await nextCommand(); this.command(command, cx); cx.notify(); } });
    cx.timer.every(POLL_MS, (cx) => { if (window()?.visible !== false) this.load(cx, false); });
    this.load(cx, false);
  }

  load(cx, force) {
    if (this.demo) return;
    cx.spawn(async () => { await refresh(force); });
  }

  /** The snapshot this copy draws: the live one, or the sample. */
  source() {
    return this.demo ?? state;
  }

  command(name, cx) {
    if (name === "refresh") this.load(cx, true);
    else if (this.role === "button" && name === "toggle") this.toggle(false);
    else if (this.role === "button" && name === "show") this.toggle(true);
  }

  // The shipped tab bar puts the right panel back per space, but only for the ids in
  // "workspace.panels": without ours there, switching spaces would hide the list.
  register() {
    const spot = locate(layout());
    if (spot?.stack?.id !== "panel-body") return;
    const panels = shared("workspace.panels") ?? ["files", "changes"];
    if (Array.isArray(panels) && !panels.includes(spot.stack.child)) setShared("workspace.panels", [...panels, spot.stack.child]);
  }

  toggle(showOnly) {
    const spot = locate(layout());
    if (!spot) { if (!showOnly) run("mod.open", { name: MOD }); return; }
    if (spot.on) { if (!showOnly) run("layout.hide", { id: spot.target }); return; }
    this.register();
    if (spot.stack) run("layout.select", { stack: spot.stack.id, child: spot.stack.child });
    run("layout.show", { id: spot.target });
  }

  // ---- the tab-bar pill --------------------------------------------------

  button(t) {
    const src = this.source();
    const { running, problems } = summary(src.machines);
    const on = locate(layout())?.on ?? false;
    const tip = !src.loaded ? "Docker Sandboxes"
      : `Docker Sandboxes: ${running} running${problems ? `, ${plural(problems, "problem")}` : ""}`;
    return h_flex().size_full().pr(10).items_center().justify_end().bg(t.chrome).border_b(1).border_color(t.border)
      .child(h_flex().id("sbx-button").h(26).px(8).gap(5).flex_none().items_center().rounded(6).text_size(12)
        .bg(on ? t.selected : t.chrome).text_color(on ? t.foreground : t.muted).hover((s) => s.bg(t.hover))
        .tooltip(tip)
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click(() => this.toggle(false))
        .child(svg(icon("box")).size(14).flex_none())
        .when(running > 0, (el) => el.child(div().flex_none().child(String(running))))
        .when(problems > 0, (el) => el.child(div().h(15).min_w(15).px(4).flex_none().flex().items_center().justify_center()
          .rounded(8).text_size(10).font_semibold().bg(t.ansi1).text_color(t.background).child(String(problems)))));
  }

  // ---- the list ----------------------------------------------------------

  chip(t, id, label, count, color) {
    const on = this.filter === id;
    return h_flex().id(`sbx-filter-${id}`).h(24).px(9).gap(6).flex_none().items_center().rounded(7).text_size(12).cursor_pointer()
      .when(on, (el) => el.bg(t.selected)).text_color(on ? t.foreground : t.muted).hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => {
        this.filter = id;
        try { localStorage.setItem("filter", id); } catch { /* not kept */ }
        cx.notify();
      })
      .when(Boolean(color), (el) => el.child(div().size(6).rounded(3).flex_none().bg(color)))
      .child(label)
      .child(div().text_size(11).text_color(t.dim).child(String(count)));
  }

  pill(t, label, color, symbol) {
    return h_flex().h(18).px(6).gap(4).flex_none().items_center().rounded(5).text_size(11)
      .bg(color ? tint(color) : tint(t.foreground, "14")).text_color(color || t.muted)
      .when(Boolean(symbol), (el) => el.child(svg(icon(symbol)).size(10).flex_none()))
      .child(label);
  }

  dot(t, s) {
    if (s.kind === "busy") return svg(icon("spinner")).size(10).flex_none().text_color(t.working).spin(900);
    if (s.kind === "running") return div().size(8).rounded(4).flex_none().bg(t.ansi2);
    if (s.kind === "error") return div().size(8).rounded(4).flex_none().bg(t.ansi1);
    return div().size(8).rounded(4).flex_none().border_1().border_color(s.kind === "other" ? t.ansi3 : t.dim);
  }

  issueRow(t, id, issue) {
    const color = issue.level === "error" ? t.ansi1 : issue.level === "warn" ? t.ansi3 : t.muted;
    return h_flex().id(id).w_full().px(12).py(5).gap(8).items_start()
      .child(svg(icon("alert")).size(13).mt(2).flex_none().text_color(color))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(div().text_size(12).text_color(issue.level === "info" ? t.muted : t.foreground).child(issue.text))
        .when(Boolean(issue.detail), (el) => el.child(div().text_size(11).text_color(t.dim).child(issue.detail))));
  }

  fact(t, id, label, value) {
    const text = String(value);
    return h_flex().id(id).w_full().gap(8).items_center()
      .child(div().w(66).flex_none().text_size(11).text_color(t.dim).child(label))
      .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.muted).child(text))
      .tooltip(text);
  }

  blockedRow(t, s, b) {
    const copied = this.copied === b.key;
    const command = `sbx policy allow network ${b.host} --sandbox ${s.name}`;
    return v_flex().id(`sbx-host-${b.key}`).w_full().px(8).py(4).gap(1).rounded(6).cursor_pointer()
      .hover((st) => st.bg(t.hover))
      .tooltip(`Click to copy: ${command}`)
      .on_click((_e, cx) => { cx.stop_propagation(); cx.write_to_clipboard(command); this.copied = b.key; cx.notify(); })
      .child(h_flex().w_full().gap(8).items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(11).font_family(mono()).text_color(b.fresh ? t.foreground : t.muted).child(b.host))
        .child(div().flex_none().text_size(11).text_color(t.dim).child(`×${b.count}`))
        .child(div().flex_none().text_size(11).text_color(t.dim).child(ago(b.last))))
      .child(div().w_full().truncate().text_size(10).text_color(copied ? t.ansi2 : t.dim)
        .child(copied ? "Copied the allow command"
          : [b.pending ? "waiting for your approval" : "", b.reason || b.rule || "blocked by policy", b.proxy].filter(Boolean).join(" · ")));
  }

  approvalRow(t, s, a) {
    const key = `${s.key}|approval|${a.id}`, copied = this.copied === key;
    const command = `sbx policy approval respond ${a.id} --option allow`;
    return v_flex().id(`sbx-approval-${key}`).w_full().px(8).py(4).gap(1).rounded(6).cursor_pointer()
      .hover((st) => st.bg(t.hover))
      .tooltip(`Click to copy: ${command}`)
      .on_click((_e, cx) => { cx.stop_propagation(); cx.write_to_clipboard(command); this.copied = key; cx.notify(); })
      .child(h_flex().w_full().gap(8).items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(11).font_family(mono()).text_color(t.foreground).child(a.title))
        .child(div().flex_none().text_size(11).text_color(t.dim).child(ago(a.created))))
      .child(div().w_full().truncate().text_size(10).text_color(copied ? t.ansi2 : t.dim)
        .child(copied ? "Copied the command that allows it" : a.detail || "sbx policy approval ls"));
  }

  details(t, m, s) {
    const d = s.demo ? { data: s.demo } : detailsOf(s), x = d?.data;
    const fresh = s.blocked.filter((b) => b.fresh).length;
    const facts = [
      ["Status", `${s.status}${s.detached ? " (detached)" : ""}`],
      ["Agent", s.agent],
      ["Workspace", `${shortPath(s.workspace)}${s.mounts > 1 ? `  (+${s.mounts - 1} more)` : ""}`],
      ["Network", m.policyNote ? "" : `${plural(s.allowed, "host")} reached, ${s.blocked.length} blocked`],
      ["Ports", s.ports.join(", ")],
      ["Last used", ago(s.used)],
      ["Created", ago(s.created)],
      ["Image", x?.image],
      ["Auth", x?.auth_mode],
      ["Policy", x?.network_policy?.scope ? `${x.network_policy.scope} scope` : ""],
      ["Sessions", x && Number.isFinite(x.sessions) ? String(x.sessions) : ""],
      ["Kits", (x?.kits ?? []).map((kit) => baseName(String(kit).replace(/@sha256:.*$/, ""))).join(", ")],
      ["Secrets", (x?.secrets ?? []).map((k) => k?.name).filter(Boolean).join(", ")],
      ["ID", s.id],
    ].filter(([, value]) => Boolean(value));
    return v_flex().w_full().pl(26).pr(10).pb(10).pt(2).gap(8)
      .when(s.blocked.length > 0, (el) => el.child(v_flex().w_full().gap(2)
        .child(h_flex().w_full().px(8).gap(8).items_center()
          .child(div().flex_1().min_w(0).truncate().text_size(10).font_semibold().text_color(fresh ? t.ansi1 : t.dim).child("BLOCKED EGRESS"))
          .when(fresh > 0, (e) => e.child(div().id(`sbx-seen-${s.key}`).flex_none().px(6).h(18).flex().items_center().rounded(5)
            .text_size(11).text_color(t.muted).cursor_pointer().hover((st) => st.bg(t.hover).text_color(t.foreground))
            .tooltip("Stop counting these until they are blocked again")
            .on_click((_e, cx) => { cx.stop_propagation(); markSeen(s); cx.notify(); })
            .child("Mark seen"))))
        .children(s.blocked.slice(0, MAX_HOSTS).map((b) => this.blockedRow(t, s, b)))
        .when(s.blocked.length > MAX_HOSTS, (e) => e.child(div().px(8).text_size(11).text_color(t.dim)
          .child(`and ${s.blocked.length - MAX_HOSTS} more: sbx policy log ${s.name}`)))))
      .when(s.approvals.length > 0, (el) => el.child(v_flex().w_full().gap(2)
        .child(div().px(8).text_size(10).font_semibold().text_color(t.ansi3).child("WAITING FOR APPROVAL"))
        .children(s.approvals.map((a) => this.approvalRow(t, s, a)))))
      .child(v_flex().w_full().px(8).gap(3)
        .children(facts.map(([label, value]) => this.fact(t, `sbx-fact-${s.key}-${label}`, label, value)))
        .when(Boolean(d?.loading) && !x, (el) => el.child(div().text_size(11).text_color(t.dim).child("Loading details…")))
        .when(Boolean(d?.error), (el) => el.child(div().text_size(11).text_color(t.dim).child(d.error))));
  }

  sandboxRow(t, m, s) {
    const open = this.open.has(s.key);
    const issues = sandboxIssues(s);
    const seen = s.blocked.length - s.blocked.filter((b) => b.fresh).length;
    const where = [`${s.status}${s.detached ? " (detached)" : ""}`, shortPath(s.workspace)].filter(Boolean).join(" · ");
    return v_flex().w_full()
      .child(h_flex().id(`sbx-row-${s.key}`).w_full().px(10).py(7).gap(9).items_center().rounded(8).cursor_pointer()
        .hover((st) => st.bg(t.hover))
        .on_click((_e, cx) => {
          if (open) this.open.delete(s.key);
          else { this.open.add(s.key); if (!s.demo) cx.spawn(async () => { await inspect(m, s); }); }
          cx.notify();
        })
        .child(h_flex().w(10).flex_none().justify_center().child(this.dot(t, s)))
        .child(v_flex().flex_1().min_w(0).gap(2)
          .child(h_flex().w_full().gap(6).items_center()
            .child(div().flex_1().min_w(0).truncate().text_size(13).font_medium()
              .text_color(s.kind === "stopped" ? t.muted : t.foreground).child(s.name))
            .children(issues.map((i) => this.pill(t, i.text, i.level === "error" ? t.ansi1 : t.ansi3, i.level === "error" ? "ban" : "alert")))
            .when(seen > 0 && issues.length === 0, (el) => el.child(this.pill(t, `${seen} blocked`, null, "ban")))
            .when(Boolean(s.agent) && issues.length < 2, (el) => el.child(this.pill(t, s.agent))))
          .child(h_flex().w_full().gap(8).items_center()
            .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(where))
            .when(Boolean(s.used), (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(ago(s.used))))))
        .child(svg(icon(open ? "chevron-down" : "chevron-right")).size(11).flex_none().text_color(t.dim)))
      .when(open, (el) => el.child(this.details(t, m, s)));
  }

  machineNote(t, m) {
    const running = m.sandboxes.filter((s) => s.kind === "running").length, total = m.sandboxes.length;
    if (m.phase === "loading") return svg(icon("spinner")).size(11).flex_none().text_color(t.dim).spin(900);
    const [text, color] = m.phase === "ok" ? [total ? `${running} of ${total} running` : "no sandboxes", t.dim]
      : m.phase === "missing" ? ["sbx not installed", t.dim]
      : m.phase === "offline" ? [m.note, t.dim]
      : m.phase === "down" ? [`daemon ${m.note}`, t.ansi3]
      : m.phase === "unreachable" ? ["unreachable", t.ansi3]
      : ["error", t.ansi1];
    return div().flex_none().text_size(11).text_color(color).child(text);
  }

  machine(t, m) {
    const folded = this.folded.has(m.key);
    const issues = machineIssues(m);
    const warnings = m.checks.filter((c) => c.status !== "fail" && c.status !== "error");
    const showWarnings = this.warnings.has(m.key);
    const rows = m.sandboxes.filter((s) => (this.filter === "running" ? s.kind === "running"
      : this.filter === "problems" ? sandboxIssues(s).length > 0 : true));
    return v_flex().w_full()
      .child(h_flex().id(`sbx-machine-${m.key}`).w_full().h(30).px(10).gap(7).items_center().cursor_pointer()
        .on_click((_e, cx) => { if (folded) this.folded.delete(m.key); else this.folded.add(m.key); cx.notify(); })
        .child(svg(icon(folded ? "chevron-right" : "chevron-down")).size(10).flex_none().text_color(t.dim))
        .child(svg(icon(m.name ? "server" : "laptop")).size(13).flex_none().text_color(t.muted))
        .child(div().flex_none().max_w(160).truncate().text_size(12).font_semibold().text_color(t.muted).child(m.name ?? "This computer"))
        .child(div().flex_1().min_w(8).h(1).bg(t.border))
        .child(this.machineNote(t, m)))
      .when(!folded, (el) => el
        .children(issues.map((issue, i) => this.issueRow(t, `sbx-issue-${m.key}-${i}`, issue)))
        .children(rows.map((s) => this.sandboxRow(t, m, s)))
        .when(m.phase === "ok" && m.sandboxes.length === 0, (e) => e.child(div().px(12).py(5).text_size(12).text_color(t.dim)
          .child("No sandboxes here. Create one with: sbx run <agent>")))
        .when(warnings.length > 0 && this.filter !== "running", (e) => e
          .child(h_flex().id(`sbx-warnings-${m.key}`).w_full().px(12).py(4).gap(6).items_center().cursor_pointer()
            .text_size(11).text_color(t.dim).hover((st) => st.text_color(t.muted))
            .on_click((_e, cx) => { if (showWarnings) this.warnings.delete(m.key); else this.warnings.add(m.key); cx.notify(); })
            .child(svg(icon(showWarnings ? "chevron-down" : "chevron-right")).size(9).flex_none())
            .child(`${plural(warnings.length, "warning")} from sbx diagnose`))
          .when(showWarnings, (x) => x.children(warnings.map((c, i) => this.issueRow(t, `sbx-warning-${m.key}-${i}`,
            { level: "info", text: `${c.name}: ${c.message}`, detail: c.hint || c.detail }))))));
  }

  panel(t) {
    const src = this.source();
    const { total, running, problems } = summary(src.machines);
    const dialog = this.role === "dialog";
    const quiet = src.loaded && this.filter === "problems" && problems === 0;
    // A dialog is as tall as its content, and a list that scrolls has none: give it a height.
    return v_flex().id("sbx").w_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(13)
      .when(dialog, (el) => el.h(DIALOG_HEIGHT))
      .when(!dialog, (el) => el.h_full().rounded(10).bg(t.background).border_1().border_color(t.border))
      .child(h_flex().h(40).flex_none().px(12).gap(8).items_center().border_b(1).border_color(t.border)
        .child(svg(icon("box")).size(15).flex_none().text_color(t.muted))
        .child(div().flex_1().min_w(0).truncate().font_semibold().child("Sandboxes"))
        .child(div().id("sbx-refresh").size(24).flex_none().flex().items_center().justify_center().rounded(6).cursor_pointer()
          .text_color(t.muted).hover((st) => st.bg(t.hover).text_color(t.foreground))
          .tooltip(this.demo ? "Sample data" : src.at ? `Checked ${ago(src.at)}. Click to check again.` : "Checking…")
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => this.load(cx, true))
          .child(src.loading ? svg(icon("spinner")).size(13).spin(900) : svg(icon("refresh")).size(14))))
      .child(h_flex().flex_none().w_full().px(10).py(8).gap(6).items_center()
        .child(this.chip(t, "all", "All", total))
        .child(this.chip(t, "running", "Running", running, t.ansi2))
        .child(this.chip(t, "problems", "Problems", problems, problems ? t.ansi1 : t.dim)))
      .child(!src.loaded
        ? v_flex().flex_1().min_h(0).items_center().justify_center().gap(10).p(24)
          .child(svg(icon("spinner")).size(20).flex_none().text_color(t.accent).spin(900))
          .child(div().text_size(12).text_color(t.muted).child("Looking for sandboxes…"))
        : v_flex().id("sbx-list").flex_1().min_h(0).pb(10).overflow_y_scrollbar()
          .children(src.machines.map((m) => this.machine(t, m)))
          .when(quiet, (el) => el.child(h_flex().w_full().px(12).py(14).gap(8).items_center().justify_center()
            .child(svg(icon("check")).size(13).flex_none().text_color(t.ansi2))
            .child(div().text_size(12).text_color(t.muted).child("No problems found")))));
  }

  render() {
    const t = theme();
    return this.role === "button" ? this.button(t) : this.panel(t);
  }
}
