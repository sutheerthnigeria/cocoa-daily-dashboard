# Cocoa Daily Dashboard

A public, auto-updating page for the ICE London cocoa research workbook: front-month and
curve prices, CFTC positioning, certified stocks, and macro context.

## How it works

```
Your PC ("Cocoa research – daily data update" scheduled task, weekdays)
    ICE / Barchart / Yahoo  ──►  Data/*.csv   (unchanged, existing pipeline)
                                      │
                           pipeline/publish.py   (new step, appended to the same task)
                                      │
                                      ▼
                        site/data/*.json  ──►  git commit + push
                                      │
                                      ▼
                     GitHub Actions (.github/workflows/deploy.yml)
                                      │
                                      ▼
                              GitHub Pages (public URL)
```

Data collection keeps happening on your PC exactly as it does today — ICE's CAPTCHA and
Barchart's bot-blocking mean that part can't run on GitHub's servers. The only thing that's
new is one extra step at the end of the daily task: convert `Data/*.csv` to small JSON files
and push them. GitHub Actions then redeploys the page automatically, no scraping involved on
its side.

## One-time setup

1. Clone this repo next to the `your-research-folder` folder on your PC (or anywhere convenient),
   e.g. `your local clone path`.
2. In the repo on GitHub: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
   (This is the one setting that has to be done by hand — GitHub doesn't expose it over the
   API token this was built with.)
3. **Actions tab → Deploy cocoa research dashboard → Run workflow** once, to do the first
   deploy (later ones fire automatically on every push to `site/`).
4. The site appears at `https://sutheerthnigeria.github.io/cocoa-daily-dashboard/` within a
   minute or two.

## Daily step (already wired into the scheduled task)

The scheduled task doesn't run on your PC for this part — after `run_pipeline.py` rebuilds
`Cocoa_ICE_London_Research.xlsx` on your machine, the task's cloud side stages the updated
`Data/*.csv` files, clones this repo fresh, runs:

```
python pipeline/export_site_data.py <staged Data folder> .
```

(stdlib only, no installs needed) to turn `london_daily.csv`, `ny.csv`, `curve.csv`, `cot.csv`,
`stocks.csv`, `ny_stocks.csv` and `macro.csv` into compact JSON under `site/data/`, then `git
add`s, commits, and pushes only if something actually changed — a no-op day is a no-op push.

If you'd rather run the whole publish step from your own PC instead (e.g. you move the data
collection off this cloud setup later), `pipeline/publish.py <data_dir> <repo_dir>` does the
same export-then-commit-then-push in one call, run locally with `git` configured to push to
this repo.

## Run it locally

```
python pipeline/export_site_data.py "/path/to/your-research-folder/Data" .
python -m http.server --directory site 8765
```
Open http://localhost:8765.

## What's on the page

- **London (ICE) daily settle** — front contract plus the next two (M2/M3), so the curve's
  roll can be read off the page, not just the flat price.
- **New York (ICE US) daily close**.
- **Futures curve** — the latest full curve snapshot (all listed contracts), as a bar chart
  and table.
- **CFTC Commitment of Traders** — managed-money and producer/merchant net positioning.
- **ICE-certified stocks** — London by port (tonnes, from the weekly/daily ICE Europe Stock
  Figures report) and New York by Delaware River / New York warehouse grouping (from ICE
  Futures US's `cocoa_cert_stock_*.xls`, report 292 on the ICE Report Center). NY is natively
  reported in bags; the chart and cards convert it to tonnes at 1 tonne ≈ 16 bags so it lines
  up with London, with a combined-stock card for the two added together.
- **Macro context** — GBP/USD, DXY, Brent, NY Sugar #11 and NY Arabica, indexed to 100 over
  the last two years, for a quick read on whether cocoa is moving with or against the softs
  complex and the dollar.
- A **London − NY arb** card, in USD/tonne terms (both ICE cocoa contracts are quoted in
  value per tonne; London's GBP/tonne is converted via the day's GBP/USD rate).

Nothing here is investment advice — it's a reference view of your own research pipeline's
output.
