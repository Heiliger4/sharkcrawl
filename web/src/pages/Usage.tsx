import { useEffect, useState } from "react";
import { api, UsageReport } from "../lib/api";
import { isAdmin } from "../lib/store";
import { Icon } from "../ui/icons";
import { Empty } from "../ui/kit";
import { Seg } from "./parts";

const fmt = (n: number) => (n >= 1_000_000_000 ? "Unlimited" : n.toLocaleString());

export function Usage() {
  const admin = isAdmin();
  const [scope, setScope] = useState<"mine" | "all">("mine");
  const [days, setDays] = useState(30);
  const [data, setData] = useState<UsageReport | null>(null);
  useEffect(() => {
    setData(null);
    api<UsageReport>(`/api/usage?days=${days}${scope === "all" ? "&all=1" : ""}`).then(setData);
  }, [scope, days]);

  return (
    <>
      <div className="page-head">
        <div>
          <span className="label">Usage</span>
          <h1 style={{ marginTop: 8 }}>Credits and tokens</h1>
          <p className="sub">Every API call costs credits, counted per key and per person each month. It's free; limits only apply if an admin sets them.</p>
        </div>
        <div className="actions" style={{ marginTop: 0 }}>
          {admin && (
            <Seg
              value={scope}
              onChange={(v) => setScope(v as "mine" | "all")}
              options={[
                { value: "mine", label: "Mine" },
                { value: "all", label: "Everyone" },
              ]}
            />
          )}
          <Seg
            value={String(days)}
            onChange={(v) => setDays(Number(v))}
            options={[
              { value: "7", label: "7 days" },
              { value: "30", label: "30 days" },
              { value: "90", label: "90 days" },
            ]}
          />
        </div>
      </div>
      {!data ? (
        <p className="muted">Loading…</p>
      ) : (
        <div className="stack" style={{ maxWidth: 1200 }}>
          <div className="stat-cards">
            <div className="stat-card highlight">
              <span className="stat-label">Credits this month</span>
              <b className="stat-value">{data.month.credits.toLocaleString()}</b>
              <span className="stat-note">{data.month.limit != null ? `of ${data.month.limit.toLocaleString()} allowed` : "No monthly limit"}</span>
            </div>
            <div className="stat-card">
              <span className="stat-label">Tokens this month</span>
              <b className="stat-value">{data.month.tokens.toLocaleString()}</b>
              <span className="stat-note">Read and written by the models</span>
            </div>
            <div className="stat-card">
              <span className="stat-label">Calls this month</span>
              <b className="stat-value">{data.month.calls.toLocaleString()}</b>
              <span className="stat-note">That cost credits</span>
            </div>
            <div className="stat-card">
              <span className="stat-label">Remaining</span>
              <b className="stat-value">{data.month.limit != null ? fmt(Math.max(0, data.month.limit - data.month.credits)) : "Unlimited"}</b>
              <span className="stat-note">Resets {new Date(data.month.end).toLocaleDateString(undefined, { day: "numeric", month: "short" })}</span>
            </div>
          </div>

          <section className="card">
            <div className="card-head">
              <div>
                <span className="label">Credits per day</span>
                <h2 style={{ marginTop: 6 }}>Last {data.days} days</h2>
              </div>
            </div>
            <DailyChart daily={data.daily} days={data.days} />
          </section>

          <div className="two-col">
            <Breakdown title="By key" rows={data.byKey.map((k) => ({ label: k.name ?? "Deleted key", sub: k.project ?? "", ...k }))} />
            <Breakdown title="By endpoint" rows={data.byEndpoint.map((e) => ({ label: `/${e.endpoint}`, sub: "", ...e }))} />
          </div>
          {scope === "all" && <Breakdown title="By user" rows={data.byUser.map((u) => ({ label: u.username ?? "Deleted user", sub: u.credit_limit != null ? `limit ${u.credit_limit.toLocaleString()}/mo` : "no limit", ...u }))} />}

          <section className="card form-grid">
            <span className="label">What costs credits</span>
            <div className="cost-grid">
              <div>
                <b>{data.costs.page}</b>
                <span>per page scraped, crawled or batch-scraped</span>
              </div>
              <div>
                <b>+{data.costs.json}</b>
                <span>per page when a model fills JSON or a summary</span>
              </div>
              <div>
                <b>{data.costs.map}</b>
                <span>per map of a site</span>
              </div>
              <div>
                <b>{data.costs.extractUrl}</b>
                <span>per address read by /extract</span>
              </div>
            </div>
            <p className="small muted">
              Over a monthly limit, calls answer 402 (insufficient credits). Each key also has a rate limit, {data.default_rate_limit} requests per minute by default, answered with 429.
            </p>
          </section>
        </div>
      )}
    </>
  );
}

function DailyChart({ daily, days }: { daily: UsageReport["daily"]; days: number }) {
  const map = new Map(daily.map((d) => [d.day, d]));
  const list = Array.from({ length: days }, (_, i) => {
    const d = new Date(Date.now() - (days - 1 - i) * 86400_000).toISOString().slice(0, 10);
    return { day: d, credits: map.get(d)?.credits ?? 0, calls: map.get(d)?.calls ?? 0, tokens: map.get(d)?.tokens ?? 0 };
  });
  const max = Math.max(1, ...list.map((d) => d.credits));
  if (!daily.length) return <Empty icon="bolt" title="No usage yet" text="Credits show up here once an app calls the API with a key." />;
  return (
    <div className="chart" role="img" aria-label={`Credits per day over the last ${days} days`}>
      <div className="chart-bars">
        {list.map((d) => (
          <div key={d.day} className="chart-col" title={`${d.day}: ${d.credits} credits, ${d.calls} calls, ${d.tokens.toLocaleString()} tokens`}>
            <span className="chart-bar" style={{ height: `${Math.max(d.credits ? 4 : 0, (d.credits / max) * 100)}%` }} />
          </div>
        ))}
      </div>
      <div className="chart-axis">
        <span>{list[0].day}</span>
        <span>max {max.toLocaleString()} / day</span>
        <span>{list[list.length - 1].day}</span>
      </div>
    </div>
  );
}

function Breakdown({ title, rows }: { title: string; rows: { label: string; sub: string; credits: number; tokens: number; calls: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.credits));
  return (
    <section className="card flush">
      <div className="card-head pad">
        <h2>{title}</h2>
      </div>
      {rows.length ? (
        <table className="data-table">
          <thead>
            <tr>
              <th className="plain">Name</th>
              <th className="plain">Credits</th>
              <th className="plain">Tokens</th>
              <th className="plain">Calls</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} style={{ cursor: "default" }}>
                <td className="first">
                  {r.label}
                  {r.sub && <div className="small muted">{r.sub}</div>}
                </td>
                <td style={{ minWidth: 160 }}>
                  <b className="mono">{r.credits.toLocaleString()}</b>
                  <div className="bar" style={{ marginTop: 6 }}>
                    <span style={{ width: `${(r.credits / max) * 100}%` }} />
                  </div>
                </td>
                <td className="mono">{r.tokens.toLocaleString()}</td>
                <td className="mono">{r.calls.toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="small muted" style={{ padding: 20 }}>
          <Icon name="info" size={14} /> Nothing yet.
        </p>
      )}
    </section>
  );
}
