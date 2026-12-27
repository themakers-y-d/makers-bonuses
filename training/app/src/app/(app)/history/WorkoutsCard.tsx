"use client";

import { useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import type { SessionLog } from "@/lib/progress";
import { Words, stripes } from "../rooms";
import { dayMonth, monthLabel, workoutsCount } from "./format";
import { OlderFailed } from "./ProgressCard";
import { type HistoryData, WorkoutRow } from "./WorkoutRow";

// ── Every workout, month by month ────────────────────────────────────────────
// The latest month is open, the rest are one line each, so three years stay a
// short page. Older years are read only when asked for.

const MONTHS_SHOWN = 6;

export function WorkoutsCard({
  logs,
  since,
  today,
  loading,
  failed,
  onLoadOlder,
  onLift,
  fix,
}: {
  logs: SessionLog[]; // newest first
  since: string | null; // set while older years are not loaded
  today: string;
  loading: boolean;
  failed: boolean;
  onLoadOlder: () => void;
  onLift: (name: string) => void;
  fix: HistoryData;
}) {
  const months = useMemo(() => {
    const out: { key: string; logs: SessionLog[] }[] = [];
    for (const l of logs) {
      const key = l.session.session_date.slice(0, 7);
      if (out[out.length - 1]?.key !== key) out.push({ key, logs: [] });
      out[out.length - 1].logs.push(l);
    }
    return out;
  }, [logs]);
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const [shown, setShown] = useState(MONTHS_SHOWN);
  const [openId, setOpenId] = useState<string | null>(null);

  return (
    <section className="hx-sec">
      <h2 className="hx-h rx-cas">כל האימונים</h2>
      {months.length === 0 && <p className="hx-text">עוד לא נרשם אימון. הסט הראשון שיסומן יופיע כאן.</p>}
      {months.slice(0, shown).map((m, i) => {
        const open = toggled[m.key] ?? i === 0;
        const n = m.logs.filter((l) => l.done > 0).length;
        return (
          <div key={m.key} className="hx-month">
            <button type="button" className="hx-month-head" aria-expanded={open} onClick={() => setToggled((t) => ({ ...t, [m.key]: !open }))}>
              <span className="rx-cas"><Words>{monthLabel(m.key)}</Words></span>
              <span className="hx-small hx-grow">{n > 0 ? workoutsCount(n) : "בלי סטים מסומנים"}
                {since?.slice(0, 7) === m.key ? ` מאז ${dayMonth(since, today)}` : ""}</span>
              <ChevronDown size={24} className={open ? "hx-chev open" : "hx-chev"} />
              {/* A closed month is its prints, seen from far away. */}
              {!open && n > 0 && (
                <span className="hx-reel" aria-hidden="true">
                  {[...m.logs].reverse().map((l) =>
                    l.done > 0 ? <i key={l.session.id} style={{ backgroundImage: stripes(fix.prints.get(l.session.id)!, "done") }} /> : null,
                  )}
                </span>
              )}
            </button>
            {open &&
              m.logs.map((l) => (
                <WorkoutRow
                  key={l.session.id}
                  log={l}
                  open={openId === l.session.id}
                  onToggle={() => setOpenId(openId === l.session.id ? null : l.session.id)}
                  onLift={onLift}
                  fix={fix}
                />
              ))}
          </div>
        );
      })}
      {months.length > shown ? (
        <button type="button" className="hx-more" onClick={() => setShown((s) => s + 12)}>
          עוד {months.length - shown === 1 ? "חודש אחד" : `${months.length - shown} חודשים`}
          <ChevronDown size={18} className="hx-chev" />
        </button>
      ) : failed ? (
        <OlderFailed onRetry={onLoadOlder} />
      ) : since ? (
        <button type="button" className="rx-btn" disabled={loading} onClick={onLoadOlder}>
          {loading ? "טוען" : "להביא עוד שנה אחורה"}
        </button>
      ) : null}
    </section>
  );
}
