{
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const pct = (x, d = 1) => x == null ? "–" : (x > 0 ? "+" : x < 0 ? "−" : "") + Math.abs(x * 100).toFixed(d) + "%";
const num = (x, d = 2) => x == null ? "–" : x >= 100 ? x.toFixed(0) : x.toFixed(d);
const sign = x => x == null ? "dim" : x > 0 ? "pos" : x < 0 ? "neg" : "";
const fmtDate = s => new Date(s + "T12:00:00").toLocaleDateString(undefined, {month: "short", day: "numeric"});
const weekLabel = (s) => `${fmtDate(s.start)} to ${fmtDate(s.end)}, ${s.end.slice(0, 4)}`;

let S, H, world, byCode = {}, mode = "lights", sortK = "trend", sortAsc = false;

const yoyColor = d3.scaleDiverging([-0.2, 0, 0.2], t => d3.interpolateRgbBasis(["#7c95ff", "#1a2338", "#ffb547"])(t)).clamp(true);
const qColor = {good: "#5fd39a", fair: "#e8c25a", low: "#e0745a", none: "#3a4560"};

async function load() {
  const get = p => fetch(p).then(r => { if (!r.ok) throw new Error(p + " " + r.status); return r.json(); });
  [S, H, world] = await Promise.all([get("data/summary.json"), get("data/history.json"), get("data/world.json")]);
  S.countries.forEach(c => byCode[c.code] = c);
  if (S.sample) { $("sample").textContent = S.sample; $("sample").hidden = false; }
  $("stamp").textContent = `Week ${S.week.split("-W")[1]} of ${S.week.slice(0, 4)} (${weekLabel(S)}). ${S.days_available} of 7 nights and ${S.tiles[0]} of ${S.tiles[1]} tiles processed. Updated ${S.generated.replace("T", " ")} UTC.`;
  hero();
  drawMap();
  movers();
  table();
  route();
}

function hero() {
  const ranked = S.countries.filter(c => c.yoy != null);
  const usable = S.countries.filter(c => c.quality === "good" || c.quality === "fair").length;
  const up = byCode[S.risers[0]], down = byCode[S.fallers[0]];
  const brighter = ranked.filter(c => c.yoy > 0).length;
  $("headline").textContent = up && down
    ? `${up.name} brightened most this month, ${down.name} dimmed most`
    : `Night lights for week ${S.week.split("-W")[1]}`;
  $("dek").textContent = `Satellite readings for ${weekLabel(S)}. ${brighter} of ${ranked.length} countries with a full year of comparable data are brighter than the same weeks last year.`;
  const figs = [
    [usable + " of " + S.countries.length, "countries clear enough to measure this week"],
    up ? [`<span class="up">${pct(up.yoy)}</span>`, `${esc(up.name)}, biggest riser`] : null,
    down ? [`<span class="down">${pct(down.yoy)}</span>`, `${esc(down.name)}, biggest faller`] : null,
    [`${S.days_available}/7`, "nights of satellite passes in the week"],
  ].filter(Boolean);
  $("figures").innerHTML = figs.map(([b, s]) => `<div class="fig"><b>${b}</b><span>${s}</span></div>`).join("");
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
  gRoot.append("rect").attr("x", -W).attr("y", -W).attr("width", 3 * W).attr("height", 3 * W).attr("fill", "#050811");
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
  document.querySelectorAll(".seg button").forEach(b => b.addEventListener("click", () => {
    mode = b.dataset.mode;
    document.querySelectorAll(".seg button").forEach(x => x.setAttribute("aria-pressed", x === b));
    paint();
  }));
  paint();
}

function paint() {
  const img = d3.select("#lightsimg");
  mapSel.attr("fill", f => {
    const c = byCode[f.id];
    if (mode === "lights") return "#111a2c";
    if (!c) return "#0e1422";
    if (mode === "yoy") return c.yoy == null ? "#151c2d" : yoyColor(c.yoy);
    return qColor[c.quality];
  });
  img.attr("opacity", mode === "lights" ? 1 : mode === "yoy" ? 0.55 : 0.25);
  const L = $("legend");
  if (mode === "lights") L.innerHTML = `<span>Dark</span><span class="ramp" style="background:linear-gradient(90deg,#111a2c,#7a4a12,#ffb547,#fff3d6)"></span><span>Bright city core</span>`;
  else if (mode === "yoy") L.innerHTML = `<span>−20%</span><span class="ramp" style="background:linear-gradient(90deg,#7c95ff,#1a2338,#ffb547)"></span><span>+20%</span>`;
  else L.innerHTML = Object.entries(qColor).map(([k, v]) => `<span><span class="sw" style="background:${v}"></span> ${k[0].toUpperCase() + k.slice(1)}</span>`).join("");
}

function tip(e, f) {
  const c = byCode[f.id], t = $("tip"), box = $("worldmap").parentNode.getBoundingClientRect();
  t.innerHTML = c
    ? `<b>${esc(c.name)}</b>Brightness ${num(c.trend)} · <span class="${sign(c.yoy)}">${pct(c.yoy)}</span> vs last year<br><span class="dim">Coverage ${c.coverage == null ? "–" : Math.round(c.coverage * 100) + "%"}, ${c.quality}</span>`
    : `<b>${esc(f.properties.name)}</b><span class="dim">No data</span>`;
  t.hidden = false;
  const x = e.clientX - box.left, y = e.clientY - box.top;
  t.style.left = Math.min(x + 14, box.width - 250) + "px";
  t.style.top = (y + 14) + "px";
}

/* ---------- movers ---------- */
function movers() {
  if (!S.risers.length) {
    $("risers").innerHTML = $("fallers").innerHTML = `<p class="note">Rankings start once a full year of weekly data exists to compare against.</p>`;
    return;
  }
  const max = Math.max(...[...S.risers, ...S.fallers].map(k => Math.abs(byCode[k].yoy)));
  const row = (k, col) => {
    const c = byCode[k];
    return `<a href="#c-${esc(k.toLowerCase())}"><span class="name">${esc(c.name)}</span><span class="track"><span class="fill" style="display:block;width:${(Math.abs(c.yoy) / max * 100).toFixed(1)}%;background:${col}"></span></span><span class="val ${sign(c.yoy)}">${pct(c.yoy)}</span></a>`;
  };
  $("risers").innerHTML = S.risers.map(k => row(k, "var(--amber)")).join("");
  $("fallers").innerHTML = S.fallers.map(k => row(k, "var(--cool)")).join("");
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
    <td class="num">${c.coverage == null ? "–" : Math.round(c.coverage * 100) + "%"}<span class="pill ${esc(c.quality)}">${esc(c.quality)}</span></td>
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
function country(code) {
  const c = byCode[code], h = H.series[code];
  if (!c || !h) { location.hash = "map"; return; }
  current = code;
  $("c-name").textContent = c.name;
  $("c-dek").textContent = c.yoy == null
    ? `Not enough clear nights in the last four weeks, or in the same weeks last year, to compare. ${c.region || ""}`
    : `${c.name} is ${pct(Math.abs(c.yoy)).replace("+", "")} ${c.yoy >= 0 ? "brighter" : "dimmer"} than the same four weeks last year. ${c.region || ""}`;
  $("c-figs").innerHTML = [
    [num(c.trend), "4-week brightness, nW/cm²/sr"],
    [`<span class="${c.yoy >= 0 ? "up" : "down"}">${pct(c.yoy)}</span>`, "vs same weeks last year"],
    [c.coverage == null ? "–" : Math.round(c.coverage * 100) + "%", `land seen this week (${esc(c.quality)})`],
    [Math.round(c.land_km2).toLocaleString(), "km² of land measured"],
  ].map(([b, s]) => `<div class="fig"><b>${b}</b><span>${s}</span></div>`).join("");
  $("qstrip").innerHTML = [...h.q].map((q, i) => `<i style="background:${qColor[{g: "good", f: "fair", l: "low", n: "none"}[q]]}" title="${esc(H.weeks[i])}"></i>`).join("");
  chart();
}

function chart() {
  if (!current) return;
  const h = H.series[current], svg = d3.select("#chart");
  const w = $("chart").clientWidth, ht = $("chart").clientHeight, m = {t: 12, r: 12, b: 26, l: 44};
  svg.selectAll("*").remove();
  svg.attr("viewBox", `0 0 ${w} ${ht}`);
  const dates = H.weeks.map(k => { const [y, n] = k.split("-W").map(Number); const d = new Date(Date.UTC(y, 0, 4)); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) + (n - 1) * 7); return d; });
  const shifted = h.t.map((_, i) => i >= 52 ? h.t[i - 52] : null);
  const vals = [...h.w, ...h.t].filter(v => v != null);
  if (!vals.length) { svg.append("text").attr("x", m.l).attr("y", 40).attr("fill", "#9aa6bd").text("No clear nights recorded yet."); return; }
  const x = d3.scaleUtc(d3.extent(dates), [m.l, w - m.r]);
  const y = d3.scaleLinear([0, d3.max(vals) * 1.1], [ht - m.b, m.t]).nice();
  const ax = svg.append("g").attr("color", "#5d6984").attr("font-size", 12);
  ax.append("g").attr("transform", `translate(0,${ht - m.b})`).call(d3.axisBottom(x).ticks(Math.max(2, w / 110)).tickSizeOuter(0));
  ax.append("g").attr("transform", `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(5).tickSize(-(w - m.l - m.r))).call(g => g.select(".domain").remove()).call(g => g.selectAll(".tick line").attr("stroke", "#1f2a40"));
  svg.append("g").selectAll("circle").data(h.w.map((v, i) => [dates[i], v]).filter(d => d[1] != null)).join("circle")
    .attr("cx", d => x(d[0])).attr("cy", d => y(d[1])).attr("r", 2.2).attr("fill", "#6a7693");
  const line = d3.line().defined(d => d[1] != null).x(d => x(d[0])).y(d => y(d[1]));
  svg.append("path").attr("d", line(shifted.map((v, i) => [dates[i], v]))).attr("fill", "none").attr("stroke", "#7c95ff").attr("stroke-width", 1.6).attr("stroke-dasharray", "4 3");
  svg.append("path").attr("d", line(h.t.map((v, i) => [dates[i], v]))).attr("fill", "none").attr("stroke", "#ffb547").attr("stroke-width", 2.4);
}
const chartObserver = new ResizeObserver(() => chart());
chartObserver.observe($("chart"));

/* ---------- routing ---------- */
function route() {
  const hsh = location.hash.slice(1);
  const isCountry = hsh.startsWith("c-");
  $("home").hidden = isCountry;
  $("country").hidden = !isCountry;
  if (isCountry) { country(hsh.slice(2).toUpperCase()); scrollTo(0, 0); }
  else { current = null; if (hsh) document.getElementById(hsh)?.scrollIntoView(); }
}
addEventListener("hashchange", route);

load().catch(err => {
  $("headline").textContent = "The data files could not be loaded.";
  $("dek").textContent = String(err.message || err);
});
}
