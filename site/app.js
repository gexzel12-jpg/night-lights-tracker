{
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const pct = (x, d = 1) => x == null ? "–" : (x > 0 ? "+" : x < 0 ? "−" : "") + Math.abs(x * 100).toFixed(d) + "%";
const num = (x, d = 2) => x == null ? "–" : x >= 100 ? x.toFixed(0) : x.toFixed(d);
const sign = x => x == null ? "dim" : x > 0 ? "pos" : x < 0 ? "neg" : "";
const fmtDate = s => new Date(s + "T12:00:00").toLocaleDateString(undefined, {month: "short", day: "numeric"});
const weekLabel = (s) => `${fmtDate(s.start)} to ${fmtDate(s.end)}, ${s.end.slice(0, 4)}`;

let S, H, world, byCode = {}, bySite = {}, currentH = null, mode = "lights", sortK = "trend", sortAsc = false;

const cv = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const yoyColor = x => d3.scaleDiverging([-0.2, 0, 0.2], t => d3.interpolateRgbBasis([cv("--loss"), "#1b1b20", cv("--gain")])(t)).clamp(true)(x);
const qColor = {good: "#d8d1c2", fair: "#8a857a", low: "#4a4740", none: "#1d1d22"};
const qWord = {good: "most of it", fair: "about half", low: "little", none: "none"};

async function load() {
  const get = p => fetch(p).then(r => { if (!r.ok) throw new Error(p + " " + r.status); return r.json(); });
  [S, H, world] = await Promise.all([get("data/summary.json"), get("data/history.json"), get("data/world.json")]);
  S.countries.forEach(c => byCode[c.code] = c);
  (S.sites || []).forEach(c => bySite[c.code] = c);
  if (S.sample) { $("sample").textContent = S.sample; $("sample").hidden = false; }
  $("stamp").textContent = `Week ${S.week.split("-W")[1]} of ${S.week.slice(0, 4)} (${weekLabel(S)}). ${S.days_available} of 7 nights and ${S.tiles[0]} of ${S.tiles[1]} tiles processed. Updated ${S.generated.replace("T", " ")} UTC.`;
  hero();
  setupSlider();
  drawMap();
  movers();
  table();
  industry();
  route();
}

function hero() {
  const ranked = S.countries.filter(c => c.yoy != null);
  const usable = S.countries.filter(c => c.quality === "good" || c.quality === "fair").length;
  const up = byCode[S.risers[0]], down = byCode[S.fallers[0]];
  const brighter = ranked.filter(c => c.yoy > 0).length;
  const wk = S.week.split("-W")[1].replace(/^0/, "");
  $("dateline").innerHTML = `<b>Week ${wk}</b>, ${esc(weekLabel(S))} &nbsp;·&nbsp; ${S.days_available} of 7 nights &nbsp;·&nbsp; ${usable} of ${S.countries.length} countries clear enough to read`;
  $("headline").textContent = up && down
    ? `${up.name} is ${Math.abs(up.yoy * 100).toFixed(0)}% brighter than a year ago. ${down.name} is ${Math.abs(down.yoy * 100).toFixed(0)}% darker.`
    : `Night lights, week ${wk}`;
  $("dek").innerHTML = ranked.length
    ? `Of the ${ranked.length} countries with enough clear nights to compare, <span class="up">${brighter} got brighter</span> and <span class="down">${ranked.length - brighter} got darker</span> than the same four weeks last year. Cloud and snow hid ${S.countries.length - usable} countries this week.`
    : `The year-on-year comparison starts once a year of weekly data has built up.`;
}

/* ---------- map ---------- */
let mapSel, gRoot, path, proj, W, Hh;
function drawMap() {
  const svg = d3.select("#worldmap");
  W = 1000; Hh = 395;
  svg.attr("viewBox", `0 0 ${W} ${Hh}`);
  proj = d3.geoEquirectangular().scale(W / (2 * Math.PI)).translate([W / 2, 0]);
  const top = proj([0, 84])[1];
  proj.translate([W / 2, -top]);
  path = d3.geoPath(proj);
  const feats = topojson.feature(world, Object.values(world.objects)[0]).features;
  gRoot = svg.append("g");
  gRoot.append("rect").attr("x", -W).attr("y", -W).attr("width", 3 * W).attr("height", 3 * W).attr("fill", "#060607");
  mapSel = gRoot.append("g").selectAll("path").data(feats).join("path")
    .attr("class", "c").attr("d", path)
    .on("mousemove", (e, f) => tip(e, f))
    .on("mouseleave", () => $("tip").hidden = true)
    .on("click", (e, f) => { if (byCode[f.id]) location.hash = "c-" + f.id.toLowerCase(); });
  const [x0, y0] = proj([-180, 90]), [x1, y1] = proj([180, -90]);
  gRoot.append("image").attr("href", "data/lights.png").attr("x", x0).attr("y", y0)
    .attr("width", x1 - x0).attr("height", y1 - y0).attr("preserveAspectRatio", "none")
    .style("pointer-events", "none").attr("id", "lightsimg");
  const zoom = d3.zoom().scaleExtent([1, 12]).translateExtent([[0, 0], [W, Hh]])
    .on("zoom", e => gRoot.attr("transform", e.transform));
  svg.call(zoom);
  document.querySelectorAll(".tabs button").forEach(b => b.addEventListener("click", () => {
    mode = b.dataset.mode;
    document.querySelectorAll(".tabs button").forEach(x => x.setAttribute("aria-pressed", x === b));
    paint();
  }));
  paint();
}

/* week slider: wi indexes H.weeks */
let wi = null, playing = null;
const QN = {g: "good", f: "fair", l: "low", n: "none"};
const isoMonday = k => { const [y, n] = k.split("-W").map(Number); const d = new Date(Date.UTC(y, 0, 4)); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) + (n - 1) * 7); return d; };
function at(code, i) {
  const h = H.series[code];
  if (!h) return null;
  const t = h.t[i], p = i >= 52 ? h.t[i - 52] : null;
  return {trend: t, yoy: t && p ? t / p - 1 : null, quality: QN[h.q[i]] || "none"};
}
function weekText(i) {
  const a = isoMonday(H.weeks[i]), b = new Date(a); b.setUTCDate(a.getUTCDate() + 6);
  const f = d => d.toLocaleDateString(undefined, {month: "short", day: "numeric", timeZone: "UTC"});
  return `Week ${+H.weeks[i].split("-W")[1]}: ${f(a)} to ${f(b)}, ${b.getUTCFullYear()}`;
}
function makeSlider(p, onChange) {
  // p is the id prefix: "" for the world map, "i-" for the industry map
  const r = $(p + "week"), btn = $(p + "play"), lab = $(p + "weeklabel"), last = H.weeks.length - 1, lw = new Set(S.lights_weeks || []);
  const found = H.weeks.findIndex(w => lw.has(w)), first = found >= 0 ? found : last;
  let timer = null;
  r.min = first; r.max = last; r.value = last;
  $(p + "timebar").hidden = first === last;
  const go = () => { lab.textContent = weekText(+r.value); onChange(+r.value); };
  const stop = () => { clearInterval(timer); timer = null; btn.textContent = "Play"; };
  r.addEventListener("input", go);
  btn.addEventListener("click", () => {
    if (timer) return stop();
    if (+r.value >= last) r.value = first;
    btn.textContent = "Pause";
    timer = setInterval(() => { r.value = +r.value + 1; go(); if (+r.value >= last) stop(); }, 650);
    go();
  });
  lab.textContent = weekText(last);
}
function lightsHref(i) {
  const wk = H.weeks[i];
  return i === H.weeks.length - 1 || !(S.lights_weeks || []).includes(wk) ? "data/lights.png" : `data/lights/${wk}.png`;
}
function setupSlider() {
  wi = H.weeks.length - 1;
  makeSlider("", i => { wi = i; paint(); });
  for (const w of S.lights_weeks || []) { const im = new Image(); im.src = `data/lights/${w}.png`; }  // preload for smooth playback
}

function paint() {
  const img = d3.select("#lightsimg");
  const i = wi ?? H.weeks.length - 1;
  img.attr("href", lightsHref(i));
  mapSel.attr("fill", f => {
    const c = byCode[f.id] && at(f.id, i);
    if (mode === "lights") return "#16161a";
    if (!c) return "#101013";
    if (mode === "yoy") return c.yoy == null ? "#101013" : yoyColor(c.yoy);
    return qColor[c.quality];
  });
  img.attr("opacity", mode === "lights" ? 1 : mode === "yoy" ? 0.55 : 0.25);
  const L = $("legend");
  if (mode === "lights") L.innerHTML = `<span>Dark</span><span class="ramp" style="background:linear-gradient(90deg,#16161a,#6e4512,${cv("--sodium")},#fff1d2)"></span><span>Bright city core</span>`;
  else if (mode === "yoy") L.innerHTML = `<span>−20%</span><span class="ramp" style="background:linear-gradient(90deg,${cv("--loss")},#1b1b20,${cv("--gain")})"></span><span>+20%</span>`;
  else L.innerHTML = Object.entries(qColor).map(([k, v]) => `<span><span class="sw" style="background:${v}"></span> ${qWord[k]}</span>`).join("");
}

function tip(e, f) {
  const c0 = byCode[f.id], c = c0 && at(f.id, wi ?? H.weeks.length - 1), t = $("tip"), box = $("worldmap").parentNode.getBoundingClientRect();
  t.innerHTML = c
    ? `<b>${esc(c0.name)}</b>Brightness ${num(c.trend)} · <span class="${sign(c.yoy)}">${pct(c.yoy)}</span> vs last year<br><span class="dim">${qWord[c.quality]} of the land seen that week</span>`
    : `<b>${esc(f.properties.name)}</b><span class="dim">No data</span>`;
  t.hidden = false;
  const x = e.clientX - box.left, y = e.clientY - box.top;
  t.style.left = Math.min(x + 14, box.width - 250) + "px";
  t.style.top = (y + 14) + "px";
}

/* ---------- movers ---------- */
function spark(code, col, series = H.series) {
  const t = series[code].t.slice(-56), w = 90, h = 22;
  const vals = t.filter(v => v != null);
  if (vals.length < 2) return "";
  const x = d3.scaleLinear([0, t.length - 1], [1, w - 1]), y = d3.scaleLinear(d3.extent(vals), [h - 2, 2]);
  const d = d3.line().defined(v => v != null).x((v, i) => x(i)).y(v => y(v))(t);
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><path d="${d}" fill="none" stroke="${col}" stroke-width="1.4" vector-effect="non-scaling-stroke"/></svg>`;
}

function movers() {
  if (!S.risers.length) {
    $("risers").innerHTML = $("fallers").innerHTML = `<li class="note">Rankings start once a year of weekly data exists to compare against.</li>`;
    return;
  }
  const row = (k, col) => {
    const c = byCode[k];
    return `<li><a href="#c-${esc(k.toLowerCase())}"><span class="name">${esc(c.name)}</span>${spark(k, col)}<span class="val ${sign(c.yoy)}">${pct(c.yoy)}</span></a></li>`;
  };
  $("risers").innerHTML = S.risers.map(k => row(k, cv("--gain"))).join("");
  $("fallers").innerHTML = S.fallers.map(k => row(k, cv("--loss"))).join("");
}

/* ---------- table ---------- */
function table() {
  const q = $("search").value.trim().toLowerCase();
  const rows = S.countries.filter(c => !q || c.name.toLowerCase().includes(q) || c.code.toLowerCase() === q)
    .sort((a, b) => {
      const x = a[sortK], y = b[sortK];
      if (x == null) return 1; if (y == null) return -1;
      const d = typeof x === "string" ? x.localeCompare(y) : x - y;
      return sortAsc ? d : -d;
    });
  document.querySelectorAll("th").forEach(th => {
    if (th.dataset.k === sortK) th.setAttribute("aria-sort", sortAsc ? "ascending" : "descending");
    else th.removeAttribute("aria-sort");
  });
  document.querySelector("#table tbody").innerHTML = rows.map(c => `<tr>
    <td><a href="#c-${esc(c.code.toLowerCase())}">${esc(c.name)}</a></td>
    <td class="num">${num(c.trend)}</td>
    <td class="num ${sign(c.yoy)}">${pct(c.yoy)}</td>
    <td class="num">${c.coverage == null ? "–" : Math.round(c.coverage * 100) + "%"}<span class="qd" style="background:${qColor[c.quality] || qColor.none}" title="${esc(qWord[c.quality] || "")}"></span></td>
  </tr>`).join("");
}
$("search").addEventListener("input", table);
document.querySelectorAll("th").forEach(th => {
  th.tabIndex = 0;
  const go = () => { const k = th.dataset.k; sortAsc = sortK === k ? !sortAsc : k === "name"; sortK = k; table(); };
  th.addEventListener("click", go);
  th.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
});
addEventListener("claude:export", e => e.detail.setRows("#table", S.countries.map(c => ({
  Country: c.name, Brightness: num(c.trend), "vs last year": pct(c.yoy),
  Coverage: c.coverage == null ? "" : Math.round(c.coverage * 100) + "%", Quality: c.quality,
}))));

/* ---------- country view ---------- */
let current = null;
function country(code, isSite = false) {
  const c = isSite ? bySite[code] : byCode[code], h = isSite ? H.sites?.[code] : H.series[code];
  if (!c || !h) { location.hash = isSite ? "industry" : "map"; return; }
  current = code; currentH = h;
  $("back").textContent = isSite ? "← Industry" : "← World map";
  $("back").href = isSite ? "#industry" : "#map";
  $("c-name").textContent = c.name;
  const where = isSite ? `${S.site_kinds?.[c.kind] || c.kind}, ${byCode[c.country]?.name || c.country}. Measured over land within ${c.radius_km} km of ${c.lat.toFixed(2)}, ${c.lon.toFixed(2)}. ` : "";
  $("c-dek").textContent = where + (c.yoy == null
    ? `Not enough clear nights in the last four weeks, or in the same weeks last year, to compare.`
    : `It is ${pct(Math.abs(c.yoy)).replace("+", "")} ${c.yoy >= 0 ? "brighter" : "darker"} than in the same four weeks last year.`);
  $("c-figs").innerHTML = [
    ["Brightness, four-week average", num(c.trend) + ' <small class="dim" style="font-size:14px">nW/cm²/sr</small>'],
    ["On the same weeks last year", `<span class="${c.yoy >= 0 ? "up" : "down"}">${pct(c.yoy)}</span>`],
    ["Land seen this week", c.coverage == null ? "–" : Math.round(c.coverage * 100) + "%"],
    [isSite ? "Land inside the circle" : "Land area", Math.round(c.land_km2).toLocaleString() + ' <small class="dim" style="font-size:14px">km²</small>'],
  ].map(([t, d]) => `<div><dt>${t}</dt><dd>${d}</dd></div>`).join("");
  $("qstrip").innerHTML = [...h.q].map((q, i) => `<i style="background:${qColor[{g: "good", f: "fair", l: "low", n: "none"}[q]]}" title="${esc(H.weeks[i])}"></i>`).join("");
  chart();
}

function chart() {
  if (!current) return;
  const h = currentH, svg = d3.select("#chart");
  const w = $("chart").clientWidth, ht = $("chart").clientHeight, m = {t: 12, r: 12, b: 26, l: 44};
  svg.selectAll("*").remove();
  svg.attr("viewBox", `0 0 ${w} ${ht}`);
  const dates = H.weeks.map(isoMonday);
  const shifted = h.t.map((_, i) => i >= 52 ? h.t[i - 52] : null);
  const vals = [...h.w, ...h.t].filter(v => v != null);
  if (!vals.length) { svg.append("text").attr("x", m.l).attr("y", 40).attr("fill", "#9aa6bd").text("No clear nights recorded yet."); return; }
  const x = d3.scaleUtc(d3.extent(dates), [m.l, w - m.r]);
  const y = d3.scaleLinear([0, d3.max(vals) * 1.1], [ht - m.b, m.t]).nice();
  const ax = svg.append("g").attr("color", "#7a756b").attr("font-size", 12).attr("font-family", cv("--body"));
  ax.append("g").attr("transform", `translate(0,${ht - m.b})`).call(d3.axisBottom(x).ticks(Math.max(2, w / 110)).tickSizeOuter(0));
  ax.append("g").attr("transform", `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(5).tickSize(-(w - m.l - m.r))).call(g => g.select(".domain").remove()).call(g => g.selectAll(".tick line").attr("stroke", "#2a2925"));
  svg.append("g").selectAll("circle").data(h.w.map((v, i) => [dates[i], v]).filter(d => d[1] != null)).join("circle")
    .attr("cx", d => x(d[0])).attr("cy", d => y(d[1])).attr("r", 2.2).attr("fill", "#77746c");
  const line = d3.line().defined(d => d[1] != null).x(d => x(d[0])).y(d => y(d[1]));
  svg.append("path").attr("d", line(shifted.map((v, i) => [dates[i], v]))).attr("fill", "none").attr("stroke", "#8ea7ff").attr("stroke-width", 1.6).attr("stroke-dasharray", "4 3");
  svg.append("path").attr("d", line(h.t.map((v, i) => [dates[i], v]))).attr("fill", "none").attr("stroke", cv("--sodium")).attr("stroke-width", 2.4);
}
const chartObserver = new ResizeObserver(() => chart());
chartObserver.observe($("chart"));

/* ---------- industry ---------- */
function industry() {
  const sites = S.sites || [];
  const ranked = sites.filter(c => c.yoy != null);
  const up = ranked.filter(c => c.yoy > 0).length;
  $("i-dek").innerHTML = ranked.length
    ? `We draw a circle around ${sites.length} ports, factory districts and oil, gas and mining sites and measure the light inside it each week. <span class="up">${up} are brighter</span> and <span class="down">${ranked.length - up} are darker</span> than in the same four weeks last year.`
    : `We draw a circle around ${sites.length} ports, factory districts and oil, gas and mining sites and measure the light inside it each week.`;
  const kinds = S.site_kinds || {};
  $("i-groups").innerHTML = Object.keys(kinds).map(k => {
    const rows = sites.filter(c => c.kind === k).sort((a, b) => (b.yoy ?? -9) - (a.yoy ?? -9));
    if (!rows.length) return "";
    return `<section class="group"><h2>${esc(kinds[k])}</h2><ol class="rank sites">${rows.map(c => `<li><a href="#s-${esc(c.code)}"><span class="name">${esc(c.name)}<small>${esc(byCode[c.country]?.name || c.country)}</small></span>${spark(c.code, c.yoy >= 0 ? cv("--gain") : cv("--loss"), H.sites)}<span class="val dim">${num(c.trend, 1)}</span><span class="val ${sign(c.yoy)}">${pct(c.yoy)}</span></a></li>`).join("")}</ol></section>`;
  }).join("");
}

let siteMapDrawn = false, siteDots = null, swi = null, siteImg = null;
function siteMap() {
  if (siteMapDrawn || !world) return;
  siteMapDrawn = true;
  const svg = d3.select("#sitemap"), W = 1000, Hh = 395;
  svg.attr("viewBox", `0 0 ${W} ${Hh}`);
  const pr = d3.geoEquirectangular().scale(W / (2 * Math.PI)).translate([W / 2, 0]);
  pr.translate([W / 2, -pr([0, 84])[1]]);
  const g = svg.append("g");
  g.append("rect").attr("x", -W).attr("y", -W).attr("width", 3 * W).attr("height", 3 * W).attr("fill", "#060607");
  g.append("g").selectAll("path").data(topojson.feature(world, Object.values(world.objects)[0]).features).join("path")
    .attr("class", "c").attr("d", d3.geoPath(pr)).attr("fill", "#16161a");
  const [x0, y0] = pr([-180, 90]), [x1, y1] = pr([180, -90]);
  siteImg = g.append("image").attr("href", "data/lights.png").attr("x", x0).attr("y", y0).attr("width", x1 - x0).attr("height", y1 - y0)
    .attr("preserveAspectRatio", "none").attr("opacity", .45).style("pointer-events", "none");
  siteDots = g.append("g").selectAll("a").data(S.sites || []).join("a").attr("href", d => "#s-" + d.code);
  const dots = siteDots;
  dots.append("circle").attr("cx", d => pr([d.lon, d.lat])[0]).attr("cy", d => pr([d.lon, d.lat])[1]).attr("r", 4.5)
    .attr("stroke", "#060607").attr("stroke-width", 1).attr("vector-effect", "non-scaling-stroke");
  dots.append("title");
  swi = H.weeks.length - 1;
  makeSlider("i-", i => { swi = i; paintSites(); });
  paintSites();
  svg.call(d3.zoom().scaleExtent([1, 12]).translateExtent([[0, 0], [W, Hh]]).on("zoom", e => {
    g.attr("transform", e.transform);
    dots.selectAll("circle").attr("r", 4.5 / Math.sqrt(e.transform.k));
  }));
}

function siteAt(code, i) {
  const h = H.sites?.[code];
  if (!h) return null;
  const t = h.t[i], p = i >= 52 ? h.t[i - 52] : null;
  return {trend: t, yoy: t && p ? t / p - 1 : null};
}
function paintSites() {
  if (!siteDots) return;
  const i = swi ?? H.weeks.length - 1;
  siteImg.attr("href", lightsHref(i));
  siteDots.select("circle").attr("fill", d => { const v = siteAt(d.code, i); return !v || v.yoy == null ? "#8a857a" : v.yoy >= 0 ? cv("--gain") : cv("--loss"); });
  siteDots.select("title").text(d => `${d.name}: ${pct(siteAt(d.code, i)?.yoy)} on a year ago`);
}

/* ---------- style lab ---------- */
const HEAD_FONTS = ["Newsreader", "Fraunces", "Playfair Display", "DM Serif Display", "Libre Caslon Text", "Source Serif 4", "Space Grotesk", "Archivo", "Inter Tight", "Syne", "Bebas Neue"];
const BODY_FONTS = ["IBM Plex Sans", "Inter", "Source Sans 3", "Work Sans", "Public Sans", "Karla", "Lato", "Atkinson Hyperlegible", "IBM Plex Mono", "JetBrains Mono"];
const DEFAULT_STYLE = {head: "Newsreader", body: "IBM Plex Sans", ink: "#ebe5d8", mute: "#9c968a", bg: "#0b0b0d", sodium: "#f0a13a", gain: "#26c06a", loss: "#f0524a"};
const PRESETS = {
  "Night editorial": DEFAULT_STYLE,
  "Classic paper": {head: "Libre Caslon Text", body: "Source Sans 3", ink: "#f2efe8", mute: "#a8a296", bg: "#101012", sodium: "#e8b04a", gain: "#4caf50", loss: "#e5534b"},
  "Modern sans": {head: "Archivo", body: "Inter", ink: "#f4f4f5", mute: "#9a9aa3", bg: "#09090b", sodium: "#ffb020", gain: "#22c55e", loss: "#ef4444"},
  "Trading desk": {head: "Space Grotesk", body: "IBM Plex Mono", ink: "#e6edf3", mute: "#8b949e", bg: "#0d1117", sodium: "#f2cc60", gain: "#3fb950", loss: "#f85149"},
  "High contrast": {head: "Inter Tight", body: "Atkinson Hyperlegible", ink: "#ffffff", mute: "#c4c4c4", bg: "#000000", sodium: "#ffd400", gain: "#00e676", loss: "#ff5252"},
};
const COLOR_FIELDS = [["ink", "Main text"], ["mute", "Secondary text"], ["bg", "Background"], ["sodium", "Accent (lights, trend line)"], ["gain", "Up (green)"], ["loss", "Down (red)"]];
let style = {...DEFAULT_STYLE};
try { Object.assign(style, JSON.parse(localStorage.getItem("nl-style") || "{}")); } catch (e) {}

const loadedFonts = new Set(["Newsreader", "IBM Plex Sans"]);
function loadFont(name) {
  if (loadedFonts.has(name)) return;
  loadedFonts.add(name);
  const l = document.createElement("link");
  l.rel = "stylesheet";
  l.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(name).replace(/%20/g, "+")}:wght@400;500;600&display=swap`;
  document.head.appendChild(l);
}
const fallback = n => /Mono/.test(n) ? "monospace" : /Serif|Caslon|Newsreader|Fraunces|Playfair/.test(n) && !/Sans/.test(n) ? "Georgia, serif" : "system-ui, sans-serif";

function applyStyle(redraw = true) {
  const r = document.documentElement.style;
  loadFont(style.head); loadFont(style.body);
  r.setProperty("--head", `"${style.head}", ${fallback(style.head)}`);
  r.setProperty("--body", `"${style.body}", ${fallback(style.body)}`);
  for (const [k] of COLOR_FIELDS) r.setProperty("--" + k, style[k]);
  document.body.style.background = style.bg;
  try { localStorage.setItem("nl-style", JSON.stringify(style)); } catch (e) {}
  if (redraw && S) {
    paint(); movers(); table(); industry(); chart();
    paintSites();
  }
}

function buildLab() {
  const btn = document.createElement("button");
  btn.className = "labbtn"; btn.textContent = "Aa Style"; btn.id = "labbtn";
  const lab = document.createElement("aside");
  lab.className = "lab"; lab.hidden = true; lab.setAttribute("aria-label", "Style lab");
  const opts = (list, v) => list.map(f => `<option${f === v ? " selected" : ""}>${f}</option>`).join("");
  lab.innerHTML = `<button class="close" id="lab-close" aria-label="Close">×</button><h2>Style lab</h2>
    <p>Try fonts and colors on the live page. Your picks are saved in this browser. When you like a look, press Copy and paste it to Claude to make it the default.</p>
    <div class="presets">${Object.keys(PRESETS).map(p => `<button data-preset="${p}">${p}</button>`).join("")}</div>
    <label>Headline font <select id="lab-head">${opts(HEAD_FONTS, style.head)}</select></label>
    <label>Body font <select id="lab-body">${opts(BODY_FONTS, style.body)}</select></label>
    ${COLOR_FIELDS.map(([k, t]) => `<label>${t} <input type="color" id="lab-${k}" value="${style[k]}"></label>`).join("")}
    <div class="row"><button id="lab-copy">Copy settings</button><button id="lab-reset">Reset</button></div>
    <p id="lab-msg" style="margin-top:10px"></p>`;
  document.body.append(btn, lab);
  const sync = () => {
    $("lab-head").value = style.head; $("lab-body").value = style.body;
    for (const [k] of COLOR_FIELDS) $("lab-" + k).value = style[k];
  };
  btn.addEventListener("click", () => { lab.hidden = false; btn.hidden = true; });
  $("lab-close").addEventListener("click", () => { lab.hidden = true; btn.hidden = false; });
  $("lab-head").addEventListener("change", e => { style.head = e.target.value; applyStyle(); });
  $("lab-body").addEventListener("change", e => { style.body = e.target.value; applyStyle(); });
  for (const [k] of COLOR_FIELDS) $("lab-" + k).addEventListener("input", e => { style[k] = e.target.value; applyStyle(); });
  lab.querySelectorAll("[data-preset]").forEach(b => b.addEventListener("click", () => { style = {...PRESETS[b.dataset.preset]}; sync(); applyStyle(); }));
  $("lab-reset").addEventListener("click", () => { style = {...DEFAULT_STYLE}; sync(); applyStyle(); });
  $("lab-copy").addEventListener("click", async () => {
    const text = `Site style: headline font ${style.head}, body font ${style.body}, ` + COLOR_FIELDS.map(([k, t]) => `${t.toLowerCase()} ${style[k]}`).join(", ");
    try { await navigator.clipboard.writeText(text); $("lab-msg").textContent = "Copied. Paste it in the chat."; }
    catch (e) { $("lab-msg").textContent = text; }
  });
}
buildLab();
applyStyle(false);

/* ---------- routing ---------- */
function route() {
  const hsh = location.hash.slice(1);
  const view = hsh.startsWith("c-") || hsh.startsWith("s-") ? "country" : hsh === "industry" ? "industry" : "home";
  for (const v of ["home", "industry", "country"]) $(v).hidden = v !== view;
  document.querySelectorAll(".top nav a").forEach(a => a.toggleAttribute("aria-current", a.getAttribute("href") === "#industry" ? view === "industry" : false));
  if (view === "country") { country(hsh.startsWith("s-") ? hsh.slice(2) : hsh.slice(2).toUpperCase(), hsh.startsWith("s-")); scrollTo(0, 0); }
  else if (view === "industry") { current = null; scrollTo(0, 0); siteMap(); }
  else { current = null; if (hsh) document.getElementById(hsh)?.scrollIntoView(); }
}
addEventListener("hashchange", route);

load().catch(err => {
  $("headline").textContent = "The data files could not be loaded.";
  $("dek").textContent = String(err.message || err);
});
}
