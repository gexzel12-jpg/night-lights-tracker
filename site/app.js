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
// Year-on-year changes are shown net of the worldwide drift (sensor ageing and LED street lights
// make the typical country look a few percent darker each year). S.drift_series[i] is that drift.
const adjY = (y, i) => { const d = S?.drift_series?.[i]; return y == null ? null : d == null ? y : (1 + y) / (1 + d) - 1; };
const unseen = c => c.quality === "none" || c.quality === "low";
const shown = c => unseen(c) ? null : (c.yoy_adj ?? c.yoy);
const qColor = {good: "#d8d1c2", fair: "#8a857a", low: "#4a4740", none: "#1d1d22"};
const qWord = {good: "most of it", fair: "about half", low: "little", none: "none"};

async function load() {
  const get = p => fetch(p).then(r => { if (!r.ok) throw new Error(p + " " + r.status); return r.json(); });
  [S, H, world] = await Promise.all([get("data/summary.json"), get("data/history.json"), get("data/world.json")]);
  S.countries.forEach(c => byCode[c.code] = c);
  (S.sites || []).forEach(c => bySite[c.code] = c);
  if (S.sample) { $("sample").textContent = S.sample; $("sample").hidden = false; }
  $("stamp").textContent = `Week ${S.week.split("-W")[1]} of ${S.week.slice(0, 4)} (${weekLabel(S)}). Built from ${S.days_available} of 7 nights of satellite passes. Updated ${S.generated.replace("T", " ")} UTC.`;
  hero();
  setupSlider();
  drawMap();
  movers();
  table();
  industry();
  route();
}

function hero() {
  const ranked = S.countries.filter(c => shown(c) != null);
  const usable = S.countries.filter(c => c.quality === "good" || c.quality === "fair").length;
  const up = byCode[S.risers[0]], down = byCode[S.fallers[0]];
  const brighter = ranked.filter(c => shown(c) > 0).length;
  const drift = S.drift == null ? "" : ` Figures are net of a ${Math.abs(S.drift * 100).toFixed(0)}% worldwide ${S.drift < 0 ? "dimming" : "brightening"} that comes from the satellite and the switch to LED street lights, not the economy.`;
  const wk = S.week.split("-W")[1].replace(/^0/, "");
  $("dateline").innerHTML = `<b>Week ${wk}</b>, ${esc(weekLabel(S))} &nbsp;·&nbsp; ${S.days_available} of 7 nights &nbsp;·&nbsp; ${usable} of ${S.countries.length} countries clear enough to read`;
  $("headline").textContent = up && down
    ? `${up.name} brightened most, up ${Math.abs(up.yoy_adj * 100).toFixed(0)}% on a year ago. ${down.name} dimmed most, down ${Math.abs(down.yoy_adj * 100).toFixed(0)}%.`
    : `Night lights, week ${wk}`;
  $("dek").innerHTML = ranked.length
    ? `Among countries seen clearly for most of the last month. Of the ${ranked.length} clear enough to compare, <span class="up">${brighter} got brighter</span> and <span class="down">${ranked.length - brighter} got darker</span> than the same four weeks last year.${esc(drift)} Cloud, snow and long winter nights hid ${S.countries.length - usable} countries this week.`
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
  polarClip(svg, proj, "lightsclip");
  gRoot.append("image").attr("href", "data/lights.png").attr("x", x0).attr("y", y0)
    .attr("width", x1 - x0).attr("height", y1 - y0).attr("preserveAspectRatio", "none")
    .attr("clip-path", "url(#lightsclip)")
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

// Aurora, sea ice and summer twilight light up the far north and the Southern Ocean and outshine every city,
// so the lights picture is cut off there.
const POLAR_N = 72, POLAR_S = -50;
function polarClip(svg, pr, id) {
  const [, yn] = pr([0, POLAR_N]), [, ys] = pr([0, POLAR_S]);
  svg.append("defs").append("clipPath").attr("id", id).append("rect")
    .attr("x", pr([-180, 0])[0]).attr("y", yn).attr("width", pr([180, 0])[0] - pr([-180, 0])[0]).attr("height", ys - yn);
}

/* week slider: wi indexes H.weeks */
let wi = null, playing = null;
const QN = {g: "good", f: "fair", l: "low", n: "none"};
const isoMonday = k => { const [y, n] = k.split("-W").map(Number); const d = new Date(Date.UTC(y, 0, 4)); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) + (n - 1) * 7); return d; };
function at(code, i) {
  const h = H.series[code];
  if (!h) return null;
  const t = h.t[i], p = i >= 52 ? h.t[i - 52] : null;
  const q = QN[h.q[i]] || "none";
  return {trend: t, yoy: t && p && q !== "none" && q !== "low" ? adjY(t / p - 1, i) : null, quality: q};
}
function weekText(i) {
  const a = isoMonday(H.weeks[i]), b = new Date(a); b.setUTCDate(a.getUTCDate() + 6);
  const f = d => d.toLocaleDateString(undefined, {month: "short", day: "numeric", timeZone: "UTC"});
  return `Week ${+H.weeks[i].split("-W")[1]}: ${f(a)} to ${f(b)}, ${b.getUTCFullYear()}`;
}
function makeSlider(p, onChange) {
  // p is the id prefix: "" for the world map, "i-" for the industry map
  const r = $(p + "week"), btn = $(p + "play"), lab = $(p + "weeklabel"), last = H.weeks.length - 1, lw = new Set(S.lights_weeks || []);
  const lm = new Set(S.lights_months || []);
  const found = H.weeks.findIndex(w => lw.has(w) || lm.has(weekMonth(w))), first = found >= 0 ? found : last;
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
    // older years only have one picture a month, so play them a month at a time
    timer = setInterval(() => { r.value = Math.min(last, +r.value + (lw.has(H.weeks[+r.value]) ? 1 : 4)); go(); if (+r.value >= last) stop(); }, 650);
    go();
  });
  lab.textContent = weekText(last);
}
function weekMonth(wk) { const d = isoMonday(wk); d.setUTCDate(d.getUTCDate() + 3); return d.toISOString().slice(0, 7); }
function lightsHref(i) {
  const wk = H.weeks[i];
  if (i === H.weeks.length - 1) return "data/lights.png";
  if ((S.lights_weeks || []).includes(wk)) return `data/lights/${wk}.png`;
  if ((S.lights_months || []).includes(weekMonth(wk))) return `data/lights/m/${weekMonth(wk)}.webp`;
  return "data/lights.png";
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
  $("worldmap").setAttribute("aria-label", `World map of night lights, ${weekText(i)}. Every country's figures are in the table below.`);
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
    ? `<b>${esc(c0.name)}</b>Brightness ${num(c.trend)} · ${c.yoy == null ? '<span class="dim">not seen clearly</span>' : `<span class="${sign(c.yoy)}">${pct(c.yoy)}</span> vs last year`}<br><span class="dim">${qWord[c.quality]} of the land seen that week</span>`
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
    return `<li><a href="#c-${esc(k.toLowerCase())}"><span class="name">${esc(c.name)}</span>${spark(k, col)}<span class="val ${sign(c.yoy_adj)}">${pct(c.yoy_adj)}</span></a></li>`;
  };
  $("risers").innerHTML = S.risers.map(k => row(k, cv("--gain"))).join("");
  $("fallers").innerHTML = S.fallers.map(k => row(k, cv("--loss"))).join("");
}

/* ---------- table ---------- */
let showAll = false;
const TABLE_ROWS = 25;
function table() {
  const q = $("search").value.trim().toLowerCase();
  const val = (c, k) => k === "yoy" ? shown(c) : c[k];
  const all = S.countries.filter(c => !q || c.name.toLowerCase().includes(q) || c.code.toLowerCase() === q)
    .sort((a, b) => {
      const x = val(a, sortK), y = val(b, sortK);
      if (x == null) return 1; if (y == null) return -1;
      const d = typeof x === "string" ? x.localeCompare(y) : x - y;
      return sortAsc ? d : -d;
    });
  document.querySelectorAll("th").forEach(th => {
    if (th.dataset.k === sortK) th.setAttribute("aria-sort", sortAsc ? "ascending" : "descending");
    else th.removeAttribute("aria-sort");
  });
  const rows = showAll || q ? all : all.slice(0, TABLE_ROWS);
  const more = $("more");
  more.hidden = !!q || all.length <= TABLE_ROWS;
  more.textContent = showAll ? `Show the top ${TABLE_ROWS} only` : `Show all ${all.length} countries`;
  more.setAttribute("aria-expanded", showAll);
  document.querySelector("#table tbody").innerHTML = rows.map(c => `<tr>
    <td><a href="#c-${esc(c.code.toLowerCase())}">${esc(c.name)}</a></td>
    <td class="num">${num(c.trend)}</td>
    <td class="num ${unseen(c) ? "dim" : sign(shown(c))}">${unseen(c) ? (c.quality === "none" ? "not seen" : "too cloudy") : pct(shown(c))}${c.winter && !unseen(c) ? '<span class="flag" title="High-latitude winter: snow and long nights make this less reliable">*</span>' : ""}</td>
    <td class="num">${c.coverage == null ? "–" : Math.round(c.coverage * 100) + "%"}<span class="qd" style="background:${qColor[c.quality] || qColor.none}" title="${esc(qWord[c.quality] || "")}"></span></td>
  </tr>`).join("");
}
$("search").addEventListener("input", table);
$("more").addEventListener("click", () => { showAll = !showAll; table(); if (!showAll) $("countries").scrollIntoView(); });
document.querySelectorAll("th").forEach(th => {
  th.tabIndex = 0;
  const go = () => { const k = th.dataset.k; sortAsc = sortK === k ? !sortAsc : k === "name"; sortK = k; table(); };
  th.addEventListener("click", go);
  th.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
});
addEventListener("claude:export", e => e.detail.setRows("#table", S.countries.map(c => ({
  Country: c.name, Brightness: num(c.trend), "vs last year": pct(shown(c)), "vs last year, before drift adjustment": pct(c.yoy),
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
  const y = shown(c);
  const unusual = c.z == null ? "" : Math.abs(c.z) >= 2 ? " That is an unusually large change for this place, judged against its own past three years." : Math.abs(c.z) < 1 ? " That is within its normal range from year to year." : "";
  $("c-dek").textContent = where + (y == null
    ? (unseen(c) ? `Cloud, snow or long nights hid most of it this week, so there is no reliable comparison right now.` : `Not enough clear nights in the last four weeks, or in the same weeks last year, to compare.`)
    : `It is ${pct(Math.abs(y)).replace("+", "")} ${y >= 0 ? "brighter" : "darker"} than in the same four weeks last year, after allowing for the worldwide drift.${unusual}${c.winter ? " Winter at this latitude makes readings less reliable." : ""}`);
  $("c-figs").innerHTML = [
    ["Brightness, four-week average", num(c.trend) + ' <small class="dim" style="font-size:14px">nW/cm²/sr</small>'],
    ["vs the same weeks last year", y == null ? '<span class="dim">–</span>' : `<span class="${y >= 0 ? "up" : "down"}">${pct(y)}</span>` + (c.yoy != null ? `<small class="dim" style="font-size:13px;display:block;font-family:var(--body)">${pct(c.yoy)} before drift adjustment</small>` : "")],
    ["Land seen this week", c.coverage == null ? "–" : Math.round(c.coverage * 100) + "%"],
    [isSite ? "Land inside the circle" : "Land area", Math.round(c.land_km2).toLocaleString() + ' <small class="dim" style="font-size:14px">km²</small>'],
  ].map(([t, d]) => `<div><dt>${t}</dt><dd>${d}</dd></div>`).join("");
  const g = !isSite && h.gdp ? h.gdp.filter(r => r[2] != null) : [];
  $("c-gdp").innerHTML = g.length ? `<h3>Lights vs official GDP</h3><table><thead><tr><th>Year</th><th class="num">Light change</th><th class="num">GDP growth (IMF)</th></tr></thead><tbody>${g.map(([y, l, d]) => `<tr><td>${y}${S.gdp.years[y] && !S.gdp.years[y].full_year ? " so far" : ""}</td><td class="num ${sign(l)}">${pct(l)}</td><td class="num ${sign(d)}">${pct(d)}</td></tr>`).join("")}</tbody></table>` : "";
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
  svg.append("path").attr("d", line(shifted.map((v, i) => [dates[i], v]))).attr("fill", "none").attr("stroke", cv("--cool")).attr("stroke-width", 1.6).attr("stroke-dasharray", "4 3");
  svg.append("path").attr("d", line(h.t.map((v, i) => [dates[i], v]))).attr("fill", "none").attr("stroke", cv("--sodium")).attr("stroke-width", 2.4);
}
const chartObserver = new ResizeObserver(() => chart());
chartObserver.observe($("chart"));

/* ---------- industry ---------- */
function industry() {
  const sites = S.sites || [];
  const ranked = sites.filter(c => shown(c) != null);
  const up = ranked.filter(c => shown(c) > 0).length;
  const hidden = sites.length - ranked.length;
  $("i-dek").innerHTML = ranked.length
    ? `We draw a circle around ${sites.length} ports, factory districts and oil, gas and mining sites and measure the light inside it each week. <span class="up">${up} are brighter</span> and <span class="down">${ranked.length - up} are darker</span> than in the same four weeks last year${hidden ? `, and ${hidden} were hidden by cloud this week` : ""}.`
    : `We draw a circle around ${sites.length} ports, factory districts and oil, gas and mining sites and measure the light inside it each week.`;
  const kinds = S.site_kinds || {};
  $("i-groups").innerHTML = Object.keys(kinds).map(k => {
    const rows = sites.filter(c => c.kind === k).sort((a, b) => (shown(b) ?? -9) - (shown(a) ?? -9));
    if (!rows.length) return "";
    const li = c => `<li><a href="#s-${esc(c.code)}"><span class="name">${esc(c.name)}<small>${esc(byCode[c.country]?.name || c.country)}</small></span>${spark(c.code, (shown(c) ?? 0) >= 0 ? cv("--gain") : cv("--loss"), H.sites)}<span class="val dim">${num(c.trend, 1)}</span><span class="val ${shown(c) == null ? "dim" : sign(shown(c))}">${shown(c) == null ? (unseen(c) ? "cloud" : "–") : pct(shown(c))}</span></a></li>`;
    const seen = rows.filter(c => shown(c) != null), notSeen = rows.filter(c => shown(c) == null);
    return `<section class="group"><h2>${esc(kinds[k])}</h2><ol class="rank sites">${seen.map(li).join("")}</ol>${notSeen.length ? `<h3>Not seen clearly this week</h3><ul class="rank sites unranked">${notSeen.map(li).join("")}</ul>` : ""}</section>`;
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
  polarClip(svg, pr, "siteclip");
  siteImg = g.append("image").attr("href", "data/lights.png").attr("x", x0).attr("y", y0).attr("width", x1 - x0).attr("height", y1 - y0)
    .attr("preserveAspectRatio", "none").attr("opacity", .45).attr("clip-path", "url(#siteclip)").style("pointer-events", "none");
  siteDots = g.append("g").selectAll("a").data(S.sites || []).join("a").attr("href", d => "#s-" + d.code);
  const dots = siteDots;
  dots.append("path").attr("transform", d => `translate(${pr([d.lon, d.lat])})`)
    .attr("stroke", "#060607").attr("stroke-width", 1).attr("vector-effect", "non-scaling-stroke");
  dots.append("title");
  swi = H.weeks.length - 1;
  makeSlider("i-", i => { swi = i; paintSites(); });
  paintSites();
  svg.call(d3.zoom().scaleExtent([1, 12]).translateExtent([[0, 0], [W, Hh]]).on("zoom", e => {
    g.attr("transform", e.transform);
    dots.selectAll("path").attr("transform", d => `translate(${pr([d.lon, d.lat])}) scale(${1 / Math.sqrt(e.transform.k)})`);
  }));
}

function siteAt(code, i) {
  const h = H.sites?.[code];
  if (!h) return null;
  const t = h.t[i], p = i >= 52 ? h.t[i - 52] : null, q = h.q?.[i];
  return {trend: t, yoy: t && p && q !== "n" && q !== "l" ? adjY(t / p - 1, i) : null};
}
function paintSites() {
  if (!siteDots) return;
  const i = swi ?? H.weeks.length - 1;
  siteImg.attr("href", lightsHref(i));
  // shape as well as colour: triangle up = brighter, triangle down = darker, small dot = not seen clearly
  const UP = "M0,-6L5.5,4H-5.5Z", DOWN = "M0,6L5.5,-4H-5.5Z", DOT = d3.symbol(d3.symbolCircle, 30)();
  siteDots.select("path")
    .attr("d", d => { const v = siteAt(d.code, i); return !v || v.yoy == null ? DOT : v.yoy >= 0 ? UP : DOWN; })
    .attr("fill", d => { const v = siteAt(d.code, i); return !v || v.yoy == null ? "#6a665e" : v.yoy >= 0 ? cv("--gain") : cv("--loss"); })
    .attr("stroke", "#060607").attr("stroke-width", 1).attr("vector-effect", "non-scaling-stroke");
  siteDots.select("title").text(d => { const v = siteAt(d.code, i)?.yoy; return `${d.name}: ${v == null ? "not seen clearly" : pct(v) + " vs last year"}`; });
}

/* ---------- lights vs gdp ---------- */
let gYear = null;
function gdpView() {
  const G = S.gdp || {years: {}}, years = Object.keys(G.years);
  if (!years.length) {
    $("g-dek").textContent = "This comparison appears once a full year of weekly data and the IMF figures are in.";
    $("g-years").innerHTML = ""; d3.select("#scatter").selectAll("*").remove(); return;
  }
  if (!gYear || !G.years[gYear]) gYear = years[years.length - 1];
  $("g-years").innerHTML = years.map(y => `<button data-y="${y}" aria-pressed="${y === gYear}">${y}${G.years[y].full_year ? "" : " so far"}</button>`).join("");
  $("g-years").querySelectorAll("button").forEach(b => b.addEventListener("click", () => { gYear = b.dataset.y; gdpView(); }));
  const Y = G.years[gYear], n = Y.rows.length;
  const strength = Y.corr == null ? "" : Y.corr >= 0.6 ? "moved together closely" : Y.corr >= 0.3 ? "moved together loosely" : "barely moved together";
  $("g-head").textContent = Y.corr == null ? `Lights and GDP in ${gYear}` : `In ${gYear}${Y.full_year ? "" : " so far"}, lights and official GDP ${strength}`;
  const Wn = G.within;
  $("g-dek").textContent = `Across ${n} countries the correlation is ${Y.corr?.toFixed(2) ?? "–"}. On average, each 1% of GDP growth came with ${Y.slope == null ? "–" : Y.slope.toFixed(1) + "%"} more light.` + (Y.full_year ? "" : ` Light is compared over weeks 1 to ${Y.through_week} of both years.`)
    + (Wn ? ` Comparing each country only with its own past gives much the same answer: a correlation of ${Wn.corr.toFixed(2)} across ${Wn.countries} countries since 2013. So use the lights to spot unusual changes, not to estimate GDP.` : "");
  $("scatter").setAttribute("aria-label", `Scatter plot of change in night light against official GDP growth for ${n} countries in ${gYear}. Correlation ${Y.corr?.toFixed(2) ?? "unknown"}. The countries furthest from the line are listed below.`);
  $("g-note").textContent = `GDP: ${G.source || "not loaded"}. Light: change against the same weeks a year earlier, clear weeks only.`;
  const resid = Y.rows.map(([c, l, g]) => ({c, l, g, e: l - (Y.intercept + Y.slope * g)})).filter(d => byCode[d.c] && (byCode[d.c].land_km2 || 0) >= 5000);
  resid.sort((a, b) => b.e - a.e);
  const li = d => `<li><a href="#c-${esc(d.c.toLowerCase())}"><span class="name">${esc(byCode[d.c].name)}</span><span class="val ${sign(d.l)}">${pct(d.l)}<small>light</small></span><span class="val">${pct(d.g)}<small>GDP</small></span></a></li>`;
  $("g-over").innerHTML = resid.slice(0, 8).map(li).join("");
  $("g-under").innerHTML = resid.slice(-8).reverse().map(li).join("");
  scatter();
}
function scatter() {
  if ($("gdp").hidden || !S.gdp?.years?.[gYear]) return;
  const Y = S.gdp.years[gYear], svg = d3.select("#scatter"), el = $("scatter");
  const w = el.clientWidth, ht = el.clientHeight, m = {t: 16, r: 16, b: 40, l: 52};
  svg.selectAll("*").remove(); svg.attr("viewBox", `0 0 ${w} ${ht}`);
  const rows = Y.rows.filter(([c]) => byCode[c]);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const gx = d3.extent(rows, d => d[2]), ly = d3.extent(rows, d => d[1]);
  const x = d3.scaleLinear([clamp(gx[0], -0.15, 0), clamp(gx[1], 0, 0.15)], [m.l, w - m.r]).nice();
  const y = d3.scaleLinear([clamp(ly[0], -0.4, 0), clamp(ly[1], 0, 0.4)], [ht - m.b, m.t]).nice();
  const ax = svg.append("g").attr("color", "#7a756b").attr("font-size", 12);
  ax.append("g").attr("transform", `translate(0,${ht - m.b})`).call(d3.axisBottom(x).ticks(Math.max(3, w / 90)).tickFormat(d3.format("+.0%")).tickSize(-(ht - m.t - m.b))).call(g => g.select(".domain").remove()).call(g => g.selectAll(".tick line").attr("stroke", "#2a2925"));
  ax.append("g").attr("transform", `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(6).tickFormat(d3.format("+.0%")).tickSize(-(w - m.l - m.r))).call(g => g.select(".domain").remove()).call(g => g.selectAll(".tick line").attr("stroke", "#2a2925"));
  svg.append("line").attr("x1", x(0)).attr("x2", x(0)).attr("y1", m.t).attr("y2", ht - m.b).attr("stroke", "#4a4840");
  svg.append("line").attr("x1", m.l).attr("x2", w - m.r).attr("y1", y(0)).attr("y2", y(0)).attr("stroke", "#4a4840");
  svg.append("text").attr("x", w - m.r).attr("y", ht - 6).attr("text-anchor", "end").attr("fill", "#9c968a").attr("font-size", 12).text("Official real GDP growth (IMF) →");
  svg.append("text").attr("x", m.l + 6).attr("y", m.t + 12).attr("fill", "#9c968a").attr("font-size", 12).text("↑ Change in night light");
  if (Y.slope != null) {
    const [a, b] = x.domain();
    svg.append("line").attr("x1", x(a)).attr("y1", y(Y.intercept + Y.slope * a)).attr("x2", x(b)).attr("y2", y(Y.intercept + Y.slope * b))
      .attr("stroke", cv("--sodium")).attr("stroke-width", 1.6).attr("stroke-dasharray", "5 4");
  }
  const narrow = w < 600;
  const big = rows.filter(([c]) => (byCode[c].land_km2 || 0) >= 5000).map(([c, l, g]) => ({c, e: Math.abs(l - (Y.intercept + Y.slope * g))})).sort((a, b) => b.e - a.e).slice(0, narrow ? 3 : 8).map(d => d.c);
  const dot = svg.append("g").selectAll("a").data(rows).join("a").attr("href", d => "#c-" + d[0].toLowerCase()).attr("class", "dot");
  dot.append("circle").attr("cx", d => x(clamp(d[2], ...x.domain()))).attr("cy", d => y(clamp(d[1], ...y.domain())))
    .attr("r", d => 2.5 + Math.sqrt(byCode[d[0]].pop || 0) / 9000)
    .attr("fill", d => d[1] >= 0 ? cv("--gain") : cv("--loss")).attr("fill-opacity", .6).attr("stroke", "#0b0b0d").attr("stroke-width", .6);
  dot.append("title").text(d => `${byCode[d[0]].name}: light ${pct(d[1])}, GDP ${pct(d[2])}`);
  // labels: short names on phones, skip any that would sit on top of one already placed
  const placed = [], labels = [];
  for (const d of rows.filter(d => big.includes(d[0]))) {
    const name = narrow || byCode[d[0]].name.length > 18 ? d[0] : byCode[d[0]].name;
    const px = x(clamp(d[2], ...x.domain())), py = y(clamp(d[1], ...y.domain()));
    const lw = name.length * 6.6, right = px + 7 + lw < w - m.r;
    const lx = right ? px + 7 : px - 7 - lw, ly = py + 4;
    if (placed.some(p => Math.abs(p.y - ly) < 13 && lx < p.x + p.w && p.x < lx + lw)) continue;
    placed.push({x: lx, y: ly, w: lw}); labels.push({name, x: lx, y: ly});
  }
  svg.append("g").selectAll("text").data(labels).join("text")
    .attr("x", d => d.x).attr("y", d => d.y).attr("fill", "#ebe5d8").attr("font-size", 12).text(d => d.name);
}
const scatterObserver = new ResizeObserver(() => scatter());
scatterObserver.observe($("scatter"));

/* ---------- trends: stripes, small multiples, dumbbell, continents ---------- */
let tRegion = "World";
const tCol = v => d3.scaleDiverging([-0.15, 0, 0.15], t => d3.interpolateRgbBasis([cv("--loss"), "#1b1b20", cv("--gain")])(t)).clamp(true)(v);
const tYoyAt = (code, i) => { const t = H.series[code]?.t; if (!t || i < 52) return null; const a = t[i], b = t[i - 52]; return a && b ? adjY(a / b - 1, i) : null; };
const tOk = c => c.quality !== "low" && c.quality !== "none" && c.land_km2 >= 5000 && (c.trend || 0) >= 0.3;

function tStripes() {
  const regions = ["World", "Europe", "Asia", "Africa", "North America", "South America"];
  $("st-ctl").innerHTML = regions.map(r => `<button aria-pressed="${r === tRegion}" data-r="${r}">${r}</button>`).join("");
  $("st-ctl").querySelectorAll("button").forEach(b => b.onclick = () => { tRegion = b.dataset.r; tStripes(); });
  const rows = S.countries.filter(c => tOk(c) && (tRegion === "World" || c.continent === tRegion))
    .sort((a, b) => (b.pop || 0) - (a.pop || 0)).slice(0, 36);
  const n = H.weeks.length, cols = d3.range(Math.max(52, n - 52), n);
  const el = $("st"), W = Math.max(el.parentNode.clientWidth, 640), lab = 150, rh = 16, top = 22;
  const cw = (W - lab - 10) / cols.length, Ht = top + rows.length * rh + 4;
  const svg = d3.select(el).attr("viewBox", `0 0 ${W} ${Ht}`).style("height", Ht + "px").style("min-width", "640px");
  svg.selectAll("*").remove();
  const months = cols.filter((c, k) => k === 0 || new Date(H.weeks[c].slice(0, 4), 0, 1 + (+H.weeks[c].split("W")[1] - 1) * 7).getMonth() !== new Date(H.weeks[c - 1].slice(0, 4), 0, 1 + (+H.weeks[c - 1].split("W")[1] - 1) * 7).getMonth());
  svg.append("g").selectAll("text").data(months.filter((_, k) => k % 2 === 0)).join("text")
    .attr("x", c => lab + (c - cols[0]) * cw).attr("y", 14).attr("fill", "#9c968a").attr("font-size", 11)
    .text(c => new Date(H.weeks[c].slice(0, 4), 0, 1 + (+H.weeks[c].split("W")[1] - 1) * 7).toLocaleDateString(undefined, {month: "short", year: "2-digit"}));
  const g = svg.append("g").selectAll("g").data(rows).join("g").attr("transform", (d, k) => `translate(0,${top + k * rh})`);
  g.append("text").attr("x", lab - 8).attr("y", rh - 4).attr("text-anchor", "end").attr("fill", "#ebe5d8").attr("font-size", 12).text(d => d.name.length > 22 ? d.name.slice(0, 21) + "…" : d.name);
  g.selectAll("rect").data(d => cols.map(c => ({d, c, v: tYoyAt(d.code, c)}))).join("rect")
    .attr("x", e => lab + (e.c - cols[0]) * cw).attr("y", 1).attr("width", cw + 0.4).attr("height", rh - 2)
    .attr("fill", e => e.v == null ? "#141417" : tCol(e.v))
    .append("title").text(e => `${e.d.name}, ${H.weeks[e.c]}: ${pct(e.v)} on a year earlier`);
}

function tMultiples() {
  const rows = S.countries.filter(tOk).sort((a, b) => (b.pop || 0) - (a.pop || 0)).slice(0, 24);
  $("mm").innerHTML = rows.map(c => `<div class="mini"><div><span>${esc(c.name)}</span><span class="${(shown(c) ?? 0) >= 0 ? "pos" : "neg"}">${pct(shown(c))}</span></div><svg data-c="${esc(c.code)}" viewBox="0 0 170 54" preserveAspectRatio="none"></svg></div>`).join("");
  $("mm").querySelectorAll("svg").forEach(el => {
    const t = H.series[el.dataset.c].t, n = t.length, last = t.slice(-52), prev = t.slice(-104, -52);
    const vals = [...last, ...prev].filter(v => v != null);
    const x = d3.scaleLinear([0, 51], [1, 169]), y = d3.scaleLinear(d3.extent(vals), [50, 4]);
    const line = d3.line().defined(v => v != null).x((v, i) => x(i)).y(v => y(v));
    const c = S.countries.find(k => k.code === el.dataset.c);
    el.innerHTML = `<path d="${line(prev)}" fill="none" stroke="#6f6b62" stroke-width="1.2" stroke-dasharray="3 2" vector-effect="non-scaling-stroke"/><path d="${line(last)}" fill="none" stroke="${(shown(c) ?? 0) >= 0 ? cv("--gain") : cv("--loss")}" stroke-width="1.8" vector-effect="non-scaling-stroke"/>`;
  });
}

function tDumbbell() {
  const rows = S.countries.filter(c => tOk(c) && shown(c) != null && c.trend_last_year).map(c => ({...c, yoy: shown(c)})).sort((a, b) => Math.abs(b.yoy) - Math.abs(a.yoy)).slice(0, 20).sort((a, b) => b.yoy - a.yoy);
  const el = $("db"), W = el.clientWidth || 900, lab = Math.min(170, W * 0.3), rh = 28, top = 26, Ht = top + rows.length * rh + 10;
  const svg = d3.select(el).attr("viewBox", `0 0 ${W} ${Ht}`).style("height", Ht + "px");
  svg.selectAll("*").remove();
  const vals = rows.flatMap(c => [c.trend, c.trend_last_year]);
  const x = d3.scaleLog(d3.extent(vals), [lab + 10, W - 70]).nice();
  svg.append("g").attr("transform", `translate(0,${top - 8})`).attr("color", "#7a756b").attr("font-size", 11)
    .call(d3.axisTop(x).ticks(5, "~g").tickSize(-(rows.length * rh))).call(g => g.select(".domain").remove()).call(g => g.selectAll(".tick line").attr("stroke", "#222"));
  const g = svg.append("g").selectAll("g").data(rows).join("g").attr("transform", (d, k) => `translate(0,${top + k * rh + rh / 2})`);
  g.append("text").attr("x", lab).attr("y", 4).attr("text-anchor", "end").attr("fill", "#ebe5d8").attr("font-size", 13).text(d => d.name);
  g.append("line").attr("x1", d => x(d.trend_last_year)).attr("x2", d => x(d.trend)).attr("stroke", d => d.yoy >= 0 ? cv("--gain") : cv("--loss")).attr("stroke-width", 3).attr("stroke-opacity", .6);
  g.append("circle").attr("cx", d => x(d.trend_last_year)).attr("r", 4.5).attr("fill", "#6f6b62");
  g.append("circle").attr("cx", d => x(d.trend)).attr("r", 5.5).attr("fill", d => d.yoy >= 0 ? cv("--gain") : cv("--loss"));
  g.append("text").attr("x", W - 4).attr("y", 4).attr("text-anchor", "end").attr("font-size", 13).attr("font-weight", 500).attr("fill", d => d.yoy >= 0 ? cv("--gain") : cv("--loss")).text(d => pct(d.yoy));
  svg.append("text").attr("x", lab + 10).attr("y", 10).attr("fill", "#9c968a").attr("font-size", 11).text("Brightness, nW/cm²/sr (log scale). Grey dot: a year ago. Coloured dot: now.");
}

function tSwarm() {
  const conts = ["Europe", "Asia", "Africa", "North America", "South America", "Oceania"];
  const rows = S.countries.filter(c => tOk(c) && shown(c) != null && conts.includes(c.continent)).map(c => ({...c, yoy: shown(c)}));
  const el = $("sw"), W = el.clientWidth || 900, lab = 120, bh = 78, top = 24, Ht = top + conts.length * bh + 10;
  const svg = d3.select(el).attr("viewBox", `0 0 ${W} ${Ht}`).style("height", Ht + "px");
  svg.selectAll("*").remove();
  const x = d3.scaleLinear([-0.2, 0.2], [lab, W - 14]).clamp(true);
  const r = d => 2.5 + Math.sqrt(d.pop || 0) / 4500;
  svg.append("g").attr("transform", `translate(0,${top - 6})`).attr("color", "#7a756b").attr("font-size", 11)
    .call(d3.axisTop(x).ticks(8).tickFormat(d3.format("+.0%")).tickSize(-(conts.length * bh))).call(g => g.select(".domain").remove()).call(g => g.selectAll(".tick line").attr("stroke", "#222"));
  svg.append("line").attr("x1", x(0)).attr("x2", x(0)).attr("y1", top).attr("y2", Ht - 10).attr("stroke", "#4a4840");
  conts.forEach((ct, k) => {
    const cy = top + k * bh + bh / 2;
    svg.append("text").attr("x", 0).attr("y", cy + 4).attr("fill", "#ebe5d8").attr("font-size", 13).text(ct);
    const nodes = rows.filter(d => d.continent === ct).map(d => ({...d, x: x(d.yoy), y: cy}));
    const sim = d3.forceSimulation(nodes).force("x", d3.forceX(d => x(d.yoy)).strength(1)).force("y", d3.forceY(cy).strength(.08))
      .force("c", d3.forceCollide(d => r(d) + 0.8)).stop();
    for (let i = 0; i < 160; i++) sim.tick();
    nodes.forEach(d => d.y = Math.max(cy - bh / 2 + 4, Math.min(cy + bh / 2 - 4, d.y)));
    svg.append("g").selectAll("circle").data(nodes).join("circle").attr("cx", d => d.x).attr("cy", d => d.y).attr("r", r)
      .attr("fill", d => d.yoy >= 0 ? cv("--gain") : cv("--loss")).attr("fill-opacity", .7).attr("stroke", "#0b0b0d").attr("stroke-width", .6)
      .append("title").text(d => `${d.name}: ${pct(d.yoy)}`);
  });
}

function trends() {
  if ($("trends").hidden || !S) return;
  tStripes(); tMultiples(); tDumbbell(); tSwarm();
}
let trendTimer;
const trendsObserver = new ResizeObserver(() => { clearTimeout(trendTimer); trendTimer = setTimeout(trends, 120); });
trendsObserver.observe($("trends"));

/* ---------- style lab ---------- */
const HEAD_FONTS = ["Newsreader", "Fraunces", "Playfair Display", "DM Serif Display", "Libre Caslon Text", "Source Serif 4", "Space Grotesk", "Archivo", "Inter Tight", "Syne", "Bebas Neue"];
const BODY_FONTS = ["IBM Plex Sans", "Inter", "Source Sans 3", "Work Sans", "Public Sans", "Karla", "Lato", "Atkinson Hyperlegible", "IBM Plex Mono", "JetBrains Mono"];
const DEFAULT_STYLE = {head: "Newsreader", body: "IBM Plex Sans", ink: "#ebe5d8", mute: "#9c968a", bg: "#0b0b0d", sodium: "#f0a13a", gain: "#f7d774", loss: "#7b97ff"};
const PRESETS = {
  "Night editorial": DEFAULT_STYLE,
  "Classic paper": {head: "Libre Caslon Text", body: "Source Sans 3", ink: "#f2efe8", mute: "#a8a296", bg: "#101012", sodium: "#e8b04a", gain: "#4caf50", loss: "#e5534b"},
  "Modern sans": {head: "Archivo", body: "Inter", ink: "#f4f4f5", mute: "#9a9aa3", bg: "#09090b", sodium: "#ffb020", gain: "#22c55e", loss: "#ef4444"},
  "Trading desk": {head: "Space Grotesk", body: "IBM Plex Mono", ink: "#e6edf3", mute: "#8b949e", bg: "#0d1117", sodium: "#f2cc60", gain: "#3fb950", loss: "#f85149"},
  "High contrast": {head: "Inter Tight", body: "Atkinson Hyperlegible", ink: "#ffffff", mute: "#c4c4c4", bg: "#000000", sodium: "#ffd400", gain: "#00e676", loss: "#ff5252"},
};
const COLOR_FIELDS = [["ink", "Main text"], ["mute", "Secondary text"], ["bg", "Background"], ["sodium", "Accent (lights, trend line)"], ["gain", "Brighter"], ["loss", "Darker"]];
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
    paint(); movers(); table(); industry(); chart(); scatter(); trends();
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
// The style lab is a design tool, not part of the site: open it with ?lab=1 (it then stays on in this browser; ?lab=0 turns it off).
const labParam = new URLSearchParams(location.search).get("lab");
try { if (labParam != null) localStorage.setItem("nl-lab", labParam === "1" ? "1" : ""); } catch (e) {}
let labOn = labParam === "1";
try { labOn = labOn || localStorage.getItem("nl-lab") === "1"; } catch (e) {}
if (labOn) { buildLab(); applyStyle(false); }

/* ---------- routing ---------- */
function route() {
  const hsh = location.hash.slice(1);
  const inView = hsh && !hsh.includes("/") ? document.getElementById(hsh)?.closest(".view")?.id : null;
  const view = hsh.startsWith("c-") || hsh.startsWith("s-") ? "country"
    : ["industry", "gdp", "trends", "cases"].includes(hsh) ? hsh
    : ["industry", "gdp", "trends", "cases"].includes(inView) ? inView : "home";
  for (const v of ["home", "industry", "trends", "gdp", "cases", "country"]) $(v).hidden = v !== view;
  document.querySelectorAll(".top nav a").forEach(a => a.toggleAttribute("aria-current", a.getAttribute("href") === "#" + view));
  if (view === "country") { country(hsh.startsWith("s-") ? hsh.slice(2) : hsh.slice(2).toUpperCase(), hsh.startsWith("s-")); requestAnimationFrame(() => scrollTo(0, 0)); }
  else if (view === "industry") { current = null; requestAnimationFrame(() => scrollTo(0, 0)); siteMap(); }
  else if (view === "trends") { current = null; trends(); requestAnimationFrame(() => hsh === "trends" ? scrollTo(0, 0) : document.getElementById(hsh)?.scrollIntoView()); }
  else if (view === "cases") { current = null; casesView(); requestAnimationFrame(() => hsh === "cases" ? scrollTo(0, 0) : document.getElementById(hsh)?.scrollIntoView()); }
  else if (view === "gdp") { current = null; requestAnimationFrame(() => scrollTo(0, 0)); gdpView(); }
  else { current = null; if (hsh) document.getElementById(hsh)?.scrollIntoView(); }
}
addEventListener("hashchange", route);

load().catch(err => {
  $("headline").textContent = "This week's data didn't load.";
  $("dek").textContent = `Refresh the page, or try again in a few minutes. (${err.message || err})`;
});
}
