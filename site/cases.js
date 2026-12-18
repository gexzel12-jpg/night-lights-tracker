/* Cases: real episodes where light at night (or other physical data) told a different story
   from the official numbers, and the markets that were exposed. Facts checked against the
   linked sources in December 2026. History, not trading signals. */
const CASES = [
  {
    id: "china-2015", year: "2015–16", place: "China", tag: "official",
    title: "China's 'man-made' growth",
    link: ["#c-chn", "China in the tracker"],
    official: "Official GDP growth slowed only gently through 2015.",
    physLabel: "What physical data showed",
    physical: "The Li Keqiang index (power use, rail freight and bank lending, named after a premier who reportedly called GDP figures \"man-made\") fell much harder in 2015, then rebounded sharply.",
    then: "On 11 August 2015 the central bank let the yuan drop almost 2% in a day, its biggest one-day fall since 1994. Global stocks and commodities sold off over the following weeks.",
    markets: ["Copper", "Chinese yuan", "China large-cap ETF (FXI)"],
    lesson: "Copper tracks the physical index more closely than official GDP. CME found the correlation peaks around 0.55 about four quarters later, against about 0.25 for GDP.",
    sources: [["CME Group: Li Keqiang index and commodities", "https://www.cmegroup.com/education/featured-reports/chinas-li-keqiang-index-headwinds-for-commodities"],
              ["PBS NewsHour: what happened to China's currency", "https://www.pbs.org/newshour/making-sense/whats-happening-chinas-currency"]]
  },
  {
    id: "autocracies", year: "Published 2022", place: "Worldwide", tag: "official",
    title: "Dictators' GDP runs hot",
    link: ["#gdp", "Lights vs GDP"],
    official: "Reported GDP growth in autocracies looks similar to growth in democracies with similar light.",
    physical: "Luis Martínez (University of Chicago) compared reported GDP with satellite night lights. For the same rise in light, autocracies report about 35% more growth. True growth of 2% shows up as roughly 2.7%.",
    then: "The paper was published in the Journal of Political Economy in 2022 and is now a standard reference for checking official growth with satellite light.",
    markets: ["Emerging-market sovereign bonds", "Frontier equity funds", "Country risk models"],
    lesson: "Growth numbers that matter for debt sustainability are least reliable in exactly the places where checking them is hardest. Light is one of the few checks that can't be edited.",
    sources: [["Becker Friedman Institute summary", "https://bfi.uchicago.edu/insight/research-summary/how-much-should-we-trust-the-dictators-gdp-growth-estimates/"],
              ["Journal of Political Economy paper", "https://www.journals.uchicago.edu/doi/epdf/10.1086/720458"]]
  },
  {
    id: "puerto-rico-2017", year: "2017–18", place: "Puerto Rico", tag: "disaster",
    title: "Puerto Rico goes dark after Maria",
    link: ["#c-pri", "Puerto Rico in the tracker"],
    official: "The territory was already in a bankruptcy-like process: in May 2017 the governor asked for PROMESA Title III protection over about $70 billion of bonds.",
    physical: "NASA's Black Marble showed where power stayed out. Parts of the mountainous interior went more than 120 days without electricity, rural areas were hit hardest, and about 3.9 billion hours of power access were lost in six months.",
    then: "In October 2017 Bloomberg reported Puerto Rico bonds slumping to a new low as the scale of the damage became clear.",
    markets: ["Puerto Rico general obligation bonds", "Bond insurers", "Popular (BPOP)", "OFG Bancorp (OFG)"],
    lesson: "Satellite light measured recovery town by town, weeks before official data, which matters for anyone pricing a recovery or a restructuring.",
    sources: [["NASA: night lights show slow recovery from Maria", "https://science.nasa.gov/earth/earth-observatory/night-lights-show-slow-recovery-from-maria-144371/"],
              ["Fortune: Puerto Rico seeks bankruptcy protection (May 2017)", "https://fortune.com/2017/05/03/puerto-rico-bankruptcy-protection/"],
              ["Bloomberg: Puerto Rico bonds slump to new low", "https://www.bloomberg.com/news/articles/2017-10-18/puerto-rico-bonds-slump-to-new-low-on-island-devastation-chart"]]
  },
  {
    id: "india-2016", year: "2016", place: "India", tag: "official",
    title: "India's cash ban hits the informal economy",
    link: ["#c-ind", "India in the tracker"],
    official: "On 8 November 2016 India withdrew its two largest banknotes. Official GDP growth dipped only modestly.",
    physical: "Economists including Gita Gopinath used night lights as a district-level measure of output. Districts hit hardest by the cash shortage dimmed most. Activity was about 3 points below trend by December, about 2 points off growth in late 2016, a larger fall than official GDP showed.",
    then: "The effect faded over the following months as new notes reached the economy.",
    markets: ["Nifty 50", "Indian rupee", "Indian banks"],
    lesson: "GDP under-counts informal work that runs on cash. Lights saw a shock the headline number mostly missed.",
    sources: [["VoxEU: cash and the economy, evidence from India", "https://cepr.org/voxeu/columns/cash-and-economy-evidence-indias-demonetisation"],
              ["NBER working paper 25370", "https://www.nber.org/papers/w25370.pdf"]]
  },
  {
    id: "lebanon-2019", year: "2019–21", place: "Lebanon", tag: "disaster",
    title: "Lebanon defaults, then the grid fails",
    link: ["#c-lbn", "Lebanon in the tracker"],
    official: "On 7 March 2020 Lebanon said it would not repay a $1.2 billion Eurobond, its first default. Debt stood at about $90 billion, around 170% of GDP.",
    physical: "As the pound lost more than 90% of its value, the state couldn't pay for fuel. On 9 October 2021 the main power plants at Zahrani and Deir Ammar ran out of fuel and the national grid shut down completely.",
    then: "Households and firms moved to private diesel generators where they could afford them, so a dark map also measures who could no longer pay.",
    markets: ["Lebanon Eurobonds", "Lebanese pound"],
    lesson: "Light is a running record of a state's capacity to keep the power on, in a country where official statistics all but stopped.",
    sources: [["Al Jazeera: Lebanon will default for the first time", "https://www.aljazeera.com/economy/2020/03/07/lebanon-will-default-on-its-debt-for-the-first-time-ever/"],
              ["Al Jazeera: fuel shortage shuts Lebanon's main power plants", "https://www.aljazeera.com/amp/news/2021/10/9/fuel-shortage-forces-shutdown-main-lebanese-power-plants"]]
  },
  {
    id: "ukraine-2022", year: "2022–24", place: "Ukraine", tag: "war",
    title: "Ukraine's grid under attack",
    link: ["#c-ukr", "Ukraine in the tracker"],
    official: "Wartime statistics were delayed or suspended. Ukraine deferred payments on its Eurobonds for two years in 2022.",
    physical: "NASA tracked light dropping sharply in March 2022, recovering in the west and around Kyiv by May while the east kept dimming. After strikes on power plants in late 2022, the country showed up as a dark patch in satellite images.",
    then: "Ukraine completed the restructuring of $20.5 billion of Eurobonds on 3 September 2024, with a 37% cut to face value.",
    markets: ["Ukraine Eurobonds", "Ukrenergo bonds", "Ukrainian hryvnia"],
    lesson: "Week by week, light showed how much of the economy still had power, which is what a bondholder needs to judge repayment.",
    sources: [["NASA: tracking night lights in Ukraine", "https://science.nasa.gov/earth/earth-observatory/tracking-night-lights-in-ukraine-150002/"],
              ["The National: Ukraine becomes a dark patch", "https://thenationalnews.com/world/uk-news/2022/11/25/ukraine-becomes-dark-patch-in-night-satellite-images-as-russia-crushes-its-energy-grid"],
              ["White & Case: Ukraine concludes $20.5bn restructuring", "https://www.whitecase.com/insight-alert/ukraine-concludes-historic-restructuring-us205-billion-international-bonds"]]
  },
  {
    id: "russia-2022", year: "2022–25", place: "Russia", tag: "war",
    title: "Russia's war economy, seen from orbit",
    link: ["#c-rus", "Russia in the tracker"],
    official: "Official GDP fell 1.2% in 2022, then grew 3.6% in 2023 and 4.1% in 2024: a full recovery on paper.",
    physical: "A 2026 study of 1,058 Russian cities in NASA Black Marble data finds a significant and lasting slowdown in light after the invasion. Western regions near Ukraine and the EU dimmed while regions near China grew brighter.",
    then: "Some official series, like building permits and investment, rose after the invasion, while lights point the other way.",
    markets: ["Russian ruble", "Urals crude", "Western companies with Russian exposure"],
    lesson: "When a government controls the statistics and access, light is one of the few independent measures left. Most Russian assets can't be traded from the West now.",
    sources: [["VoxEU: using satellite data to track Russia's wartime economy", "https://cepr.org/voxeu/columns/when-statistics-lie-using-satellite-data-track-russias-wartime-economy"]]
  },
  {
    id: "permian", year: "2014–22", place: "Permian Basin, USA", tag: "energy",
    title: "Gas flares light up the shale boom",
    link: ["#s-permian-midland", "Permian site in the tracker"],
    official: "State and federal production figures arrive with a lag of weeks to months and are often revised.",
    physical: "The same VIIRS satellite sees gas flares every night. A 2026 study in Nature using nine years of images found cycles of intense flaring in the Permian and Bakken as drilling surged.",
    then: "Flaring tracks how fast wells are coming online compared with pipeline capacity, information that shows up in satellite images long before quarterly reports.",
    markets: ["WTI crude", "Diamondback Energy (FANG)", "ExxonMobil (XOM), which bought Pioneer in 2024", "Natural gas"],
    lesson: "\"Flared gas is money burned\": rising flares can mean output outpacing pipelines, and falling flares can mean drilling slowing or new pipes opening.",
    sources: [["NASA: night light imagery tracks the US energy transition", "https://science.nasa.gov/earth/human-dimensions/earth-at-night/nasa-night-light-imagery-tracks-us-energy-transition-global-volatility/"],
              ["ExxonMobil completes Pioneer acquisition (May 2024)", "https://corporate.exxonmobil.com/news/news-releases/2024/0503_exxonmobil-completes-acquisition-of-pioneer-natural-resources"]]
  }
];

const CASE_TAGS = { all: "All", official: "Doubtful official data", disaster: "Collapse and recovery", war: "War", energy: "Energy" };

function casesView() {
  const host = document.getElementById("case-list");
  const tabs = document.getElementById("case-tabs");
  if (!host.dataset.built) {
    host.dataset.built = "1";
    tabs.innerHTML = Object.entries(CASE_TAGS).map(([k, v]) =>
      `<button type="button" data-tag="${k}" aria-pressed="${k === "all"}">${v}</button>`).join("");
    tabs.addEventListener("click", e => {
      const b = e.target.closest("button"); if (!b) return;
      tabs.querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", x === b));
      host.querySelectorAll(".case").forEach(c => c.hidden = b.dataset.tag !== "all" && c.dataset.tag !== b.dataset.tag);
    });
    const esc = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
    host.innerHTML = CASES.map((c, i) => `
      <article class="case" id="case-${c.id}" data-tag="${c.tag}">
        <header>
          <p class="case-meta"><span class="num">${String(i + 1).padStart(2, "0")}</span> ${esc(c.place)} · ${esc(c.year)} · <span class="case-tag">${CASE_TAGS[c.tag]}</span></p>
          <h2>${esc(c.title)}</h2>
        </header>
        <div class="case-vs">
          <div><h3>The official story</h3><p>${esc(c.official)}</p></div>
          <div class="lit"><h3>${c.physLabel || "What the lights showed"}</h3><p>${esc(c.physical)}</p></div>
        </div>
        <p class="case-then"><b>What happened next.</b> ${esc(c.then)}</p>
        <p class="case-lesson">${esc(c.lesson)}</p>
        <div class="case-foot">
          <div><h3>Markets exposed</h3><ul class="chips">${c.markets.map(m => `<li>${esc(m)}</li>`).join("")}</ul></div>
          <div><h3>Sources</h3><ul class="srcs">${c.sources.map(([t, u]) => `<li><a href="${u}" target="_blank" rel="noopener">${esc(t)}</a></li>`).join("")}</ul>
          <a class="case-open" href="${c.link[0]}">${esc(c.link[1])} →</a></div>
        </div>
      </article>`).join("");
  }
}
