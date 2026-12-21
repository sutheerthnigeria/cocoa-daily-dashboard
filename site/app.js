const PALETTE = {
  grid: "rgba(140,147,163,0.12)",
  text: "#8c93a3",
  accent: "#d9a441",
  accent2: "#5b9bd5",
  accent3: "#8e7cc3",
  green: "#4caf7d",
  red: "#e0616b",
};

Chart.defaults.color = PALETTE.text;
Chart.defaults.borderColor = PALETTE.grid;
Chart.defaults.font.size = 11;

async function getJSON(name) {
  const res = await fetch(`data/${name}?v=${Date.now()}`);
  if (!res.ok) throw new Error(`failed to load ${name}`);
  return res.json();
}

function fmt(n, dp = 0) {
  if (n === null || n === undefined || Number.isNaN(n)) return "—";
  return n.toLocaleString(undefined, { minimumFractionDigits: dp, maximumFractionDigits: dp });
}

function changeSpan(change, changePct) {
  if (change === null || change === undefined) return "";
  const cls = change >= 0 ? "up" : "down";
  const sign = change >= 0 ? "+" : "";
  const pctTxt = changePct !== null && changePct !== undefined ? ` (${sign}${changePct}%)` : "";
  return `<span class="${cls}">${sign}${fmt(change, 1)}${pctTxt}</span>`;
}

function card(label, value, sub) {
  return `<div class="card"><div class="label">${label}</div><div class="value">${value}</div><div class="sub">${sub || ""}</div></div>`;
}

function lineDataset(label, points, color, extra = {}) {
  return Object.assign({
    label, data: points, borderColor: color, backgroundColor: color,
    pointRadius: 0, borderWidth: 1.6, tension: 0.15,
  }, extra);
}

function baseLineOptions(xLabel) {
  return {
    responsive: true,
    interaction: { mode: "index", intersect: false },
    scales: {
      x: { ticks: { maxTicksLimit: 10 }, grid: { color: PALETTE.grid } },
      y: { grid: { color: PALETTE.grid }, title: { display: !!xLabel, text: xLabel } },
    },
    plugins: { legend: { labels: { boxWidth: 12 } } },
  };
}

function renderCards(summary) {
  const el = document.getElementById("cards");
  const parts = [];
  if (summary.london) {
    const l = summary.london;
    parts.push(card(`London ${l.contract}`, fmt(l.settle), changeSpan(l.change, l.change_pct) + ` on ${l.date}`));
  }
  if (summary.ny) {
    const n = summary.ny;
    parts.push(card("New York ($/tonne)", fmt(n.close, 1), changeSpan(n.change, n.change_pct) + ` on ${n.date}`));
  }
  if (summary.arb_london_minus_ny_usd_per_tonne !== undefined && summary.arb_london_minus_ny_usd_per_tonne !== null) {
    parts.push(card("London − NY arb", `$${fmt(summary.arb_london_minus_ny_usd_per_tonne)}`, "USD / tonne equiv."));
  }
  if (summary.fx) {
    parts.push(card("GBP/USD", fmt(summary.fx.gbpusd, 4), `DXY ${fmt(summary.fx.dxy, 1)}`));
  }
  if (summary.cot) {
    parts.push(card("Managed money, net", fmt(summary.cot.managed_money_net), `as of ${summary.cot.date}`));
  }
  if (summary.stocks) {
    parts.push(card("London stocks (t)", fmt(summary.stocks.total), `${summary.stocks.change >= 0 ? "+" : ""}${fmt(summary.stocks.change)} vs prior, ${summary.stocks.date}`));
  }
  if (summary.ny_stocks) {
    parts.push(card("NY stocks", `${fmt(summary.ny_stocks.total)} bags`, `≈${fmt(summary.ny_stocks.total_tonnes)} t · ${changeSpan(summary.ny_stocks.change)} on ${summary.ny_stocks.date}`));
  }
  if (summary.combined_stock_tonnes) {
    const c = summary.combined_stock_tonnes;
    parts.push(card("Combined ICE stocks", `${fmt(c.total)} t`, `London ${c.london_date} + NY ${c.ny_date} (1t ≈ ${fmt(c.bags_per_tonne, 1)} bags)`));
  }
  if (summary.ny_cot) {
    parts.push(card("NY non-commercial, net", fmt(summary.ny_cot.non_commercial_net), `CFTC, as of ${summary.ny_cot.date}`));
  }
  if (summary.ci_arrivals) {
    const a = summary.ci_arrivals;
    const yoy = (a.tonnes !== null && a.tonnes_prior_year) ? ` (${a.tonnes >= a.tonnes_prior_year ? "+" : ""}${fmt((a.tonnes - a.tonnes_prior_year) / a.tonnes_prior_year * 100, 1)}% YoY)` : "";
    parts.push(card("CI port arrivals", `${fmt(a.tonnes)} t`, `week ending ${a.week_ending}${yoy}`));
  }
  if (summary.icco_balance) {
    const b = summary.icco_balance;
    parts.push(card("ICCO world balance", `${b.surplus_deficit_kt >= 0 ? "+" : ""}${fmt(b.surplus_deficit_kt)} kt`, `${b.cocoa_year} ${b.surplus_deficit_kt >= 0 ? "surplus" : "deficit"}, stocks/grindings ${fmt(b.stocks_grindings_ratio_pct, 1)}%`));
  }
  el.innerHTML = parts.join("");

  const dates = [summary.london?.date, summary.ny?.date].filter(Boolean).sort();
  document.getElementById("asOf").textContent = dates.length ? `As of ${dates[dates.length - 1]}` : "";
}

function renderLondon(rows) {
  const recent = rows.slice(-500);
  const runs = [];
  recent.forEach(r => {
    const last = runs[runs.length - 1];
    if (last && last.contract === r.contract) last.to = r.date;
    else runs.push({ contract: r.contract, to: r.date });
  });
  document.getElementById("londonNote").textContent =
    `Contract shown: ${runs.map((r, i) => i < runs.length - 1 ? `${r.contract} to ${r.to}` : `${r.contract} since`).join(", ")}, with the next two contracts. ` +
    "History follows each contract back in time, so earlier prices are not the front month of that date.";
  new Chart(document.getElementById("londonChart"), {
    type: "line",
    data: {
      labels: recent.map(r => r.date),
      datasets: [
        lineDataset("Tracked contract", recent.map(r => r.settle), PALETTE.accent),
        lineDataset("Next (M2)", recent.map(r => r.m2_settle), PALETTE.accent2),
        lineDataset("Third (M3)", recent.map(r => r.m3_settle), PALETTE.accent3),
      ],
    },
    options: baseLineOptions("GBP / tonne"),
  });
}

function renderNY(rows) {
  const recent = rows.slice(-750);
  new Chart(document.getElementById("nyChart"), {
    type: "line",
    data: { labels: recent.map(r => r.date), datasets: [lineDataset("Close", recent.map(r => r.close), PALETTE.accent)] },
    options: baseLineOptions("USD / tonne"),
  });
}

function renderCurve(curve) {
  document.getElementById("curveDate").textContent = curve.date ? `Snapshot: ${curve.date}` : "No data yet";
  const contracts = curve.contracts || [];
  new Chart(document.getElementById("curveChart"), {
    type: "bar",
    data: {
      labels: contracts.map(c => c.contract),
      datasets: [{ label: "Settle", data: contracts.map(c => c.settle), backgroundColor: PALETTE.accent }],
    },
    options: { responsive: true, scales: { y: { title: { display: true, text: "GBP / tonne" } } }, plugins: { legend: { display: false } } },
  });
  const tbody = document.querySelector("#curveTable tbody");
  tbody.innerHTML = contracts.map(c => `<tr><td>${c.contract}</td><td>${c.month || ""}</td><td>${fmt(c.settle)}</td><td>${fmt(c.volume)}</td><td>${fmt(c.oi)}</td></tr>`).join("");
}

function renderCOT(rows) {
  new Chart(document.getElementById("cotChart"), {
    type: "line",
    data: {
      labels: rows.map(r => r.date),
      datasets: [
        lineDataset("Managed money, net", rows.map(r => r.managed_money_net), PALETTE.accent),
        lineDataset("Producer/merchant, net", rows.map(r => r.producer_merchant_net), PALETTE.accent2),
      ],
    },
    options: baseLineOptions("Contracts, net"),
  });
}

function renderNyCOT(rows) {
  new Chart(document.getElementById("nyCotChart"), {
    type: "line",
    data: {
      labels: rows.map(r => r.date),
      datasets: [
        lineDataset("Non-commercial, net", rows.map(r => r.non_commercial_net), PALETTE.accent),
        lineDataset("Commercial, net", rows.map(r => r.commercial_net), PALETTE.accent2),
      ],
    },
    options: baseLineOptions("Contracts, net"),
  });
}

function renderCiArrivals(data) {
  const weekly = data.weekly || [];
  new Chart(document.getElementById("ciArrivalsChart"), {
    type: "bar",
    data: {
      labels: weekly.map(r => r.week_ending),
      datasets: [
        { label: "This season", data: weekly.map(r => r.tonnes), backgroundColor: PALETTE.accent },
        { label: "Prior season (same week)", data: weekly.map(r => r.tonnes_prior_year), backgroundColor: PALETTE.grid },
      ],
    },
    options: { responsive: true, scales: { y: { title: { display: true, text: "Tonnes / week" } } } },
  });
  const monthly = data.monthly || [];
  const tbody = document.querySelector("#ciArrivalsTable tbody");
  tbody.innerHTML = monthly.map(r => {
    const yoy = (r.tonnes !== null && r.tonnes_prior_year) ? `${r.tonnes >= r.tonnes_prior_year ? "+" : ""}${fmt((r.tonnes - r.tonnes_prior_year) / r.tonnes_prior_year * 100, 1)}%` : "";
    return `<tr><td>${r.month}</td><td>${fmt(r.tonnes)}</td><td>${fmt(r.tonnes_prior_year)}</td><td>${yoy}</td></tr>`;
  }).join("");
}

function renderOriginDifferentials(rows) {
  const section = document.getElementById("originDiffSection");
  if (!rows.length) { section.style.display = "none"; return; }
  section.style.display = "";
  const countries = [
    { key: "ghana", label: "Ghana", color: PALETTE.accent },
    { key: "cote_divoire", label: "Côte d'Ivoire", color: PALETTE.accent2 },
    { key: "nigeria", label: "Nigeria", color: PALETTE.accent3 },
    { key: "ecuador", label: "Ecuador", color: PALETTE.green },
  ];
  new Chart(document.getElementById("originDiffChart"), {
    type: "line",
    data: {
      labels: rows.map(r => `${r.month} (${r.market})`),
      datasets: countries.map(c => lineDataset(c.label, rows.map(r => r[c.key]), c.color)),
    },
    options: baseLineOptions("USD / tonne premium over futures"),
  });
}

function renderIccoBalance(rows) {
  const tbody = document.querySelector("#iccoBalanceTable tbody");
  tbody.innerHTML = rows.map(r => `<tr><td>${r.cocoa_year}</td><td>${fmt(r.production_kt)}</td><td>${fmt(r.grindings_kt)}</td><td>${r.surplus_deficit_kt >= 0 ? "+" : ""}${fmt(r.surplus_deficit_kt)}</td><td>${fmt(r.end_stocks_kt)}</td><td>${fmt(r.stocks_grindings_ratio_pct, 1)}%</td></tr>`).join("");
}

function renderStocksChart(canvasId, rows, yTitle) {
  const ports = rows.length ? Object.keys(rows[0].by_port) : [];
  const colors = [PALETTE.accent, PALETTE.accent2, PALETTE.accent3, PALETTE.green, PALETTE.red, "#6b7280", "#c084fc"];
  new Chart(document.getElementById(canvasId), {
    type: "bar",
    data: {
      labels: rows.map(r => r.date),
      datasets: ports.map((p, i) => ({
        label: p, data: rows.map(r => r.by_port[p]), backgroundColor: colors[i % colors.length], stack: "stocks",
      })),
    },
    options: { responsive: true, scales: { x: { stacked: true, ticks: { maxTicksLimit: 8 } }, y: { stacked: true, title: { display: true, text: yTitle } } } },
  });
}

function renderMacro(rows) {
  const recent = rows.slice(-520);
  const series = [
    { key: "GBPUSD", color: PALETTE.accent },
    { key: "DXY", color: PALETTE.accent2 },
    { key: "Brent", color: PALETTE.accent3 },
    { key: "Sugar11_NY", color: PALETTE.green },
    { key: "Arabica_NY", color: PALETTE.red },
  ];
  const datasets = series.map(s => {
    const base = recent.find(r => r[s.key] !== null && r[s.key] !== undefined)?.[s.key];
    const data = recent.map(r => (base && r[s.key] !== null && r[s.key] !== undefined) ? (r[s.key] / base) * 100 : null);
    return lineDataset(s.key.replace("_NY", ""), data, s.color);
  });
  new Chart(document.getElementById("macroChart"), {
    type: "line",
    data: { labels: recent.map(r => r.date), datasets },
    options: baseLineOptions("Indexed to 100"),
  });
}

async function main() {
  const [summary, london, ny, curve, cot, stocks, nyStocks, nyCot, originDiff, ciArrivals, iccoBalance, macro] = await Promise.all([
    getJSON("summary.json"), getJSON("london_history.json"), getJSON("ny_history.json"),
    getJSON("curve_latest.json"), getJSON("cot_history.json"), getJSON("stocks_history.json"),
    getJSON("ny_stocks_history.json"), getJSON("ny_cot_history.json"), getJSON("origin_differentials.json"),
    getJSON("ci_arrivals.json"), getJSON("icco_balance.json"), getJSON("macro_history.json"),
  ]);
  renderCards(summary);
  renderLondon(london);
  renderNY(ny);
  renderCurve(curve);
  renderCOT(cot);
  renderNyCOT(nyCot);
  renderStocksChart("stocksChart", stocks, "Tonnes");
  renderStocksChart("nyStocksChart", nyStocks.map(r => ({ date: r.date, by_port: r.by_port_tonnes })), "Tonnes (1t \u2248 15.4 bags)");
  renderCiArrivals(ciArrivals);
  renderOriginDifferentials(originDiff);
  renderIccoBalance(iccoBalance);
  renderMacro(macro);
}

main().catch(err => {
  document.getElementById("asOf").textContent = "Could not load data: " + err.message;
  console.error(err);
});
