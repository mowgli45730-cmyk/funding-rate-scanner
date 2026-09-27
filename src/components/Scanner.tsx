"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AssetRow, ExchangeId, FundingRate, FundingSnapshot, Market } from "@/lib/types";
import { formatPercent } from "@/lib/normalize";

export interface ExchangeView {
  id: ExchangeId;
  name: string;
  logo: { text: string; bg: string; fg: string };
  tradeUrl: string;
  isAffiliate: boolean;
  volume24h: number | null;
  selectionNote: string | null;
}

const compactUsd = (v: number) => (v >= 1e9 ? `$${(v / 1e9).toFixed(1)}B` : `$${Math.round(v / 1e6)}M`);

const AUTO_REFRESH_MS = 30_000;
/** If a refresh returns a snapshot older than this, the server is revalidating: ask again shortly. */
const STALE_AFTER_MS = 8_000;
const FOLLOW_UP_MS = 2_500;

type SortKey = "default" | "asset" | "highest" | "lowest" | ExchangeId;
type SortDir = "asc" | "desc";

function sortValue(row: AssetRow, key: SortKey): number | string | null {
  if (key === "default") return null;
  if (key === "asset") return row.asset;
  if (key === "highest") return row.highest.length ? row.rates[row.highest[0]]!.fundingRate8hPercent : null;
  if (key === "lowest") return row.lowest.length ? row.rates[row.lowest[0]]!.fundingRate8hPercent : null;
  return row.rates[key]?.fundingRate8hPercent ?? null;
}

function compareRows(a: AssetRow, b: AssetRow, key: SortKey, dir: SortDir): number {
  if (key === "default") return 0; // keep the configured order (src/config/assets.ts)
  const va = sortValue(a, key);
  const vb = sortValue(b, key);
  // N/A always sinks to the bottom, whatever the direction.
  if (va === null && vb === null) return a.asset.localeCompare(b.asset);
  if (va === null) return 1;
  if (vb === null) return -1;
  const cmp = typeof va === "string" ? va.localeCompare(vb as string) : (va as number) - (vb as number);
  return dir === "asc" ? cmp : -cmp;
}

function ago(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s} second${s === 1 ? "" : "s"} ago`;
  const m = Math.floor(s / 60);
  return `${m} minute${m === 1 ? "" : "s"} ago`;
}

function countdown(target: number | null, now: number): string {
  if (!target) return "N/A";
  const diff = target - now;
  if (diff <= 0) return "settling…";
  const totalMin = Math.floor(diff / 60_000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return h > 0 ? `${h}h ${String(m).padStart(2, "0")}m` : `${m}m`;
}

function utc(ts: number | null): string {
  if (!ts) return "N/A";
  return new Date(ts).toISOString().replace("T", " ").slice(0, 19) + " UTC";
}

function tone(pct: number | undefined): string {
  if (pct === undefined) return "na";
  if (pct > 0) return "pos";
  if (pct < 0) return "neg";
  return "zero";
}

function basisLabel(r: FundingRate): string {
  return r.rateBasisHours === 8760 ? "annualized" : `per ${r.rateBasisHours}h`;
}

function cellTitle(r: FundingRate, exName: string): string {
  return [
    `${exName} · ${r.symbol}`,
    `8h-equivalent: ${formatPercent(r.fundingRate8hPercent)}`,
    `API value: ${r.apiValue} (${basisLabel(r)})`,
    `Settles every ${r.fundingIntervalHours}h${r.intervalAssumed ? " (interval assumed)" : ""}`,
    `Next funding: ${utc(r.nextFundingTime)}`,
    `Data time: ${utc(r.timestamp)}`,
  ].join("\n");
}

/** Highest / Lowest cell: exchange name(s) + value. "Tie" when every exchange shows the same rate. */
function ExtremeCell({ testId, row, ids, exName, className = "" }: { testId: string; row: AssetRow; ids: ExchangeId[]; exName: Record<ExchangeId, string>; className?: string }) {
  if (ids.length === 0) return <td className={`num ${className}`} data-testid={testId}>N/A</td>;
  const value = formatPercent(row.rates[ids[0]]!.fundingRate8hPercent);
  // Several venues can share the max/min (e.g. the 0.0100 % baseline): show the first + a count, list all on hover.
  // Several venues often share the same rate (e.g. the 0.0100 % default): say "N venues" instead of favouring one.
  const label = row.tie ? "All equal" : ids.length > 1 ? `${ids.length} venues` : exName[ids[0]];
  const title = row.tie ? "All venues show the same rate" : ids.map((id) => exName[id]).join(", ");
  return (
    <td className={`num ${className}`} data-testid={testId} title={title}>
      <span className={`ex ${row.tie ? "tie" : ""}`}>{label}</span>
      <span className="sub">{value}</span>
    </td>
  );
}

export default function Scanner({ initial, exchanges, market = "crypto" }: { initial: FundingSnapshot | null; exchanges: ExchangeView[]; market?: Market }) {
  const [snapshot, setSnapshot] = useState<FundingSnapshot | null>(initial);
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(initial ? null : "Could not load funding data.");
  const [query, setQuery] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("default");
  const [sortDir, setSortDir] = useState<SortDir>("asc");
  const [expanded, setExpanded] = useState<string | null>(null);
  // Start from the snapshot time so server and client render identical HTML (no hydration mismatch).
  const [now, setNow] = useState(() => initial?.fetchedAt ?? 0);
  const inflight = useRef(false);

  const followUp = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refresh = useCallback(async (allowFollowUp = true): Promise<void> => {
    if (inflight.current) return;
    inflight.current = true;
    setLoading(true);
    try {
      const res = await fetch(`/api/v1/funding?market=${market}`, { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as FundingSnapshot;
      setSnapshot(data);
      setFetchError(null);
      // Server served a cached snapshot while fetching fresh data in the background: pick it up.
      if (allowFollowUp && Date.now() - data.fetchedAt > STALE_AFTER_MS) {
        if (followUp.current) clearTimeout(followUp.current);
        followUp.current = setTimeout(() => refresh(false), FOLLOW_UP_MS);
      }
    } catch {
      // Keep showing the last good data; just flag the failure.
      setFetchError("Refresh failed. Showing the last available data.");
    } finally {
      inflight.current = false;
      setLoading(false);
    }
  }, [market]);

  useEffect(() => {
    setNow(Date.now());
    const tick = setInterval(() => setNow(Date.now()), 1000);
    const auto = setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, AUTO_REFRESH_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    if (!initial) refresh();
    return () => {
      clearInterval(tick);
      clearInterval(auto);
      if (followUp.current) clearTimeout(followUp.current);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh, initial]);

  const exName = useMemo(() => Object.fromEntries(exchanges.map((e) => [e.id, e.name])) as Record<ExchangeId, string>, [exchanges]);

  const rows = useMemo(() => {
    if (!snapshot) return [];
    const q = query.trim().toUpperCase();
    return [...snapshot.rows].filter((r) => !q || r.asset.includes(q) || (r.label ?? "").toUpperCase().includes(q)).sort((a, b) => compareRows(a, b, sortKey, sortDir));
  }, [snapshot, query, sortKey, sortDir]);

  const onSort = (key: SortKey) => {
    if (key === sortKey) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortKey(key);
      setSortDir(key === "asset" ? "asc" : "desc");
    }
  };

  const ariaSort = (key: SortKey) => (sortKey === key ? (sortDir === "asc" ? "ascending" : "descending") : "none");
  const arrow = (key: SortKey) => (sortKey === key ? (sortDir === "asc" ? "▲" : "▼") : "");

  const down = snapshot?.exchanges.filter((e) => !e.ok) ?? [];

  return (
    <section className="scanner" aria-label="Funding rate table">
      <div className="toolbar">
        <label className="search">
          <span className="sr-only">{market === "tradfi" ? "Search an asset" : "Search a crypto"}</span>
          <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16">
            <path fill="currentColor" d="M10 4a6 6 0 1 1 0 12 6 6 0 0 1 0-12Zm0-2a8 8 0 1 0 4.9 14.3l5.4 5.4 1.4-1.4-5.4-5.4A8 8 0 0 0 10 2Z" />
          </svg>
          <input
            type="search"
            placeholder={market === "tradfi" ? "Search an asset (e.g. Gold)" : "Search a crypto (e.g. BTC)"}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            data-testid="search"
          />
        </label>

        <label className="sort-select">
          <span className="sr-only">Sort by</span>
          <select
            value={`${sortKey}:${sortDir}`}
            onChange={(e) => {
              const [k, d] = e.target.value.split(":") as [SortKey, SortDir];
              setSortKey(k);
              setSortDir(d);
            }}
            data-testid="sort-select"
          >
            <option value="default:asc">Default order</option>
            <option value="asset:asc">Asset A→Z</option>
            <option value="asset:desc">Asset Z→A</option>
            <option value="highest:desc">Highest rate ↓</option>
            <option value="highest:asc">Highest rate ↑</option>
            <option value="lowest:asc">Lowest rate ↑</option>
            <option value="lowest:desc">Lowest rate ↓</option>
            {exchanges.map((e) => (
              <Fragment key={e.id}>
                <option value={`${e.id}:desc`}>{e.name} rate ↓</option>
                <option value={`${e.id}:asc`}>{e.name} rate ↑</option>
              </Fragment>
            ))}
          </select>
        </label>

        <div className="updated" aria-live="polite">
          <span className={`dot ${loading ? "busy" : ""}`} aria-hidden="true" />
          <span data-testid="last-updated">
            {snapshot ? `Last updated: ${ago(now - snapshot.fetchedAt)}` : "Last updated: N/A"}
          </span>
          <button type="button" onClick={() => refresh()} disabled={loading} className="refresh" data-testid="refresh">
            {loading ? "Refreshing…" : "Refresh"}
          </button>
        </div>
      </div>

      {fetchError && <p className="alert" role="status">{fetchError}</p>}
      {down.length > 0 && (
        <p className="alert" role="status" data-testid="down-notice">
          {down.map((e, i) => (
            <span key={e.exchange} data-testid={`down-${e.exchange}`}>
              {i > 0 && (i === down.length - 1 ? " and " : ", ")}
              {exName[e.exchange]}
            </span>
          ))}{" "}
          {down.length === 1 ? "is" : "are"} temporarily unavailable.
          {down.length < exchanges.length ? " Other exchanges are unaffected." : " Please try again in a moment."}
        </p>
      )}

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th aria-sort={ariaSort("asset")} className="col-asset">
                <button type="button" onClick={() => onSort("asset")}>Asset <i>{arrow("asset")}</i></button>
              </th>
              {/* Mobile only: Highest / Lowest right after the asset, so the answer is visible without scrolling. */}
              <th className="num m-only">Highest</th>
              <th className="num m-only">Lowest</th>
              {exchanges.map((e) => (
                <th key={e.id} aria-sort={ariaSort(e.id)} className="num">
                  <button type="button" onClick={() => onSort(e.id)} data-testid={`sort-${e.id}`}>
                    <span className="logo" style={{ background: e.logo.bg, color: e.logo.fg }} aria-hidden="true">{e.logo.text}</span>
                    {e.name} <i>{arrow(e.id)}</i>
                  </button>
                  <a
                    className="trade"
                    href={e.tradeUrl}
                    target="_blank"
                    rel={e.isAffiliate ? "sponsored noopener noreferrer" : "noopener noreferrer"}
                    data-testid={`trade-${e.id}`}
                  >
                    Trade ↗
                  </a>
                  {e.volume24h !== null && (
                    <span className="vol" title={e.selectionNote ?? undefined} data-testid={`vol-${e.id}`}>
                      24h vol {compactUsd(e.volume24h)}
                    </span>
                  )}
                </th>
              ))}
              <th aria-sort={ariaSort("highest")} className="num d-only">
                <button type="button" onClick={() => onSort("highest")} data-testid="sort-highest">Highest <i>{arrow("highest")}</i></button>
              </th>
              <th aria-sort={ariaSort("lowest")} className="num d-only">
                <button type="button" onClick={() => onSort("lowest")} data-testid="sort-lowest">Lowest <i>{arrow("lowest")}</i></button>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const open = expanded === row.asset;
              return (
                <Fragment key={row.asset}>
                  <tr data-testid={`row-${row.asset}`} className={open ? "open" : ""}>
                    <th scope="row" className="col-asset">
                      <button type="button" onClick={() => setExpanded(open ? null : row.asset)} aria-expanded={open} title="Show details">
                        {row.label ?? row.asset} <span className="chev" aria-hidden="true">{open ? "−" : "+"}</span>
                      </button>
                    </th>
                    <ExtremeCell className="m-only" testId={`m-hi-${row.asset}`} row={row} ids={row.highest} exName={exName} />
                    <ExtremeCell className="m-only" testId={`m-lo-${row.asset}`} row={row} ids={row.lowest} exName={exName} />
                    {exchanges.map((e) => {
                      const r = row.rates[e.id];
                      const status = snapshot?.exchanges.find((s) => s.exchange === e.id);
                      const why = !status?.ok || status.unavailableAssets.includes(row.asset) ? `${e.name} data temporarily unavailable` : `Not listed on ${e.name}`;
                      // Highlight only a unique highest / lowest venue, so the table stays readable when many tie.
                      const hi = !row.tie && row.highest.length === 1 && row.highest[0] === e.id;
                      const lo = !row.tie && row.lowest.length === 1 && row.lowest[0] === e.id;
                      return (
                        <td key={e.id} className="num" data-testid={`cell-${row.asset}-${e.id}`} title={r ? cellTitle(r, e.name) : why}>
                          <span className={`rate ${tone(r?.fundingRate8hPercent)} ${hi ? "is-hi" : ""} ${lo ? "is-lo" : ""}`}>
                            {r ? formatPercent(r.fundingRate8hPercent) : "N/A"}
                          </span>
                          {r && (
                            <span className="sub">
                              {r.proxy && <b className="badge proxy" title={`This venue lists a proxy, not the exact asset: ${r.proxy}`}>{r.proxy.startsWith("ETF") ? "ETF" : "IDX"}</b>}
                              {r.fundingIntervalHours !== 8 && <b className="badge">{r.fundingIntervalHours}h</b>}
                              {r.intervalAssumed && <b className="badge" title="Funding interval could not be read from the API; 8h assumed">8h?</b>}
                              {r.nextFundingTime ? countdown(r.nextFundingTime, now) : <span title="This venue's API does not publish the next funding time">—</span>}
                            </span>
                          )}
                        </td>
                      );
                    })}
                    <ExtremeCell className="d-only" testId={`hi-${row.asset}`} row={row} ids={row.highest} exName={exName} />
                    <ExtremeCell className="d-only" testId={`lo-${row.asset}`} row={row} ids={row.lowest} exName={exName} />
                  </tr>
                  {open && (
                    <tr className="details">
                      <td colSpan={exchanges.length + 5}>
                        <dl>
                          {exchanges.map((e) => {
                            const r = row.rates[e.id];
                            return (
                              <div key={e.id} className="detail">
                                <dt>{e.name}</dt>
                                {r ? (
                                  <dd>
                                    <span>Symbol: {r.symbol}{r.proxy ? ` (${r.proxy})` : ""}</span>
                                    <span>API value: {r.apiValue} ({basisLabel(r)})</span>
                                    <span>Settles every {r.fundingIntervalHours}h{r.intervalAssumed ? " (interval assumed)" : ""}</span>
                                    <span>8h-equivalent: {formatPercent(r.fundingRate8hPercent)}</span>
                                    <span>Next funding: {utc(r.nextFundingTime)}</span>
                                    <span>Updated: {utc(r.timestamp)}</span>
                                  </dd>
                                ) : (
                                  <dd><span>N/A</span></dd>
                                )}
                              </div>
                            );
                          })}
                        </dl>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
            {snapshot && rows.length === 0 && (
              <tr>
                <td colSpan={exchanges.length + 5} className="empty" data-testid="empty">
                  No asset matches “{query}”.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <p className="legend">
        All rates are converted to an <strong>8-hour</strong> basis so venues are directly comparable (venues settle every
        1h, 2h, 4h or 8h, and some APIs report hourly, 8h or annualized values). The badge (<b className="badge">1h</b>,{" "}
        <b className="badge">4h</b>…) shows how often a venue settles; the time is the countdown to the next settlement.
        Tap an asset to see the exact API value, settlement interval and data timestamp. Positive = longs pay shorts.
        {market === "tradfi" && (
          <>
            {" "}
            <b className="badge proxy">ETF</b> = the venue lists an ETF (SPY for the S&amp;P 500, QQQ for the Nasdaq-100) instead of the
            index; <b className="badge proxy">IDX</b> = TradeXYZ&apos;s own XYZ U.S. 100 index. Funding stays comparable, the
            underlying is not strictly identical. When US markets are closed (weekends, holidays) many venues pause or zero out
            funding.
          </>
        )}
      </p>
    </section>
  );
}
