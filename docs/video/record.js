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
  let cur = { x: W - 80, y: H / 2 };
  const showCursor = (on) => page.evaluate((on) => { document.getElementById("vcur").style.display = on ? "block" : "none"; }, on);
  const moveTo = async (x, y, sec = 0.9) => {
    const n = Math.round(sec * FPS), a = { ...cur };
    for (let i = 1; i <= n; i++) {
      const t = ease(i / n), px = a.x + (x - a.x) * t, py = a.y + (y - a.y) * t;
      await page.evaluate((px, py) => { const c = document.getElementById("vcur"); c.style.left = px + "px"; c.style.top = py + "px"; window.__hoverAt(px, py); }, px, py);
      await shot();
    }
    cur = { x, y };
  };
  const rectOf = (sel, pick = 0) => page.evaluate((s, k) => {
    const all = document.querySelectorAll(s); const r = all[k < 0 ? all.length + k : k].getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  }, sel, pick);
  const leave = async () => { await moveTo(W - 40, cur.y, 0.5); await page.evaluate(() => window.__hoverAt(-1, -1)); await showCursor(false); };
  const clickHere = () => page.evaluate((x, y) => document.elementFromPoint(x, y)?.closest("button,a,[tabindex]")?.click(), cur.x, cur.y);

  /* ---------------- storyboard ---------------- */
  await caption("Universal Health: world health access in numbers");
  await hold(3.5);
  await caption("4.6 billion people still lack access to essential health services");
  await hold(3.5);

  await quiet();
  await toSection("h-care");
  await caption("Coverage of essential care: 47 out of 100 in low-income countries, 85 in high-income");
  await hold(3.2);
  {
    const r = await rectOf('[data-chart="uhc-trend"] svg rect[fill="transparent"]', -1);
    await showCursor(true);
    await moveTo(r.x + 8, r.y + r.h * 0.45, 0.9);
    await caption("Hover any year to compare income groups");
    await moveTo(r.x + r.w - 6, r.y + r.h * 0.45, 3.2);
    await hold(0.8);
    await leave();
  }

  await quiet();
  await toSection("h-workers");
  await caption("3.2 doctors per 10,000 people in low-income countries, 34.5 in high-income");
  await hold(3.8);

  await quiet();
  await toSection("h-pay");
  await caption("2.1 billion people face financial hardship from health costs");
  {
    const r = await rectOf('[data-chart="hardship"] svg rect[fill="transparent"]', 0);
    await showCursor(true);
    await moveTo(r.x + r.w * 0.35, r.y + r.h * 0.6, 1.0);
    await hold(2.6);
    await leave();
  }
  await caption("Low-income countries pay 41% of health spending out of pocket");
  await hold(3.2);

  await quiet();
  await toSection("h-understand");
  await caption("Between 25% and 75% of adults struggle to understand health information");
  await hold(3.8);

  await quiet();
  await toSection("h-country");
  await caption("Look up any of 199 countries: here, India");
  await hold(3.2);
  await caption("Among India's poorest households, 90% face hardship from health costs");
  await hold(3.4);
  await page.evaluate(() => { const s = document.getElementById("country"); s.value = "NGA"; s.dispatchEvent(new Event("change")); });
  await caption("Nigeria: 59% of health spending is paid out of pocket");
  await hold(3.4);
  {
    const b = await rectOf('[data-chart="compare"] .tbl-btn');
    await showCursor(true);
    await moveTo(b.x + b.w / 2, b.y + b.h / 2, 1.0);
    await clickHere();
    await caption("Every chart also has a table view");
    await hold(2.6);
    await clickHere();
    await hold(0.6);
    await leave();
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


