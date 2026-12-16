/* Universal Health: renders the gold-layer JSON as SVG charts. No libraries. */
(() => {
  "use strict";

  const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  const C = {};
  const INCOME = [
    { code: "WB_LI", name: "Low income", color: "--o-li" },
    { code: "WB_LMI", name: "Lower middle income", color: "--o-lmi" },
    { code: "WB_UMI", name: "Upper middle income", color: "--o-umi" },
    { code: "WB_HI", name: "High income", color: "--o-hi" },
  ];
  const INCOME_BY_NAME = Object.fromEntries(INCOME.map((g) => [g.name, g]));
  const NS = "http://www.w3.org/2000/svg";
  let DATA, MEAS, currentIso;
  const renderers = {};      // chart key -> () => void (redraw)
  const tables = {};         // chart key -> () => table html

  /* ---------- helpers ---------- */
  const fmt = (v, d = 0) => v == null ? "–" : Number(v).toLocaleString("en", { minimumFractionDigits: d, maximumFractionDigits: d });
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  function el(name, attrs = {}, parent) {
    const n = document.createElementNS(NS, name);
    for (const [k, v] of Object.entries(attrs)) if (v != null) n.setAttribute(k, v);
    if (parent) parent.appendChild(n);
    return n;
  }
  function svgText(parent, x, y, str, attrs = {}) {
    const t = el("text", { x, y, fill: C.ink2, "font-size": 12, ...attrs }, parent);
    t.textContent = str;
    return t;
  }
  function niceMax(v) {
    const p = Math.pow(10, Math.floor(Math.log10(v)));
    for (const m of [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= v) return m * p;
    return 10 * p;
  }
  // pick 3-5 intervals whose step is a round number (1, 2, 2.5 or 5 x 10^k)
  function ticks(max) {
    let n = 4;
    for (const k of [4, 5, 3, 2]) {
      const step = max / k, p = Math.pow(10, Math.floor(Math.log10(step)));
      if ([1, 2, 2.5, 5, 10].some((m) => Math.abs(step - m * p) < 1e-9 * max)) { n = k; break; }
    }
    return Array.from({ length: n + 1 }, (_, i) => +(i * max / n).toFixed(6));
  }
  // horizontal bar: square at baseline (x0), 4px rounded at the data end
  function hbarPath(x0, y, w, h, r = 4) {
    r = Math.min(r, w, h / 2);
    if (w <= 0) return "";
    return `M${x0},${y}H${x0 + w - r}Q${x0 + w},${y} ${x0 + w},${y + r}V${y + h - r}Q${x0 + w},${y + h} ${x0 + w - r},${y + h}H${x0}Z`;
  }
  function vbarPath(x, y0, w, h, r = 4) {
    r = Math.min(r, h, w / 2);
    if (h <= 0) return "";
    return `M${x},${y0}V${y0 - h + r}Q${x},${y0 - h} ${x + r},${y0 - h}H${x + w - r}Q${x + w},${y0 - h} ${x + w},${y0 - h + r}V${y0}Z`;
  }
  function plotOf(key) { return document.querySelector(`[data-chart="${key}"] .plot`); }
  function widthOf(node) { return Math.max(280, Math.floor(node.getBoundingClientRect().width)); }
  function newSvg(node, w, h, label) {
    node.innerHTML = "";
    const s = el("svg", { viewBox: `0 0 ${w} ${h}`, width: w, height: h, role: "img", "aria-label": label }, node);
    return s;
  }
  function legend(node, items) {
    const ul = document.createElement("ul");
    ul.className = "legend";
    ul.innerHTML = items.map((i) => `<li><span class="${i.kind || "sw"}${i.dash ? " dash" : ""}" style="${i.kind === "ln" ? "border-color" : "background"}:${i.color}"></span>${esc(i.name)}</li>`).join("");
    node.appendChild(ul);
  }
  function note(node, text) {
    const p = document.createElement("p");
    p.className = "note";
    p.textContent = text;
    node.appendChild(p);
  }

  /* ---------- tooltip ---------- */
  const tip = document.getElementById("tip");
  function showTip(evt, html) {
    tip.innerHTML = html;
    tip.hidden = false;
    const pad = 14, r = tip.getBoundingClientRect();
    let x = evt.clientX + pad, y = evt.clientY + pad;
    if (x + r.width > innerWidth - 8) x = evt.clientX - r.width - pad;
    if (y + r.height > innerHeight - 8) y = evt.clientY - r.height - pad;
    tip.style.left = Math.max(8, x) + "px";
    tip.style.top = Math.max(8, y) + "px";
  }
  const hideTip = () => { tip.hidden = true; };
  function hover(node, htmlFn) {
    node.style.cursor = "default";
    node.addEventListener("mousemove", (e) => showTip(e, htmlFn()));
    node.addEventListener("mouseleave", hideTip);
    node.setAttribute("tabindex", "0");
    node.addEventListener("focus", () => {
      const b = node.getBoundingClientRect();
      showTip({ clientX: b.right, clientY: b.top }, htmlFn());
    });
    node.addEventListener("blur", hideTip);
  }

  /* ---------- data access ---------- */
  const latestOf = (measure, area) => {
    const s = DATA.trend[measure]?.[area];
    return s && s.length ? s[s.length - 1] : null;  // [year, value]
  };
  const incomeRows = (measure) => INCOME.map((g) => {
    const p = latestOf(measure, g.code);
    return { label: g.name, year: p?.[0], value: p?.[1], color: C[g.color] };
  });

  /* ---------- chart: horizontal bars ---------- */
  function hbars(key, { rows, unit, decimals = 0, max, ref, label, color }) {
    const node = plotOf(key);
    const W = widthOf(node);
    const narrow = W < 420;
    const labelW = narrow ? 0 : 150, rowH = narrow ? 50 : 38, barH = 20, top = ref ? 22 : 6, valueW = 52;
    const H = top + rows.length * rowH + 26;
    const svg = newSvg(node, W, H, label);
    const x0 = labelW, x1 = W - valueW;
    const vmax = max ?? niceMax(Math.max(...rows.map((r) => r.value || 0), ref?.value || 0));
    const sx = (v) => x0 + (v / vmax) * (x1 - x0);
    for (const t of ticks(vmax)) {
      el("line", { x1: sx(t), x2: sx(t), y1: top, y2: H - 20, stroke: C.grid, "stroke-width": 1 }, svg);
      svgText(svg, sx(t), H - 4, fmt(t), { "text-anchor": t === 0 ? "start" : "middle" });
    }
    rows.forEach((r, i) => {
      const yBand = top + i * rowH;
      const y = narrow ? yBand + 20 : yBand + (rowH - barH) / 2;
      svgText(svg, narrow ? 0 : labelW - 10, narrow ? yBand + 14 : y + barH / 2 + 4, r.label,
        { "text-anchor": narrow ? "start" : "end", fill: C.ink, "font-size": 13, class: "val",
          stroke: C.surface, "stroke-width": 4, "paint-order": "stroke", "stroke-linejoin": "round" });
      if (r.value == null) { svgText(svg, x0 + 4, y + barH / 2 + 4, "no data"); return; }
      el("path", { d: hbarPath(x0, y, sx(r.value) - x0, barH), fill: r.color || color || C.accent }, svg);
      svgText(svg, sx(r.value) + 6, y + barH / 2 + 4, fmt(r.value, decimals) + (unit === "%" ? "%" : ""),
        { fill: C.ink, "font-size": 13, "font-weight": 600, stroke: C.surface, "stroke-width": 4, "paint-order": "stroke", "stroke-linejoin": "round", class: "val" });
      const hit = el("rect", { x: 0, y: yBand, width: W, height: rowH, fill: "transparent" }, svg);
      hover(hit, () => `<b>${esc(r.label)}</b><br>${fmt(r.value, decimals)}${unit === "%" ? "%" : " " + esc(unit)} · ${r.year ?? ""}`);
    });
    el("line", { x1: x0, x2: x0, y1: top, y2: H - 20, stroke: C.axis, "stroke-width": 1 }, svg);
    if (ref && ref.value != null) {
      const x = sx(ref.value);
      const refLine = el("line", { x1: x, x2: x, y1: top - 4, y2: H - 20, stroke: C.ref, "stroke-width": 1.5, "stroke-dasharray": "6 4" });
      svg.appendChild(refLine);  // over the bars; value labels move above it so the line never crosses a number
      svg.querySelectorAll("text.val, rect").forEach((n) => svg.appendChild(n));
      svgText(svg, x, top - 8, `${ref.label} ${fmt(ref.value, decimals)}${unit === "%" ? "%" : ""}`,
        { "text-anchor": x > W - 70 ? "end" : "middle", fill: C.ink2, "font-size": 12 });
    }
    tables[key] = () => table(["Group", `Value (${unit})`, "Year"],
      rows.map((r) => [r.label, fmt(r.value, decimals), r.year ?? "–"]).concat(ref ? [[ref.label, fmt(ref.value, decimals), ref.year ?? ""]] : []));
  }

  /* ---------- chart: stacked horizontal bars ---------- */
  function stacked(key, { rows, segs, label, unit }) {
    const node = plotOf(key);
    node.innerHTML = "";
    legend(node, segs.map((s) => ({ name: s.name, color: s.color })));
    const W = widthOf(node);
    const narrow = W < 420;
    const labelW = narrow ? 0 : 150, rowH = narrow ? 50 : 38, barH = 20, top = 6, valueW = 52;
    const H = top + rows.length * rowH + 26;
    const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: "img", "aria-label": label }, node);
    const x0 = labelW, x1 = W - valueW;
    const vmax = niceMax(Math.max(...rows.map((r) => r.values.reduce((a, b) => a + (b || 0), 0))));
    const sx = (v) => x0 + (v / vmax) * (x1 - x0);
    for (const t of ticks(vmax)) {
      el("line", { x1: sx(t), x2: sx(t), y1: top, y2: H - 20, stroke: C.grid }, svg);
      svgText(svg, sx(t), H - 4, fmt(t), { "text-anchor": t === 0 ? "start" : "middle" });
    }
    rows.forEach((r, i) => {
      const yBand = top + i * rowH;
      const y = narrow ? yBand + 20 : yBand + (rowH - barH) / 2;
      svgText(svg, narrow ? 0 : labelW - 10, narrow ? yBand + 14 : y + barH / 2 + 4, r.label,
        { "text-anchor": narrow ? "start" : "end", fill: C.ink, "font-size": 13 });
      let acc = 0;
      r.values.forEach((v, j) => {
        const xa = sx(acc), w = sx(acc + v) - xa - (j < r.values.length - 1 ? 2 : 0);  // 2px surface gap
        const last = j === r.values.length - 1;
        el(last ? "path" : "rect", last ? { d: hbarPath(xa, y, w, barH), fill: segs[j].color }
          : { x: xa, y, width: Math.max(0, w), height: barH, fill: segs[j].color }, svg);
        acc += v;
      });
      svgText(svg, sx(acc) + 6, y + barH / 2 + 4, fmt(acc), { fill: C.ink, "font-size": 13, "font-weight": 600 });
      const hit = el("rect", { x: 0, y: yBand, width: W, height: rowH, fill: "transparent" }, svg);
      hover(hit, () => `<b>${esc(r.label)}</b> · ${r.year}<br>` + segs.map((s, j) =>
        `<div class="row"><span class="k" style="background:${s.color}"></span>${esc(s.name)}: ${fmt(r.values[j])} ${unit}</div>`).join("")
        + `<div>Total: <b>${fmt(acc)} ${unit}</b></div>`);
    });
    el("line", { x1: x0, x2: x0, y1: top, y2: H - 20, stroke: C.axis }, svg);
    tables[key] = () => table(["Group", ...segs.map((s) => s.name), "Total", "Year"],
      rows.map((r) => [r.label, ...r.values.map((v) => fmt(v)), fmt(r.values.reduce((a, b) => a + b, 0)), r.year]));
  }

  /* ---------- chart: lines with crosshair ---------- */
  function lines(key, { series, label, yMax = 100, unit = "" }) {
    const node = plotOf(key);
    node.innerHTML = "";
    legend(node, series.map((s) => ({ name: s.name, color: s.color, kind: "ln", dash: s.dash })));
    const W = widthOf(node), H = Math.round(Math.min(300, Math.max(220, W * 0.55)));
    const m = { l: 34, r: 14, t: 8, b: 24 };
    const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: "img", "aria-label": label }, node);
    const years = [...new Set(series.flatMap((s) => s.points.map((p) => p[0])))].sort((a, b) => a - b);
    const y0 = years[0], y1 = years[years.length - 1];
    const sx = (y) => m.l + ((y - y0) / (y1 - y0)) * (W - m.l - m.r);
    const sy = (v) => H - m.b - (v / yMax) * (H - m.t - m.b);
    for (const t of ticks(yMax)) {
      el("line", { x1: m.l, x2: W - m.r, y1: sy(t), y2: sy(t), stroke: t === 0 ? C.axis : C.grid }, svg);
      svgText(svg, m.l - 6, sy(t) + 4, fmt(t), { "text-anchor": "end" });
    }
    const span = y1 - y0, step = span > 16 ? 5 : span > 8 ? 2 : 1;
    for (let y = Math.ceil(y0 / step) * step; y <= y1; y += step) svgText(svg, sx(y), H - 6, y, { "text-anchor": "middle" });
    for (const s of series) {
      el("path", {
        d: s.points.map((p, i) => `${i ? "L" : "M"}${sx(p[0]).toFixed(1)},${sy(p[1]).toFixed(1)}`).join(""),
        fill: "none", stroke: s.color, "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round",
        "stroke-dasharray": s.dash ? "6 4" : null,
      }, svg);
      const last = s.points[s.points.length - 1];
      el("circle", { cx: sx(last[0]), cy: sy(last[1]), r: 4, fill: s.color, stroke: C.surface, "stroke-width": 2 }, svg);
    }
    const cross = el("line", { y1: m.t, y2: H - m.b, stroke: C.axis, "stroke-width": 1, visibility: "hidden" }, svg);
    const dots = series.map((s) => el("circle", { r: 4, fill: s.color, stroke: C.surface, "stroke-width": 2, visibility: "hidden" }, svg));
    const hit = el("rect", { x: m.l, y: m.t, width: W - m.l - m.r, height: H - m.t - m.b, fill: "transparent" }, svg);
    const nearestYear = (evt) => {
      const b = svg.getBoundingClientRect();
      const px = ((evt.clientX - b.left) / b.width) * W;
      return years.reduce((a, y) => Math.abs(sx(y) - px) < Math.abs(sx(a) - px) ? y : a, years[0]);
    };
    hit.addEventListener("mousemove", (e) => {
      const yr = nearestYear(e);
      cross.setAttribute("x1", sx(yr)); cross.setAttribute("x2", sx(yr)); cross.setAttribute("visibility", "visible");
      const rows = [];
      series.forEach((s, i) => {
        const p = s.points.find((q) => q[0] === yr);
        if (p) { dots[i].setAttribute("cx", sx(yr)); dots[i].setAttribute("cy", sy(p[1])); dots[i].setAttribute("visibility", "visible"); }
        else dots[i].setAttribute("visibility", "hidden");
        rows.push(`<div class="row"><span class="k" style="background:${s.color}"></span>${esc(s.name)}: <b>${p ? fmt(p[1]) + unit : "–"}</b></div>`);
      });
      showTip(e, `<b>${yr}</b>${rows.join("")}`);
    });
    hit.addEventListener("mouseleave", () => { hideTip(); cross.setAttribute("visibility", "hidden"); dots.forEach((d) => d.setAttribute("visibility", "hidden")); });
    tables[key] = () => table(["Year", ...series.map((s) => s.name)],
      years.map((y) => [y, ...series.map((s) => fmt(s.points.find((p) => p[0] === y)?.[1]))]));
  }

  /* ---------- chart: columns (wealth quintiles) ---------- */
  function columns(key, { values, labels, label, color, emptyText }) {
    const node = plotOf(key);
    if (!values) { node.innerHTML = `<p class="note">${esc(emptyText)}</p>`; tables[key] = () => `<p class="note">${esc(emptyText)}</p>`; return; }
    const W = widthOf(node), H = 240, m = { l: 34, r: 8, t: 22, b: 40 };
    const svg = newSvg(node, W, H, label);
    const vmax = niceMax(Math.max(...values, 1));
    const sy = (v) => H - m.b - (v / vmax) * (H - m.t - m.b);
    for (const t of ticks(vmax)) {
      el("line", { x1: m.l, x2: W - m.r, y1: sy(t), y2: sy(t), stroke: t === 0 ? C.axis : C.grid }, svg);
      svgText(svg, m.l - 6, sy(t) + 4, fmt(t) + "%", { "text-anchor": "end" });
    }
    const band = (W - m.l - m.r) / values.length, bw = Math.min(40, band * 0.55);
    values.forEach((v, i) => {
      const x = m.l + i * band + (band - bw) / 2;
      el("path", { d: vbarPath(x, sy(0), bw, sy(0) - sy(v)), fill: color }, svg);
      svgText(svg, x + bw / 2, sy(v) - 6, fmt(v, 1) + "%", { "text-anchor": "middle", fill: C.ink, "font-weight": 600 });
      const [a, b] = labels[i].split("\n");
      svgText(svg, x + bw / 2, H - m.b + 16, a, { "text-anchor": "middle", fill: C.ink });
      if (b) svgText(svg, x + bw / 2, H - m.b + 30, b, { "text-anchor": "middle" });
      const hit = el("rect", { x: m.l + i * band, y: m.t, width: band, height: H - m.t - m.b, fill: "transparent" }, svg);
      hover(hit, () => `<b>${esc(labels[i].replace("\n", " "))}</b><br>${fmt(v, 1)}% face financial hardship`);
    });
    note(node, "The 2025 SDG definition measures health spending against the money left after basic needs. Households in poverty have little or none left, so even small health payments count as hardship. That is why the poorest fifth is so high.");
    tables[key] = () => table(["Household wealth", "Facing hardship (%)"], values.map((v, i) => [labels[i].replace("\n", " "), fmt(v, 1)]));
  }

  /* ---------- chart: country vs income group vs world (one row per measure, own scale) ---------- */
  function compare(key, country) {
    const node = plotOf(key);
    node.innerHTML = "";
    const g = INCOME_BY_NAME[country.income_group];
    const keys = [
      { name: country.name, color: C.s1 },
      { name: g ? g.name : "Income group", color: C.s2 },
      { name: "World", color: C.s3 },
    ];
    legend(node, keys.map((k) => ({ ...k, kind: "dot" })));
    const list = ["UHC_INDEX_REPORTED", "HWF_0001", "HWF_0006", "GHED_OOPSCHE_SHA2011", "FH_PCT_TOTAL", "FH_PCT_IMPOV"];
    const W = widthOf(node), rowH = 62, m = { l: 4, r: 18 };
    const H = list.length * rowH + 4;
    const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: "img", "aria-label": `${country.name} compared with its income group and the world` }, node);
    const out = [];
    list.forEach((code, i) => {
      const meas = MEAS[code];
      const cv = country.values[code];
      const gv = g ? latestOf(code, g.code) : null;
      const wv = latestOf(code, "GLOBAL");
      const pts = [cv, gv, wv];
      const all = DATA.countries.map((c) => c.values[code]?.[1]).filter((v) => v != null);
      const vmax = meas.unit === "%" || meas.unit === "index 0-100" ? 100 : niceMax(Math.max(...all, ...pts.map((p) => p?.[1] || 0)));
      const y = i * rowH;
      const sx = (v) => m.l + (v / vmax) * (W - m.l - m.r);
      svgText(svg, m.l, y + 16, meas.short_name + (meas.unit === "%" ? " (%)" : meas.unit === "per 10 000" ? " (per 10,000)" : " (0–100)"), { fill: C.ink, "font-size": 13 });
      svgText(svg, W - m.r, y + 16, cv ? fmt(cv[1], +meas.decimals) : "no data", { "text-anchor": "end", fill: C.ink, "font-size": 13, "font-weight": 600 });
      const ty = y + 34;
      el("line", { x1: sx(0), x2: sx(vmax), y1: ty, y2: ty, stroke: C.grid, "stroke-width": 6, "stroke-linecap": "round" }, svg);
      svgText(svg, sx(0), ty + 18, "0", { "font-size": 11 });
      svgText(svg, sx(vmax), ty + 18, fmt(vmax), { "font-size": 11, "text-anchor": "end" });
      // draw world, group, then country on top
      [2, 1, 0].forEach((j) => {
        const p = pts[j];
        if (!p) return;
        el("circle", { cx: sx(p[1]), cy: ty, r: j === 0 ? 7 : 5.5, fill: keys[j].color, stroke: C.surface, "stroke-width": 2 }, svg);
      });
      const hit = el("rect", { x: 0, y, width: W, height: rowH, fill: "transparent" }, svg);
      hover(hit, () => `<b>${esc(meas.measure_name)}</b>` + pts.map((p, j) =>
        `<div class="row"><span class="k" style="background:${keys[j].color};border-radius:50%"></span>${esc(keys[j].name)}: <b>${p ? fmt(p[1], +meas.decimals) : "no data"}</b>${p ? " · " + p[0] : ""}</div>`).join(""));
      out.push([meas.measure_name, cv ? fmt(cv[1], +meas.decimals) : "–", cv?.[0] ?? "–", gv ? fmt(gv[1], +meas.decimals) : "–", wv ? fmt(wv[1], +meas.decimals) : "–"]);
    });
    tables[key] = () => table(["Measure", country.name, "Year", g ? g.name : "Group", "World"], out);
  }

  /* ---------- table view toggle ---------- */
  function table(head, rows) {
    const isNum = (v) => /^[\d,.–-]+%?$/.test(String(v));
    return `<table class="data"><thead><tr>${head.map((h, i) => `<th class="${i ? "n" : ""}">${esc(h)}</th>`).join("")}</tr></thead><tbody>${
      rows.map((r) => `<tr>${r.map((c, i) => `<td class="${i && isNum(c) ? "n" : ""}">${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
  }
  document.addEventListener("click", (e) => {
    const b = e.target.closest(".tbl-btn");
    if (!b) return;
    const fig = b.closest("[data-chart]"), key = fig.dataset.chart, plot = fig.querySelector(".plot");
    const showing = b.dataset.on === "1";
    b.dataset.on = showing ? "0" : "1";
    b.textContent = showing ? "Show table" : "Show chart";
    if (showing) renderers[key](); else plot.innerHTML = tables[key]();
  });

  /* ---------- sections ---------- */
  function setYear(key, y) { document.querySelectorAll(`[data-year="${key}"]`).forEach((n) => { n.textContent = y ?? ""; }); }

  function renderKpis() {
    document.getElementById("kpis").innerHTML = DATA.headline.map((h) => `
      <div class="kpi">
        <div class="v">${esc(h.display_value)}</div>
        <div class="u">${esc(h.unit_text)}</div>
        <p class="l">${esc(h.label)}</p>
        <div class="s"><a href="${esc(h.source_url)}" target="_blank" rel="noopener">${esc(h.source_name)}</a> · ${esc(h.year)}</div>
      </div>`).join("");
  }

  function renderFindings() {
    document.getElementById("findings").innerHTML = DATA.literacy.map((f) => `
      <div class="finding">
        <p class="fig">${esc(f.figure)}</p>
        <p class="what">${esc(f.finding)}</p>
        <p class="where">${esc(f.place)} · ${esc(f.year)}</p>
        <div class="src"><a href="${esc(f.source_url)}" target="_blank" rel="noopener">${esc(f.source_name)}</a></div>
      </div>`).join("");
  }

  function defineCharts() {
    renderers["uhc-bars"] = () => {
      const rows = incomeRows("UHC_INDEX_REPORTED");
      const w = latestOf("UHC_INDEX_REPORTED", "GLOBAL");
      setYear("uhc", w?.[0]);
      hbars("uhc-bars", { rows, unit: "index 0-100", max: 100, ref: { label: "World", value: w?.[1], year: w?.[0] }, label: "Service coverage index by income group" });
    };
    renderers["uhc-trend"] = () => {
      const series = INCOME.map((g) => ({ name: g.name, color: C[g.color], points: DATA.trend.UHC_INDEX_REPORTED[g.code] }))
        .concat([{ name: "World", color: C.ref, dash: true, points: DATA.trend.UHC_INDEX_REPORTED.GLOBAL }]);
      lines("uhc-trend", { series, label: "Service coverage index over time by income group" });
    };
    renderers.doctors = () => {
      const w = latestOf("HWF_0001", "GLOBAL");
      setYear("doctors", w?.[0]);
      hbars("doctors", { rows: incomeRows("HWF_0001").map((r) => ({ ...r, color: C.accent })), unit: "per 10,000", decimals: 1, ref: { label: "World", value: w?.[1], year: w?.[0] }, label: "Doctors per 10,000 people by income group" });
    };
    renderers.nurses = () => {
      const w = latestOf("HWF_0006", "GLOBAL");
      setYear("nurses", w?.[0]);
      hbars("nurses", { rows: incomeRows("HWF_0006").map((r) => ({ ...r, color: C.accent })), unit: "per 10,000", decimals: 1, ref: { label: "World", value: w?.[1], year: w?.[0] }, label: "Nurses and midwives per 10,000 people by income group" });
    };
    renderers.hardship = () => {
      const rows = [{ code: "GLOBAL", name: "World" }, ...INCOME].map((g) => {
        const a = latestOf("FH_MILLION_IMPOV", g.code), b = latestOf("FH_MILLION_LARGE", g.code);
        return { label: g.name, year: a?.[0], values: [a?.[1] || 0, b?.[1] || 0] };
      });
      setYear("hardship", rows[0].year);
      stacked("hardship", {
        rows, unit: "million", label: "People facing financial hardship from health costs by income group",
        segs: [{ name: "Pushed into or further into poverty", color: C.s1 }, { name: "Very large spending for their budget", color: C.s2 }],
      });
    };
    renderers.oop = () => {
      const w = latestOf("GHED_OOPSCHE_SHA2011", "GLOBAL");
      setYear("oop", w?.[0]);
      hbars("oop", { rows: incomeRows("GHED_OOPSCHE_SHA2011").map((r) => ({ ...r, color: C.accent })), unit: "%", decimals: 0, max: 100, ref: { label: "World", value: w?.[1], year: w?.[0] }, label: "Out-of-pocket share of health spending by income group" });
    };
    renderers.compare = () => compare("compare", DATA.countries.find((c) => c.iso3 === currentIso));
    renderers.wealth = () => {
      const c = DATA.countries.find((x) => x.iso3 === currentIso);
      const w = DATA.wealth[currentIso];
      setYear("wealth", w ? `${c.name}, ${w.year}` : c.name);
      columns("wealth", {
        values: w?.q, color: C.s1, label: `Financial hardship by wealth quintile in ${c.name}`,
        labels: ["Poorest\nfifth", "Second", "Middle", "Fourth", "Richest\nfifth"],
        emptyText: `No household survey breakdown by wealth is published for ${c.name}.`,
      });
    };
  }

  function renderAll() {
    for (const [key, fn] of Object.entries(renderers)) {
      const b = document.querySelector(`[data-chart="${key}"] .tbl-btn`);
      if (b && b.dataset.on === "1") { fn(); plotOf(key).innerHTML = tables[key](); } else fn();
    }
  }

  function setupPicker() {
    const sel = document.getElementById("country");
    sel.innerHTML = DATA.countries.map((c) => `<option value="${c.iso3}">${esc(c.name)}</option>`).join("");
    const fromHash = location.hash.slice(1).toUpperCase();
    currentIso = DATA.countries.some((c) => c.iso3 === fromHash) ? fromHash : "IND";
    sel.value = currentIso;
    const noteEl = document.getElementById("country-note");
    const update = () => {
      const c = DATA.countries.find((x) => x.iso3 === currentIso);
      noteEl.textContent = `${c.income_group}${c.region ? " · WHO region: " + c.region : ""}`;
    };
    update();
    sel.addEventListener("change", () => {
      currentIso = sel.value;
      history.replaceState(null, "", "#" + currentIso.toLowerCase());
      update();
      ["compare", "wealth"].forEach((k) => {
        const b = document.querySelector(`[data-chart="${k}"] .tbl-btn`);
        renderers[k]();
        if (b.dataset.on === "1") plotOf(k).innerHTML = tables[k]();
      });
    });
  }

  function renderMeta() {
    const d = DATA.data_loaded_at_utc ? new Date(DATA.data_loaded_at_utc) : null;
    const when = d ? d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) : "unknown";
    document.getElementById("meta").textContent = `Data refreshed ${when} · ${DATA.countries.length} countries · Sources: WHO Global Health Observatory, World Bank`;
    document.getElementById("meta-foot").textContent = `Data refreshed ${when}.`;
    const srcs = new Map();
    DATA.measures.forEach((m) => srcs.set(m.source_url, m.source_name));
    DATA.headline.concat(DATA.literacy).forEach((h) => srcs.set(h.source_url, h.source_name));
    srcs.set("https://data.worldbank.org/", "World Bank: country income groups and population");
    document.getElementById("sources").innerHTML = [...srcs].map(([u, n]) => `<li><a href="${esc(u)}" target="_blank" rel="noopener">${esc(n)}</a></li>`).join("");
  }

  async function init() {
    for (const [k, v] of Object.entries({ ink: "--ink", ink2: "--ink-2", grid: "--grid", axis: "--axis", accent: "--accent", surface: "--surface", ref: "--ref", s1: "--s1", s2: "--s2", s3: "--s3" })) C[k] = css(v);
    INCOME.forEach((g) => { C[g.color] = css(g.color); });
    try {
      DATA = await (await fetch("data/universal-health.json")).json();
    } catch (e) {
      document.getElementById("meta").textContent = "Could not load the data file. Run the pipeline (see README).";
      return;
    }
    MEAS = Object.fromEntries(DATA.measures.map((m) => [m.measure_code, m]));
    renderMeta();
    renderKpis();
    renderFindings();
    setupPicker();
    defineCharts();
    renderAll();
    let lastW = innerWidth;
    addEventListener("resize", () => {
      if (Math.abs(innerWidth - lastW) < 20) return;
      lastW = innerWidth;
      clearTimeout(init.t);
      init.t = setTimeout(renderAll, 150);
    });
  }
  init();
})();
