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
    parts.push(card("Combined ICE stocks", `${fmt(c.total)} t`, `London ${c.london_date} + NY ${c.ny_date} (1t ≈ ${c.bags_per_tonne} bags)`));
  }
  el.innerHTML = parts.join("");

  const dates = [summary.london?.date, summary.ny?.date].filter(Boolean).sort();
  document.getElementById("asOf").textContent = dates.length ? `As of ${dates[dates.length - 1]}` : "";
}

function renderLondon(rows) {
  const recent = rows.slice(-500);
  new Chart(document.getElementById("londonChart"), {
    type: "line",
    data: {
      labels: recent.map(r => r.date),
      datasets: [
        lineDataset("Front", recent.map(r => r.settle), PALETTE.accent),
        lineDataset("M2", recent.map(r => r.m2_settle), PALETTE.accent2),
        lineDataset("M3", recent.map(r => r.m3_settle), PALETTE.accent3),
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
  const [summary, london, ny, curve, cot, stocks, nyStocks, macro] = await Promise.all([
    getJSON("summary.json"), getJSON("london_history.json"), getJSON("ny_history.json"),
    getJSON("curve_latest.json"), getJSON("cot_history.json"), getJSON("stocks_history.json"),
    getJSON("ny_stocks_history.json"), getJSON("macro_history.json"),
  ]);
  renderCards(summary);
  renderLondon(london);
  renderNY(ny);
  renderCurve(curve);
  renderCOT(cot);
  renderStocksChart("stocksChart", stocks, "Tonnes");
  renderStocksChart("nyStocksChart", nyStocks.map(r => ({ date: r.date, by_port: r.by_port_tonnes })), "Tonnes (1t \u2248 16 bags)");
  renderMacro(macro);
}

main().catch(err => {
  document.getElementById("asOf").textContent = "Could not load data: " + err.message;
  console.error(err);
});
