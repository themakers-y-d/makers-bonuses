"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import type { LiftRecord } from "@/lib/progress";
import type { TrainingPr } from "@/lib/training";
import type { Look } from "@/lib/kinds";
import { Glyph, Words } from "../rooms";
import { count, dayMonth, recordValue } from "./format";
import { PrPanel } from "./PrPanel";

// ── Records ──────────────────────────────────────────────────────────────────
// Read from the marked sets, so nothing has to be typed. Typing stays possible
// for a lift done outside the app, folded behind one button.

const FOLDED = 5;

export function RecordsCard({
  look,
  records,
  prs,
  graphed,
  today,
  since,
  onLift,
}: {
  look: (name: string) => Look;
  records: LiftRecord[];
  prs: TrainingPr[];
  graphed: Set<string>;
  today: string;
  since: string | null; // set while older years are not loaded
  onLift: (name: string) => void;
}) {
  const [all, setAll] = useState(false);
  const shown = all ? records : records.slice(0, FOLDED);

  return (
    <section className="hx-sec">
      <h2 className="hx-h rx-cas">שיאים</h2>
      {since && records.length > 0 && <p className="hx-small">מאז {dayMonth(since, today)}, וגם מה שנרשם ידנית</p>}
      {records.length === 0 ? (
        <p className="hx-text">השיאים נאספים לבד מכל סט שמסמנים.</p>
      ) : (
        <div className="hx-records">
          {shown.map((r) => {
            const v = recordValue(r);
            const { kind, world } = look(r.name);
            const body = (
              <>
                <Glyph kind={kind} kg={r.kg} ink={world} />
                <span className="rx-n hx-record" data-long={v.main.length > 3 ? "" : undefined}>{v.main}</span>
                <span className="hx-dose">
                  {v.unit} {v.reps}
                </span>
                <span className="rx-cas"><Words>{r.name}</Words></span>
                <span className="hx-small">
                  {dayMonth(r.date, today)} · {r.manual ? "נרשם ידנית" : r.source}
                </span>
              </>
            );
            return graphed.has(r.name) ? (
              <button key={r.name} type="button" className="hx-rec rx-deep" data-rw={world} onClick={() => onLift(r.name)}>
                {body}
              </button>
            ) : (
              <div key={r.name} className="hx-rec rx-deep" data-rw={world}>
                {body}
              </div>
            );
          })}
        </div>
      )}
      {records.length > FOLDED && (
        <button type="button" className="hx-more" aria-expanded={all} onClick={() => setAll((a) => !a)}>
          {all ? "פחות" : `עוד ${count(records.length - FOLDED, "שיא אחד", "שיאים")}`}
          <ChevronDown size={18} className={all ? "hx-chev open" : "hx-chev"} />
        </button>
      )}
      <PrPanel prs={prs} names={Array.from(graphed)} today={today} />
    </section>
  );
}
