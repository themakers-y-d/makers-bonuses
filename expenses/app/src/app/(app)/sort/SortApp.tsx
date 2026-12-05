"use client";

import { useMemo, useState, useTransition } from "react";
import { BackHome } from "@/components/BackHome";
import { guardTap } from "@/lib/tap-guard";
import { toast } from "sonner";
import { formatShekels } from "@/lib/expenses";
import type { SortGroup } from "@/lib/sort";
import { categorizeRows, moveBackToPersonal, moveToBusiness, uncategorizeRows } from "../actions";
import { safe } from "@/lib/safe";

// ── /sort — one card per merchant, biggest first ────────────────────────────
// One tap on the suggestion (what the owner used for that merchant before) or on
// a category files every charge in the card. Each tap can be undone from the
// toast. Transfers come last, one card per transfer.

const TOP = 6;

function d(iso: string): string {
  return `${Number(iso.slice(8, 10))}.${Number(iso.slice(5, 7))}`;
}

export function SortApp({ groups, categories }: { groups: SortGroup[]; categories: string[] }) {
  const [gone, setGone] = useState<Set<string>>(new Set());
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [, start] = useTransition();

  const left = useMemo(() => groups.filter((g) => !gone.has(g.key)), [groups, gone]);
  const total = left.reduce((s, g) => s + g.total, 0);
  const rows = left.reduce((s, g) => s + g.count, 0);
  const firstTransfer = left.findIndex((g) => g.transfer);

  const back = (key: string) =>
    setGone((s) => {
      const n = new Set(s);
      n.delete(key);
      return n;
    });

  function file(g: SortGroup, category: string) {
    if (!guardTap()) return;
    // The card leaves at once; it comes back only if the server says no.
    setGone((s) => new Set(s).add(g.key));
    setOpenKey(null);
    start(async () => {
      const res = await safe(() => categorizeRows(g.ids, category, g.transfer ? null : g.vendor));
      if (!res.ok) {
        back(g.key);
        toast.error(res.error);
        return;
      }
      const mem = res.mem;
      toast.success(`${g.vendor}: ${res.n === 1 ? "חיוב אחד" : `${res.n} חיובים`} סווגו כ${category}${mem ? ", ונזכור את זה" : ""}`, {
        duration: 12000,
        action: {
          label: "בטל",
          onClick: () =>
            start(async () => {
              const u = await safe(() => uncategorizeRows(g.ids, category, mem));
              if (!u.ok) {
                toast.error(u.error);
                return;
              }
              setGone((s) => {
                const n = new Set(s);
                n.delete(g.key);
                return n;
              });
              toast.success("בוטל");
            }),
        },
      });
    });
  }

  function business(g: SortGroup) {
    if (!guardTap()) return;
    setGone((s) => new Set(s).add(g.key));
    start(async () => {
      const res = await safe(() => moveToBusiness(g.ids));
      if (!res.ok) {
        back(g.key);
        toast.error(res.error);
        return;
      }
      toast.success(`${g.vendor} עבר לעסקי ומחכה במערכת הכספים לסיווג ולאחוז המוכר`, {
        duration: 12000,
        action: {
          label: "בטל",
          onClick: () =>
            start(async () => {
              const u = await safe(() => moveBackToPersonal(g.ids, res.wasConfirmed));
              if (!u.ok) {
                toast.error(u.error);
                return;
              }
              setGone((s) => {
                const n = new Set(s);
                n.delete(g.key);
                return n;
              });
              toast.success("בוטל");
            }),
        },
      });
    });
  }

  return (
    <div className="xp-page">
      <BackHome />
      <section className="xp-card st-head">
        <h1 className="xp-h2">מיון הוצאות בלי סיווג</h1>
        {left.length > 0 ? (
          <p className="num">
            נשארו {rows} הוצאות אישיות, {formatShekels(total)}. לחיצה אחת מסווגת את כל החיובים מאותו מקום, ומהחודש הבא
            {'המקום הזה יסווג לבד, גם בכרטיס העסקי. מקום שהוא בעצם עסקי: "זה עסקי", והוא עובר למערכת הכספים.'}
          </p>
        ) : (
          <p>הכל מסווג. מעכשיו התקציבים והפילוח רואים את כל ההוצאות.</p>
        )}
      </section>

      {left.map((g, i) => {
        const open = openKey === g.key;
        const chips = open ? categories : categories.filter((c) => c !== g.suggest).slice(0, TOP);
        return (
          <div key={g.key} className="st-wrap">
            {i === firstTransfer && (
              <p className="st-sec">העברות בביט ובפייבוקס. כל אחת לאדם אחר, אז ממיינים אחת-אחת ולא זוכרים.</p>
            )}
            <section className="xp-card st-card" style={{ animationDelay: `${Math.min(i, 8) * 40}ms` }}>
              <div className="st-top">
                <span className="xp-rowtext">
                  <span className="xp-vendor">{g.vendor}</span>
                  <span className="xp-meta num">
                    {g.count === 1 ? d(g.from) : `${g.count} חיובים · ${d(g.from)} עד ${d(g.to)}`}
                  </span>
                </span>
                <span className="xp-amt num">{formatShekels(g.total)}</span>
              </div>
              {g.suggest && (
                <button type="button" className="xp-act primary st-sug" onClick={() => file(g, g.suggest!)}>
                  כמו בפעם הקודמת: {g.suggest}
                </button>
              )}
              <div className="xp-chips">
                {chips.map((c) => (
                  <button key={c} type="button" className="xp-chip" onClick={() => file(g, c)}>
                    {c}
                  </button>
                ))}
              </div>
              <div className="st-more">
                {categories.length > TOP + (g.suggest ? 1 : 0) && (
                  <button type="button" className="xp-chip ghost" onClick={() => setOpenKey(open ? null : g.key)}>
                    {open ? "פחות סיווגים" : "עוד סיווגים"}
                  </button>
                )}
                <button type="button" className="xp-chip ghost" onClick={() => business(g)}>
                  זה עסקי
                </button>
              </div>
            </section>
          </div>
        );
      })}
    </div>
  );
}
