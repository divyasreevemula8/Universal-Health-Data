// Records a paced walkthrough of the dashboard to MP4 (1920x1080, 30 fps).
// Needs the local preview running (node web/serve.js) and the ffmpeg path as the first argument:
//   node record.js "<path to ffmpeg.exe>"
// Every frame is a real browser screenshot, so timing is exact regardless of machine speed.
const puppeteer = require("puppeteer-core");
const { spawn } = require("child_process");
const path = require("path");

const FFMPEG = process.argv[2];
const EDGE = process.env.BROWSER || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const URL = "http://localhost:5179/#ind";
const OUT = path.join(__dirname, "universal-health-walkthrough.mp4");
const FPS = 30, W = 1280, H = 720, SCALE = 1.5, STRIP = 76;

const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

(async () => {
  const ff = spawn(FFMPEG, ["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(FPS), "-c:v", "mjpeg", "-i", "-",
    "-c:v", "libx264", "-preset", "slow", "-crf", "18", "-pix_fmt", "yuv420p", "-movflags", "+faststart", OUT], { stdio: ["pipe", "inherit", "inherit"] });

  // Start the browser ourselves and connect over DevTools (puppeteer's own launcher fails on this machine).
  const PORT = 9334;
  const chrome = spawn(EDGE, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run", "--mute-audio",
    `--user-data-dir=${path.join(require("os").tmpdir(), "uh-video-" + Date.now())}`, `--remote-debugging-port=${PORT}`, "about:blank"], { stdio: "ignore" });
  let browser;
  for (let i = 0; i < 50 && !browser; i++) {
    await new Promise((r) => setTimeout(r, 200));
    browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${PORT}`, defaultViewport: null }).catch(() => null);
  }
  if (!browser) throw new Error("browser did not start");
  const page = await browser.newPage();
  await page.setViewport({ width: W, height: H, deviceScaleFactor: SCALE });
  await page.goto(URL, { waitUntil: "networkidle0" });
  await page.evaluate(() => document.fonts.ready);

  // Caption: plain text on the page's own colour, no box, no shadow. Cursor: a small arrow so hovers are visible.
  await page.evaluate((STRIP) => {
    const st = document.createElement("style");
    st.textContent = `
      html{scroll-behavior:auto!important} body{padding-bottom:${STRIP}px}
      #vcap{position:fixed;left:0;right:0;bottom:0;height:${STRIP}px;background:var(--page);z-index:50;display:flex;align-items:center}
      #vcap div{max-width:1120px;width:100%;margin:0 auto;padding:0 24px;font:600 24px/1.25 "Source Sans 3",system-ui,sans-serif;color:var(--ink);transition:none}
      #vcur{position:fixed;left:0;top:0;width:16px;height:22px;z-index:60;pointer-events:none;display:none}`;
    document.head.appendChild(st);
    document.body.insertAdjacentHTML("beforeend",
      `<div id="vcap"><div></div></div><svg id="vcur" viewBox="0 0 16 22"><path d="M1 1 L1 17.5 L5.2 13.6 L8.1 20.4 L10.9 19.2 L8.1 12.6 L13.8 12.6 Z" fill="#1f2a37" stroke="#ffffff" stroke-width="1.2" stroke-linejoin="round"/></svg>`);
  }, STRIP);

  await page.evaluate(() => {
    let prev = null;
    const fire = (el, type, x, y, rel, bubbles = true) => el.dispatchEvent(new MouseEvent(type, { bubbles, clientX: x, clientY: y, relatedTarget: rel }));
    window.__hoverAt = (x, y) => {
      const el = x < 0 ? null : document.elementFromPoint(x, y);
      if (prev && prev !== el) { fire(prev, "mouseout", x, y, el); fire(prev, "mouseleave", x, y, el, false); }
      if (el) { if (el !== prev) { fire(el, "mouseover", x, y, prev); fire(el, "mouseenter", x, y, prev, false); } fire(el, "mousemove", x, y, null); }
      prev = el;
    };
  });

  let frames = 0;
  const shot = async () => {
    const buf = await page.screenshot({ type: "jpeg", quality: 92, captureBeyondViewport: false });
    if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once("drain", r));
    frames++;
  };
  const hold = async (sec) => { for (let i = 0; i < Math.round(sec * FPS); i++) await shot(); };
  const setCapOpacity = (o) => page.evaluate((o) => { document.querySelector("#vcap div").style.opacity = o; }, o);
  const caption = async (text) => {
    const fade = 8;
    const had = await page.evaluate(() => document.querySelector("#vcap div").textContent);
    if (had) for (let i = fade; i >= 0; i--) { await setCapOpacity(i / fade); await shot(); }
    await page.evaluate((t) => { document.querySelector("#vcap div").textContent = t; }, text);
    if (text) for (let i = 0; i <= fade; i++) { await setCapOpacity(i / fade); await shot(); }
  };
  // fade the caption out before moving on, so a caption never sits over the wrong section
  const quiet = () => caption("");
  const docTop = (sel) => page.evaluate((s) => Math.round(document.querySelector(s).getBoundingClientRect().top + scrollY), sel);
  const scrollTo = async (y, sec = 1.4) => {
    const from = await page.evaluate(() => scrollY);
    const n = Math.round(sec * FPS);
    for (let i = 1; i <= n; i++) { await page.evaluate((y) => scrollTo(0, y), from + (y - from) * ease(i / n)); await shot(); }
  };
  const toSection = (id, sec) => docTop(`#${id}`).then((y) => scrollTo(Math.max(0, y - 40), sec));
  /* ---- pointer that moves like a person ----
     Always on screen, rests in the right margin, travels on a slight arc with a minimum-jerk speed profile
     (fast start, gentle landing), overshoots long moves by a few pixels and settles, and pauses to "read". */
  let seed = 11;
  const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const mj = (t) => t * t * t * (10 - 15 * t + 6 * t * t);
  const REST_X = W - 52;
  let cur = { x: REST_X, y: 430 };
  const place = (px, py) => page.evaluate((px, py) => {
    const c = document.getElementById("vcur"); c.style.left = px + "px"; c.style.top = py + "px"; window.__hoverAt(px, py);
  }, px, py);
  const glide = async (x, y, { sec, overshoot = true, arc = 1 } = {}) => {
    const a = { ...cur }, dx = x - a.x, dy = y - a.y, dist = Math.hypot(dx, dy);
    if (dist < 1) return;
    const dur = sec ?? Math.min(1.25, 0.38 + dist / 1500 + rnd() * 0.12);
    const bend = arc * (0.5 + rnd() * 0.5) * (rnd() < 0.5 ? -1 : 1) * Math.min(55, dist * 0.12);
    const cx = a.x + dx / 2 - (dy / dist) * bend, cy = a.y + dy / 2 + (dx / dist) * bend;
    const os = overshoot && dist > 140 ? 4 + rnd() * 5 : 0;
    const tx = x + (dx / dist) * os, ty = y + (dy / dist) * os;
    const n = Math.max(6, Math.round(dur * FPS));
    for (let i = 1; i <= n; i++) {
      const t = mj(i / n), u = 1 - t, tremor = i < n ? (rnd() - 0.5) * 0.6 : 0;
      await place(u * u * a.x + 2 * u * t * cx + t * t * tx + tremor, u * u * a.y + 2 * u * t * cy + t * t * ty + tremor);
      await shot();
    }
    if (os) {
      const m = Math.round(0.2 * FPS);
      for (let i = 1; i <= m; i++) { const t = ease(i / m); await place(tx + (x - tx) * t, ty + (y - ty) * t); await shot(); }
    }
    cur = { x, y };
  };
  const rest = (y = cur.y) => glide(REST_X + rnd() * 8, Math.min(560, Math.max(180, y + (rnd() - 0.5) * 60)), { overshoot: false });
  const rectOf = (sel, pick = 0) => page.evaluate((s, k) => {
    const all = document.querySelectorAll(s); const r = all[k < 0 ? all.length + k : k].getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  }, sel, pick);
  const clickHere = async () => { await hold(0.15); await page.evaluate((x, y) => document.elementFromPoint(x, y)?.closest("button,a,[tabindex]")?.click(), cur.x, cur.y); };
  await page.evaluate(() => { document.getElementById("vcur").style.display = "block"; });
  await place(cur.x, cur.y);

  /* ---------------- storyboard ---------------- */
  await caption("Universal Health: world health access in numbers");
  await hold(2.0);
  {
    const k = await rectOf(".kpi .v", 0);
    await glide(k.x + k.w * 0.7, k.y + k.h * 0.6);
    await caption("4.6 billion people still lack access to essential health services");
    await hold(1.4);
    const k2 = await rectOf(".kpi .v", 1);
    await glide(k2.x + k2.w * 0.6, k2.y + k2.h * 0.6, { overshoot: false });
    await hold(1.2);
    await rest(420);
  }

  await quiet();
  await toSection("h-care");
  await caption("Coverage of essential care: 47 out of 100 in low-income countries, 85 in high-income");
  {
    const bar = await rectOf('[data-chart="uhc-bars"] svg path', 0);
    await glide(bar.x + bar.w + 18, bar.y + bar.h / 2);
    await hold(2.4);
  }
  {
    const r = await rectOf('[data-chart="uhc-trend"] svg rect[fill="transparent"]', -1);
    await glide(r.x + r.w * 0.12, r.y + r.h * 0.5);
    await caption("Hover any year to compare income groups");
    await hold(0.6);
    await glide(r.x + r.w * 0.47, r.y + r.h * 0.44, { overshoot: false, sec: 0.85 });
    await hold(0.9);
    await glide(r.x + r.w * 0.97, r.y + r.h * 0.4, { overshoot: false, sec: 0.8 });
    await hold(1.4);
    await rest();
  }

  await quiet();
  await toSection("h-workers");
  await caption("3.2 doctors per 10,000 people in low-income countries, 34.5 in high-income");
  {
    const hit = await rectOf('[data-chart="doctors"] svg rect[fill="transparent"]', 0);
    await glide(hit.x + hit.w * 0.3, hit.y + hit.h * 0.5);
    await hold(1.6);
    const hit4 = await rectOf('[data-chart="doctors"] svg rect[fill="transparent"]', 3);
    await glide(hit4.x + hit4.w * 0.62, hit4.y + hit4.h * 0.5, { overshoot: false });
    await hold(1.6);
    await rest();
  }

  await quiet();
  await toSection("h-pay");
  await caption("2.1 billion people face financial hardship from health costs");
  {
    const r = await rectOf('[data-chart="hardship"] svg rect[fill="transparent"]', 0);
    await glide(r.x + r.w * 0.38, r.y + r.h * 0.55);
    await hold(2.8);
    const o = await rectOf('[data-chart="oop"] svg rect[fill="transparent"]', 0);
    await glide(o.x + o.w * 0.4, o.y + o.h * 0.55);
    await caption("Low-income countries pay 41% of health spending out of pocket");
    await hold(2.6);
    await rest();
  }

  await quiet();
  await toSection("h-understand");
  await caption("Between 25% and 75% of adults struggle to understand health information");
  {
    const f = await rectOf(".finding .fig", 0);
    await glide(f.x + f.w * 0.8, f.y + f.h * 0.7);
    await hold(2.6);
    await rest();
  }

  await quiet();
  await toSection("h-country");
  await caption("Look up any of 199 countries: here, India");
  {
    const sel = await rectOf("#country");
    await glide(sel.x + sel.w * 0.25, sel.y + sel.h * 0.55);
    await hold(2.2);
    const q1 = await rectOf('[data-chart="wealth"] svg rect[fill="transparent"]', 0);
    await glide(q1.x + q1.w * 0.5, q1.y + q1.h * 0.6);
    await caption("Among India's poorest households, 90% face hardship from health costs");
    await hold(2.6);
    await glide(sel.x + sel.w * 0.3, sel.y + sel.h * 0.55);
    await hold(0.4);
    await page.evaluate(() => { const s = document.getElementById("country"); s.value = "NGA"; s.dispatchEvent(new Event("change")); });
    await caption("Nigeria: 59% of health spending is paid out of pocket");
    const row = await rectOf('[data-chart="compare"] svg rect[fill="transparent"]', 3);
    await glide(row.x + row.w * 0.5, row.y + row.h * 0.55);
    await hold(2.4);
    const b = await rectOf('[data-chart="compare"] .tbl-btn');
    await glide(b.x + b.w * 0.5, b.y + b.h * 0.6);
    await clickHere();
    await caption("Every chart also has a table view");
    await hold(2.4);
    await clickHere();
    await hold(0.5);
    await rest(300);
  }

  await quiet();
  await docTop(".foot").then((y) => scrollTo(y - 60, 1.4));
  await caption("Every figure is sourced: WHO and World Bank open data");
  await hold(3.4);

  await quiet();
  await scrollTo(0, 2.0);
  await caption("Built with Python, dbt, DuckDB and Power BI. Refreshed monthly.");
  await hold(3.6);
  await quiet();
  await hold(0.6);

  /* ---------------- finish ---------------- */
  ff.stdin.end();
  await new Promise((r) => ff.on("close", r));
  await browser.close().catch(() => {});
  chrome.kill();
  console.log(`wrote ${OUT}: ${frames} frames, ${(frames / FPS).toFixed(1)} s`);
})().catch((e) => { console.error(e); process.exit(1); });


