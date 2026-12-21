"""export_site_data.py - turn the research workbook's Data/*.csv into small JSON files
for the GitHub Pages dashboard under site/data/.

Run this right after build_workbook.py rebuilds Cocoa_ICE_London_Research.xlsx (same Data/
folder as input), pointed at the local clone of the cocoa-daily-dashboard repo as output.
No third-party packages required (stdlib csv/json only), so it can run anywhere python runs.

Usage:
    python export_site_data.py <data_dir> <repo_dir>

Example (from the existing "Cocoa research - daily data update" task, after run_pipeline.py):
    python export_site_data.py "...\\your-research-folder\\Data" "...\\cocoa-daily-dashboard"
"""
import csv
import json
import os
import sys
from datetime import datetime, timezone

def read_csv(path):
    if not os.path.isfile(path):
        return []
    with open(path, newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def to_float(v):
    if v is None or v == "":
        return None
    try:
        return float(v)
    except ValueError:
        return None


def last_valid(rows, col):
    for row in reversed(rows):
        v = to_float(row.get(col))
        if v is not None:
            return v, row.get("Date")
    return None, None


def pct(cur, prev):
    if cur is None or prev is None or prev == 0:
        return None
    return round((cur - prev) / prev * 100, 2)


def build_london(data_dir, out_dir):
    rows = read_csv(os.path.join(data_dir, "london_daily.csv"))
    hist = []
    for r in rows:
        hist.append({
            "date": r["Date"],
            "contract": r["Contract"],
            "settle": to_float(r.get("Settle")),
            "m2_contract": r.get("M2_Contract") or None,
            "m2_settle": to_float(r.get("M2_Settle")),
            "m3_contract": r.get("M3_Contract") or None,
            "m3_settle": to_float(r.get("M3_Settle")),
        })
    write_json(out_dir, "london_history.json", hist)
    return hist


def build_ny(data_dir, out_dir):
    rows = read_csv(os.path.join(data_dir, "ny.csv"))
    hist = [{
        "date": r["Date"],
        "close": to_float(r.get("Close")),
        "volume": to_float(r.get("Volume")),
    } for r in rows]
    # full history is kept for the summary/change calc; only the recent window is published
    # (the page only ever charts the last ~3 years, and this keeps the JSON light)
    write_json(out_dir, "ny_history.json", hist[-800:])
    return hist


def build_curve(data_dir, out_dir):
    rows = read_csv(os.path.join(data_dir, "curve.csv"))
    if not rows:
        write_json(out_dir, "curve_latest.json", {"date": None, "contracts": []})
        return None
    latest_date = max(r["Date"] for r in rows)
    snap = [r for r in rows if r["Date"] == latest_date]
    snap.sort(key=lambda r: r.get("Month") or "")
    out = {
        "date": latest_date,
        "contracts": [{
            "contract": r["Contract"],
            "month": r.get("Month"),
            "settle": to_float(r.get("Settle")),
            "volume": to_float(r.get("Volume")),
            "oi": to_float(r.get("OI")),
        } for r in snap],
    }
    write_json(out_dir, "curve_latest.json", out)
    return out


def build_cot(data_dir, out_dir):
    rows = read_csv(os.path.join(data_dir, "cot.csv"))
    hist = []
    for r in rows:
        mm_l, mm_s = to_float(r.get("MM_L")), to_float(r.get("MM_S"))
        pm_l, pm_s = to_float(r.get("PM_L")), to_float(r.get("PM_S"))
        hist.append({
            "date": r["Date"],
            "oi": to_float(r.get("OI")),
            "managed_money_long": mm_l,
            "managed_money_short": mm_s,
            "managed_money_net": (mm_l - mm_s) if mm_l is not None and mm_s is not None else None,
            "producer_merchant_long": pm_l,
            "producer_merchant_short": pm_s,
            "producer_merchant_net": (pm_l - pm_s) if pm_l is not None and pm_s is not None else None,
        })
    write_json(out_dir, "cot_history.json", hist)
    return hist


def build_stocks(data_dir, out_dir):
    rows = read_csv(os.path.join(data_dir, "stocks.csv"))
    ports = [c for c in (rows[0].keys() if rows else []) if c not in ("Date", "Total")]
    hist = []
    for r in rows:
        entry = {"date": r["Date"], "total": to_float(r.get("Total"))}
        entry["by_port"] = {p: to_float(r.get(p)) for p in ports}
        hist.append(entry)
    write_json(out_dir, "stocks_history.json", hist)
    return hist


BAGS_PER_TONNE = 15.4  # implied by ICCO's own figures (e.g. Nov-2025 report: 1,964,090 bags =
# 127,538 tonnes -> ~64.9 kg/bag -> ~15.4 bags/tonne), for comparing NY stock to London's tonnes


def build_ny_stocks(data_dir, out_dir):
    rows = read_csv(os.path.join(data_dir, "ny_stocks.csv"))
    hist = []
    for r in rows:
        total, dr, ny = to_float(r.get("Total")), to_float(r.get("DR")), to_float(r.get("NY"))
        hist.append({
            "date": r["Date"],
            "total": total,
            "total_tonnes": round(total / BAGS_PER_TONNE, 1) if total is not None else None,
            "by_port": {"Delaware River": dr, "New York": ny},
            "by_port_tonnes": {
                "Delaware River": round(dr / BAGS_PER_TONNE, 1) if dr is not None else None,
                "New York": round(ny / BAGS_PER_TONNE, 1) if ny is not None else None,
            },
        })
    write_json(out_dir, "ny_stocks_history.json", hist)
    return hist


def build_ny_cot(data_dir, out_dir):
    """CFTC Cocoa - ICE Futures U.S. (code 073732), Legacy "Futures Only" report - the
    classic Non-Commercial / Commercial / Nonreportable breakdown, published weekly
    (Fridays, for the prior Tuesday) at cftc.gov. This is the NY-side counterpart to the
    London (ICE Europe) COT already in cot.csv, which uses the different PM/SW/MM/OR/NR
    disaggregated categories."""
    rows = read_csv(os.path.join(data_dir, "ny_cot.csv"))
    hist = []
    for r in rows:
        nc_l, nc_s = to_float(r.get("NC_L")), to_float(r.get("NC_S"))
        comm_l, comm_s = to_float(r.get("COMM_L")), to_float(r.get("COMM_S"))
        hist.append({
            "date": r["Date"],
            "oi": to_float(r.get("OI")),
            "non_commercial_long": nc_l, "non_commercial_short": nc_s,
            "non_commercial_net": (nc_l - nc_s) if nc_l is not None and nc_s is not None else None,
            "commercial_long": comm_l, "commercial_short": comm_s,
            "commercial_net": (comm_l - comm_s) if comm_l is not None and comm_s is not None else None,
        })
    write_json(out_dir, "ny_cot_history.json", hist)
    return hist


def build_origin_differentials(data_dir, out_dir):
    """Monthly premium/discount vs. the futures price for Ghana / Cote d'Ivoire / Nigeria /
    Ecuador beans, London and New York separately - from ICCO's monthly Cocoa Market Report.
    USD per tonne. May be empty if no figure has been published/found yet for a given month."""
    rows = read_csv(os.path.join(data_dir, "origin_differentials.csv"))
    hist = []
    for r in rows:
        hist.append({
            "month": r["Month"], "market": r["Market"],
            "ghana": to_float(r.get("Ghana")), "cote_divoire": to_float(r.get("CoteDIvoire")),
            "nigeria": to_float(r.get("Nigeria")), "ecuador": to_float(r.get("Ecuador")),
        })
    write_json(out_dir, "origin_differentials.json", hist)
    return hist


def build_icco_balance(data_dir, out_dir):
    """ICCO's quarterly world cocoa balance (production/grindings/surplus-deficit/stocks),
    thousand tonnes, from the Quarterly Bulletin of Cocoa Statistics. Slow-moving (4x/year)."""
    rows = read_csv(os.path.join(data_dir, "icco_balance.csv"))
    hist = []
    for r in rows:
        hist.append({
            "cocoa_year": r["CocoaYear"], "bulletin_date": r.get("BulletinDate"),
            "production_kt": to_float(r.get("ProductionKt")), "grindings_kt": to_float(r.get("GrindingsKt")),
            "surplus_deficit_kt": to_float(r.get("SurplusDeficitKt")),
            "end_stocks_kt": to_float(r.get("EndStocksKt")),
            "stocks_grindings_ratio_pct": to_float(r.get("StocksGrindingsRatioPct")),
        })
    write_json(out_dir, "icco_balance.json", hist)
    return hist


def build_ci_arrivals(data_dir, out_dir):
    """Ivory Coast weekly port arrivals (Abidjan + San Pedro combined), tonnes - the main
    supply leading-indicator, sourced weekly from Reuters-reported exporter estimates."""
    weekly = read_csv(os.path.join(data_dir, "ci_arrivals.csv"))
    monthly = read_csv(os.path.join(data_dir, "ci_arrivals_monthly.csv"))
    weekly_hist = [{
        "week_ending": r["WeekEnding"],
        "tonnes": to_float(r.get("WeeklyTonnes")),
        "tonnes_prior_year": to_float(r.get("WeeklyTonnesPriorYear")),
    } for r in weekly]
    monthly_hist = [{
        "month": r["Month"],
        "tonnes": to_float(r.get("Tonnes")),
        "tonnes_prior_year": to_float(r.get("TonnesPriorYear")),
    } for r in monthly]
    out = {"weekly": weekly_hist, "monthly": monthly_hist}
    write_json(out_dir, "ci_arrivals.json", out)
    return out


def build_macro(data_dir, out_dir):
    rows = read_csv(os.path.join(data_dir, "macro.csv"))
    cols = [c for c in (rows[0].keys() if rows else []) if c != "Date"]
    hist = [dict({"date": r["Date"]}, **{c: to_float(r.get(c)) for c in cols}) for r in rows]
    # same reasoning as ny.csv above: the page only charts the last ~2 years
    write_json(out_dir, "macro_history.json", hist[-560:])
    return hist


def write_json(out_dir, name, obj):
    os.makedirs(out_dir, exist_ok=True)
    with open(os.path.join(out_dir, name), "w", encoding="utf-8") as f:
        json.dump(obj, f, separators=(",", ":"))


def build_summary(london, ny, cot, stocks, ny_stocks, ny_cot, icco_balance, ci_arrivals, macro):
    def prev(rows, idx):
        return rows[idx - 1] if idx - 1 >= 0 else None

    summary = {"generated_at": datetime.now(timezone.utc).isoformat()}

    if london:
        cur, pv = london[-1], prev(london, len(london) - 1)
        summary["london"] = {
            "date": cur["date"], "contract": cur["contract"], "settle": cur["settle"],
            "change": round(cur["settle"] - pv["settle"], 1) if pv and pv["settle"] and cur["settle"] else None,
            "change_pct": pct(cur["settle"], pv["settle"]) if pv else None,
            "m2_contract": cur["m2_contract"], "m2_settle": cur["m2_settle"],
            "m3_contract": cur["m3_contract"], "m3_settle": cur["m3_settle"],
        }
    if ny:
        cur, pv = ny[-1], prev(ny, len(ny) - 1)
        summary["ny"] = {
            # ICE US cocoa futures (Yahoo "CC=F") are quoted in USD per metric ton, same unit
            # family as London's GBP/tonne - no lb/tonne conversion needed for the arb below.
            "date": cur["date"], "close": cur["close"],
            "change": round(cur["close"] - pv["close"], 2) if pv and pv["close"] and cur["close"] else None,
            "change_pct": pct(cur["close"], pv["close"]) if pv else None,
        }
    if cot:
        cur = cot[-1]
        summary["cot"] = {
            "date": cur["date"],
            "managed_money_net": cur["managed_money_net"],
            "producer_merchant_net": cur["producer_merchant_net"],
        }
    if stocks:
        cur, pv = stocks[-1], prev(stocks, len(stocks) - 1)
        summary["stocks"] = {
            "date": cur["date"], "total": cur["total"],
            "change": round(cur["total"] - pv["total"], 0) if pv and pv["total"] and cur["total"] else None,
        }
    if ny_stocks:
        cur, pv = ny_stocks[-1], prev(ny_stocks, len(ny_stocks) - 1)
        summary["ny_stocks"] = {
            "date": cur["date"], "total": cur["total"], "total_tonnes": cur["total_tonnes"],
            "change": round(cur["total"] - pv["total"], 0) if pv and pv["total"] and cur["total"] else None,
        }
    if summary.get("stocks") and summary.get("ny_stocks"):
        # Not the same day necessarily (London/NY reports land at different times) - still a
        # useful combined read, each side labelled with its own as-of date.
        summary["combined_stock_tonnes"] = {
            "total": round(summary["stocks"]["total"] + summary["ny_stocks"]["total_tonnes"], 1),
            "london_date": summary["stocks"]["date"],
            "ny_date": summary["ny_stocks"]["date"],
            "bags_per_tonne": BAGS_PER_TONNE,
        }
    if ny_cot:
        cur = ny_cot[-1]
        summary["ny_cot"] = {
            "date": cur["date"],
            "non_commercial_net": cur["non_commercial_net"],
            "commercial_net": cur["commercial_net"],
        }
    if icco_balance:
        cur = icco_balance[-1]
        summary["icco_balance"] = cur
    if ci_arrivals and ci_arrivals.get("weekly"):
        cur = ci_arrivals["weekly"][-1]
        summary["ci_arrivals"] = cur
    if macro:
        cur = macro[-1]
        summary["fx"] = {"date": cur["date"], "gbpusd": cur.get("GBPUSD"), "dxy": cur.get("DXY")}

    # London - NY arb, both expressed in USD per tonne (NY is already quoted $/tonne;
    # London is GBP/tonne, converted at the day's GBP/USD rate)
    if summary.get("london", {}).get("settle") and summary.get("ny", {}).get("close") and summary.get("fx", {}).get("gbpusd"):
        london_usd_t = summary["london"]["settle"] * summary["fx"]["gbpusd"]
        ny_usd_t = summary["ny"]["close"]
        summary["arb_london_minus_ny_usd_per_tonne"] = round(london_usd_t - ny_usd_t, 1)

    return summary


def main():
    if len(sys.argv) != 3:
        sys.exit("usage: export_site_data.py <data_dir> <repo_dir>")
    data_dir, repo_dir = sys.argv[1], sys.argv[2]
    out_dir = os.path.join(repo_dir, "site", "data")

    london = build_london(data_dir, out_dir)
    ny = build_ny(data_dir, out_dir)
    build_curve(data_dir, out_dir)
    cot = build_cot(data_dir, out_dir)
    stocks = build_stocks(data_dir, out_dir)
    ny_stocks = build_ny_stocks(data_dir, out_dir)
    ny_cot = build_ny_cot(data_dir, out_dir)
    build_origin_differentials(data_dir, out_dir)
    icco_balance = build_icco_balance(data_dir, out_dir)
    ci_arrivals = build_ci_arrivals(data_dir, out_dir)
    macro = build_macro(data_dir, out_dir)

    summary = build_summary(london, ny, cot, stocks, ny_stocks, ny_cot, icco_balance, ci_arrivals, macro)
    write_json(out_dir, "summary.json", summary)

    print(f"export_site_data: wrote {len(os.listdir(out_dir))} files to {out_dir}; "
          f"as_of london={summary.get('london', {}).get('date')} ny={summary.get('ny', {}).get('date')}")


if __name__ == "__main__":
    main()
