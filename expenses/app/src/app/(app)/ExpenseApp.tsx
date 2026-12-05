"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { ChevronDown, ChevronLeft, Copy, Pencil, Trash2 } from "lucide-react";
import { normalizeVendor } from "@/lib/sort";
import {
  MATCHABLE,
  PAYS,
  formatShekels,
  parsePay,
  shekelsToAgorot,
  type Category,
  type InboxItem,
  type Pay,
  type PhoneRow,
  type Scope,
} from "@/lib/expenses";
import type { NeedsYou } from "@/lib/expenses-server";
import { BOOKS_START } from "@/lib/start";
import type { EditExpense } from "./actions";
import {
  acceptCaptured,
  addCategory,
  addExpense,
  confirmReview,
  updateExpense,
  deleteExpense,
  dismissCaptured,
  undoAcceptCaptured,
  undoDismissCaptured,
  linkToCard,
  notOnCard,
  reviewToBusiness,
  undoConfirmReview,
  undoReviewToBusiness,
  unlink,
} from "./actions";
import type { MonthPicture } from "@/lib/month";
import { guardTap, tapLocked } from "@/lib/tap-guard";
import { isNet, safe } from "@/lib/safe";
import { clearDraft, DRAFT_KEY, newId, OUTBOX_KEY, readOutbox, writeOutbox, type OutItem } from "@/lib/outbox";

export interface ReviewItem {
  id: string;
  occurred_at: string;
  vendor: string | null;
  category: string | null;
  amount_gross: number;
}

// How many categories the sheet shows before "עוד".
const TOP_CATS = 6;

// ── Makeover v2 (03.12.2026) ────────────────────────────────────────────────
// Same data, same server actions, same matching. Only the experience changed:
// a live month hero, a bottom sheet with a real number pad (no iOS keyboard
// jump), two steps (how much, then on what), a save celebration, a category
// breakdown and a feed with a one-tap "again".

const SCOPES: { key: Scope; label: string }[] = [
  { key: "personal", label: "אישי" },
  { key: "business", label: "עסקי" },
];

const LAST_KEY = "xp-last"; // remembers scope + pay between visits
const WEEKDAY = ["א", "ב", "ג", "ד", "ה", "ו", "ש"];

function shiftKey(key: string, days: number): string {
  const d = new Date(`${key}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function dayLabel(key: string, today: string): string {
  if (key === today) return "היום";
  if (key === shiftKey(today, -1)) return "אתמול";
  const wd = WEEKDAY[new Date(`${key}T00:00:00Z`).getUTCDay()];
  const [, m, d] = key.split("-");
  return `יום ${wd}׳ · ${Number(d)}.${Number(m)}`;
}

// A card that was tapped leaves the screen. If focus was on it (VoiceOver, a
// keyboard), it lands on its section's heading instead of the top of the page;
// a finger tap, which leaves focus nowhere in particular, is not moved.
function landFocus(id: string) {
  setTimeout(() => {
    const a = document.activeElement;
    if (a && a !== document.body && a.isConnected) return;
    (document.getElementById(id) ?? document.querySelector<HTMLElement>("main h1"))?.focus({ preventScroll: true });
  }, 30);
}

// The month's last day: the budget sums the whole calendar month.
function monthEnd(today: string): string {
  const [y, m] = today.split("-").map(Number);
  return `${today.slice(0, 7)}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
}

function shortDate(key: string): string {
  const [, m, d] = key.split("-");
  return `${Number(d)}.${Number(m)}`;
}

// "14:32", or "אתמול 14:32" / "2.12 14:32", always in Israel time.
function tapTime(ts: string, today: string): string {
  const d = new Date(ts);
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(d);
  const hm = new Intl.DateTimeFormat("he-IL", { timeZone: "Asia/Jerusalem", hour: "2-digit", minute: "2-digit" }).format(d);
  if (day === today) return hm;
  if (day === shiftKey(today, -1)) return `אתמול ${hm}`;
  return `${shortDate(day)} ${hm}`;
}

function buzz(ms = 8) {
  try {
    navigator.vibrate?.(ms);
  } catch {}
}

// Counts a number up/down to its new value, so a save is felt in the total.
function useCountUp(target: number, ms = 650): number {
  const [shown, setShown] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    const start = performance.now();
    const a = from.current;
    if (a === target) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    const tick = (t: number) => {
      const p = reduce ? 1 : Math.min(1, (t - start) / ms);
      const eased = 1 - Math.pow(1 - p, 3);
      setShown(Math.round(a + (target - a) * eased));
      if (p < 1) raf = requestAnimationFrame(tick);
      else from.current = target;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return shown;
}

type Draft = { amount: string; vendor: string; scope: Scope; pay: Pay; category: string | null };

export function ExpenseApp({
  today,
  rows,
  categories,
  decisions,
  cardById,
  linkedNow,
  inbox,
  applePayOn,
  cashFailed = false,
  known = {},
  loose = { count: 0, total: 0 },
  month = null,
  personalDays = null,
  personalSpent = null,
  review = [],
  bizReview = 0,
  loadFailed = false,
}: {
  today: string;
  rows: PhoneRow[];
  categories: Category[];
  decisions: NeedsYou[];
  cardById: Record<string, { vendor: string | null; date: string }>;
  linkedNow: number;
  inbox: InboxItem[];
  applePayOn: boolean;
  cashFailed?: boolean;
  known?: Record<string, { scope: Scope; category: string }>;
  loose?: { count: number; total: number };
  month?: MonthPicture | null;
  personalDays?: Record<string, number> | null;
  personalSpent?: number | null; // personal this month, every source (null = that read failed)
  review?: ReviewItem[];
  bizReview?: number;
  loadFailed?: boolean;
}) {
  // ── sheet + form state ──
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<1 | 2>(1);
  const [done, setDone] = useState(false);
  const [amount, setAmount] = useState("");
  const [vendor, setVendor] = useState("");
  const [scope, setScope] = useState<Scope>("personal");
  const [pay, setPay] = useState<Pay>("card");
  const [category, setCategory] = useState<string | null>(null);
  const [autoCat, setAutoCat] = useState<string | null>(null);
  const [date, setDate] = useState(today);
  const [note, setNote] = useState("");
  const [more, setMore] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  // When the sheet is finishing an Apple Pay tap, its inbox id (amount fixed).
  const [inboxId, setInboxId] = useState<string | null>(null);
  // Editing an existing entry: its id, and whether it is linked to a charge
  // (then amount, date and side follow the charge).
  const [edit, setEdit] = useState<{ id: string; linked: boolean; prev: EditExpense } | null>(null);
  // ── expenses saved with no signal (see lib/outbox) ──
  const [outbox, setOutbox] = useState<OutItem[]>([]);
  const outboxRef = useRef<OutItem[]>([]);
  const sending = useRef(false);
  const [sendingNow, setSendingNow] = useState(false);
  // Every change starts from what is stored right now, not from this
  // window's copy, so a second window never drops what the first one added.
  const changeOut = (fn: (items: OutItem[]) => OutItem[]) => {
    const items = fn(readOutbox());
    outboxRef.current = items;
    writeOutbox(items);
    setOutbox(items);
  };
  const dropOut = (id: string) => changeOut((xs) => xs.filter((x) => x.clientId !== id));
  function pushOutbox(item: OutItem) {
    changeOut((xs) => [...xs.filter((x) => x.clientId !== item.clientId), item]);
  }
  async function flushOutbox(manual = false) {
    if (sending.current) return;
    const todo = outboxRef.current.filter((x) => !x.error);
    if (!todo.length) return;
    sending.current = true;
    setSendingNow(true);
    let sent = 0;
    try {
      for (const item of todo) {
        // Still waiting? It may have left while an earlier one was sending (the
        // screen showed it saved, and the owner may have deleted it since).
        if (!readOutbox().some((x) => x.clientId === item.clientId && !x.error)) continue;
        const { error: _old, ...payload } = item;
        void _old;
        const res = await safe(() => addExpense(payload));
        if (res.ok) {
          sent++;
          dropOut(item.clientId);
        } else if (isNet(res)) {
          if (manual) toast.error(res.error);
          break;
        } else {
          changeOut((xs) => xs.map((x) => (x.clientId === item.clientId ? { ...x, error: res.error } : x)));
        }
      }
    } finally {
      sending.current = false;
      setSendingNow(false);
    }
    if (sent) toast.success(sent === 1 ? "ההוצאה שחיכתה בטלפון נשלחה" : `${sent} הוצאות שחיכו בטלפון נשלחו`);
  }
  const flushRef = useRef(flushOutbox);
  useEffect(() => {
    flushRef.current = flushOutbox;
  });
  useEffect(() => {
    const items = readOutbox();
    outboxRef.current = items;
    // Restoring what waits on this phone after hydration (localStorage is not
    // readable on the server), so setState in this effect is intended.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOutbox(items);
    const go = () => {
      if (document.visibilityState === "visible") void flushRef.current();
    };
    const sync = (e: StorageEvent) => {
      if (e.key !== OUTBOX_KEY) return;
      outboxRef.current = readOutbox();
      setOutbox(outboxRef.current);
    };
    go();
    window.addEventListener("online", go);
    window.addEventListener("storage", sync);
    document.addEventListener("visibilitychange", go);
    return () => {
      window.removeEventListener("online", go);
      window.removeEventListener("storage", sync);
      document.removeEventListener("visibilitychange", go);
    };
  }, []);
  // 1) A waiting expense that is already on the server (the first send got
  // through, only its answer was lost) leaves the outbox the moment the screen
  // shows it, so it is never shown twice, and a delete of it is never undone by
  // a later send.
  useEffect(() => {
    const ids = new Set(rows.map((r) => r.id));
    if (outboxRef.current.some((x) => ids.has(x.clientId))) changeOut((xs) => xs.filter((x) => !ids.has(x.clientId)));
  });
  // ── feed state ──
  const [openRow, setOpenRow] = useState<string | null>(null);
  const [decOpen, setDecOpen] = useState(true);
  const [fresh, setFresh] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const vendorRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      const last = JSON.parse(localStorage.getItem(LAST_KEY) ?? "{}");
      // Restoring a per-browser preference after hydration (localStorage is
      // not readable on the server), so setState in this effect is intended.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (last.scope === "personal" || last.scope === "business") setScope(last.scope);
      if (PAYS.some((p) => p.key === last.pay)) setPay(last.pay);
    } catch {}
  }, []);

  useEffect(() => {
    if (linkedNow > 0) {
      toast.success(
        linkedNow === 1 ? "הוצאה אחת הותאמה לחיוב שהגיע מהכרטיס" : `${linkedNow} הוצאות הותאמו לחיובים מהכרטיס`,
      );
    }
  }, [linkedNow]);

  // Back (the iOS swipe, Android's button) closes the sheet instead of leaving.
  useEffect(() => {
    if (!open) return;
    if (!window.history.state?.xpSheet) window.history.pushState({ ...window.history.state, xpSheet: true }, "");
    const onPop = () => setOpen(false);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [open]);

  // The "+" in the bottom bar: on this page it sends an event, from the other
  // pages it comes as /?add=1. /#feed scrolls to the reported expenses.
  const openRef = useRef(openSheet);
  useEffect(() => {
    openRef.current = openSheet;
  });
  useEffect(() => {
    const onAdd = () => openRef.current();
    window.addEventListener("xp:add", onAdd);
    const url = new URL(window.location.href);
    if (url.searchParams.get("add") === "1") {
      url.searchParams.delete("add");
      window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
      openRef.current();
    } else if (url.hash === "#feed") {
      setTimeout(() => document.getElementById("feed")?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" }), 150);
    }
    return () => window.removeEventListener("xp:add", onAdd);
  }, []);

  // The iOS keyboard does not resize the page: lift the sheet above it.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const set = () => {
      const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      document.documentElement.style.setProperty("--kb", `${kb}px`);
      document.documentElement.style.setProperty("--vvh", `${vv.height}px`);
    };
    set();
    vv.addEventListener("resize", set);
    vv.addEventListener("scroll", set);
    return () => {
      vv.removeEventListener("resize", set);
      vv.removeEventListener("scroll", set);
    };
  }, []);

  // Focus moves into the sheet when it opens, and back to what opened it when
  // it closes (VoiceOver and a keyboard land where they were).
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open && !wasOpen.current)
      setTimeout(() => {
        // Still open (a quick close must not pull focus into a hidden sheet),
        // and nothing inside it took focus already.
        const el = sheetRef.current;
        if (el?.classList.contains("on") && !el.contains(document.activeElement)) el.focus({ preventScroll: true });
      }, 30);
    if (!open && wasOpen.current) {
      const el = openerRef.current;
      if (el && el.isConnected) el.focus({ preventScroll: true });
      openerRef.current = null;
    }
    wasOpen.current = open;
  }, [open]);

  const closeRef = useRef(() => {});
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeRef.current();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  // Lock the page behind the sheet.
  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  // Categories the owner added in this session (the server list refreshes on the
  // next load), most used first from the server, new ones right after.
  const [addedCats, setAddedCats] = useState<Category[]>([]);
  const [allCats, setAllCats] = useState(false);
  const [newCat, setNewCat] = useState<string | null>(null);
  const scopeCats = useMemo(() => {
    const seen = new Set<string>();
    return [...categories, ...addedCats].filter(
      (c) => c.scope === scope && !seen.has(c.name_he) && seen.add(c.name_he),
    );
  }, [categories, addedCats, scope]);
  // The short list: the six he uses most, plus whatever is picked right now.
  const shownCats = useMemo(() => {
    if (allCats) return scopeCats;
    const top = scopeCats.slice(0, TOP_CATS);
    const picked = scopeCats.find((c) => c.name_he === category);
    return picked && !top.includes(picked) ? [...top, picked] : top;
  }, [scopeCats, allCats, category]);

  function saveNewCat() {
    const name = (newCat ?? "").trim();
    if (!name) return;
    const sc = scope;
    start(async () => {
      const res = await safe(() => addCategory(sc, name));
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setAddedCats((a) => [...a, { scope: sc, name_he: res.name, default_recognized_pct: null }]);
      setCategory(res.name);
      setAutoCat(null);
      setNewCat(null);
      buzz(8);
    });
  }

  // What the owner typed before, most recent first, with the labels he used then.
  const memory = useMemo(() => {
    const m = new Map<string, { scope: Scope; category: string | null; pay: Pay | null }>();
    for (const r of rows) {
      const v = (r.vendor ?? "").trim();
      if (v && !m.has(v)) m.set(v, { scope: r.scope, category: r.category, pay: parsePay(r.content_fingerprint) });
    }
    return m;
  }, [rows]);
  const vendorHits = useMemo(() => {
    const q = vendor.trim();
    const all = [...memory.keys()];
    return (q ? all.filter((v) => v.includes(q) && v !== q) : all).slice(0, 8);
  }, [memory, vendor]);

  function pickVendor(v: string) {
    setVendor(v);
    const hit = memory.get(v.trim());
    if (hit) {
      setScope(hit.scope);
      setCategory(hit.category);
      setAutoCat(null);
      if (hit.pay) setPay(hit.pay);
    }
  }

  // Typing: only fills a category that is still empty, and only one known for
  // the personal/business side already picked. Never flips the side, never
  // overrides a choice. (Tapping a chip of an earlier entry still copies it.)
  // A category filled by typing is taken back when the text moves on to a name
  // that is not known (typing "קפה" on the way to "קפה ג'ו").
  function typeVendor(v: string) {
    setVendor(v);
    if (category && category !== autoCat) return;
    const mine = memory.get(v.trim());
    const k = known[normalizeVendor(v)];
    const guess = mine?.category && mine.scope === scope ? mine.category : k && k.scope === scope ? k.category : null;
    setCategory(guess);
    setAutoCat(guess);
  }

  // A new expense closed before saving (a stray tap on the dim background, or
  // Back) keeps its amount and merchant for the next "+".
  const draftRef = useRef<{ amount: string; vendor: string } | null>(null);
  // The id the next new expense is saved under, made once per entry.
  const clientIdRef = useRef<string>("");
  useEffect(() => {
    clientIdRef.current = newId();
    try {
      const d = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? "null");
      if (d && typeof d.amount === "string" && typeof d.vendor === "string" && (d.amount || d.vendor)) draftRef.current = { amount: d.amount, vendor: d.vendor };
    } catch {}
  }, []);
  // ...and the draft is kept on the phone while it is typed, so iOS closing the
  // app in the background does not lose it.
  const keepDraft = open && !edit && !inboxId && !done;
  useEffect(() => {
    if (!keepDraft) return;
    try {
      if (amount || vendor.trim()) localStorage.setItem(DRAFT_KEY, JSON.stringify({ amount, vendor }));
    } catch {}
  }, [keepDraft, amount, vendor]);

  // Where focus was before the sheet opened, to go back there on close.
  const openerRef = useRef<HTMLElement | null>(null);
  function openSheet(d?: Partial<Draft>, fromInbox?: string, editing?: { id: string; linked: boolean; date: string; note: string }) {
    const a = document.activeElement;
    openerRef.current = a instanceof HTMLElement && a !== document.body ? a : null;
    if (!d && !fromInbox && !editing && draftRef.current) d = { ...draftRef.current };
    if (!fromInbox && !editing) clientIdRef.current = newId();
    if (sheetRef.current) {
      sheetRef.current.style.transform = "";
      sheetRef.current.style.transition = "";
    }
    setInboxId(fromInbox ?? null);
    setEdit(
      editing
        ? {
            id: editing.id,
            linked: editing.linked,
            prev: {
              amount: d?.amount ?? "",
              vendor: d?.vendor ?? "",
              scope: d?.scope ?? "personal",
              category: d?.category ?? null,
              date: editing.date,
              note: editing.note,
            },
          }
        : null,
    );
    setAmount(d?.amount ?? "");
    setVendor(d?.vendor ?? "");
    if (d?.scope) setScope(d.scope);
    if (d?.pay) setPay(d.pay);
    setCategory(d?.category ?? null);
    setAutoCat(null);
    setDate(editing?.date ?? today);
    setNote(editing?.note ?? "");
    setMore(false);
    setPayOpen(false);
    setAllCats(false);
    setNewCat(null);
    setDone(false);
    setStep(d?.amount ? 2 : 1);
    setOpen(true);
    buzz();
  }

  // Drag the sheet down by its handle or its title to close it (like any iOS
  // sheet): past 80px, or a quick flick.
  const sheetRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; t: number; dy: number } | null>(null);
  const dragProps = {
    onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
      if ((e.target as HTMLElement).closest("button")) return;
      drag.current = { y: e.clientY, t: performance.now(), dy: 0 };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => {
      const d = drag.current;
      const el = sheetRef.current;
      if (!d || !el) return;
      d.dy = Math.max(0, e.clientY - d.y);
      el.style.transition = "none";
      el.style.transform = `translateY(${d.dy}px)`;
    },
    onPointerUp: () => endDrag(),
    onPointerCancel: () => endDrag(),
  };
  function endDrag() {
    const d = drag.current;
    const el = sheetRef.current;
    drag.current = null;
    if (!d || !el) return;
    el.style.transition = "";
    const fast = d.dy / Math.max(1, performance.now() - d.t) > 0.6;
    if (d.dy > 80 || (fast && d.dy > 20)) {
      el.style.transform = "translateY(105%)";
      closeSheet();
    } else {
      el.style.transform = "";
    }
  }

  useEffect(() => {
    closeRef.current = closeSheet;
  });
  function closeSheet() {
    if (!edit && !inboxId && !done && (amount || vendor.trim())) draftRef.current = { amount, vendor };
    setOpen(false);
    if (typeof window !== "undefined" && window.history.state?.xpSheet) window.history.back();
  }

  // ── number pad ──
  function press(k: string) {
    buzz(5);
    setAmount((a) => {
      if (k === "del") return a.slice(0, -1);
      if (k === ".") return a.includes(".") ? a : (a || "0") + ".";
      if (a.includes(".") && a.split(".")[1].length >= 2) return a;
      if (a === "0") return k;
      if (a.replace(".", "").length >= 7) return a;
      return a + k;
    });
  }

  const amountOk = shekelsToAgorot(amount) !== null;
  const canSave = amountOk && vendor.trim().length > 0 && !!category && !pending;

  function save() {
    if (!canSave) return;
    const tap = inboxId;
    const ed = edit;
    const payload = { amount, vendor, scope, category, pay, date, note, clientId: clientIdRef.current };
    start(async () => {
      const res = ed
        ? await safe(() => updateExpense(ed.id, { amount, vendor, scope, category, date, note }))
        : tap
          ? await safe(() => acceptCaptured(tap, { scope, category, vendor, note }))
          : await safe(() => addExpense(payload));
      if (!res.ok) {
        // No signal on a new expense: it waits on the phone and goes by itself
        // when the signal is back (same id, so never twice). An edit or an
        // Apple Pay tap keeps the sheet open to try again.
        if (isNet(res) && !ed && !tap) {
          pushOutbox(payload);
          draftRef.current = null;
          clearDraft();
          clientIdRef.current = newId();
          toast.message(
            navigator.onLine === false
              ? "אין קליטה. ההוצאה שמורה בטלפון ותישלח לבד כשיחזור חיבור"
              : "לא הצלחתי לשמור עכשיו. ההוצאה שמורה בטלפון ותישלח לבד",
            { duration: 6000 },
          );
          setOpen(false);
          if (window.history.state?.xpSheet) window.history.back();
          return;
        }
        toast.error(res.error);
        return;
      }
      if (ed) {
        const prev = ed.prev;
        // An undo that re-seeds the recognized % or drops the allocation number
        // would not put back what was there: only offered when side and
        // category did not change, or the row stayed personal.
        const exact = (prev.scope === scope && prev.category === category) || (prev.scope === "personal" && scope === "personal");
        toast.success(
          "השינויים נשמרו",
          exact
            ? { duration: 10000, action: { label: "בטל", onClick: () => act(() => updateExpense(ed.id, prev), "השינויים בוטלו") } }
            : undefined,
        );
      } else if (tap) {
        hideTap(tap, true);
        toast.success(`${vendor.trim() || "Apple Pay"} נרשם`, {
          duration: 10000,
          action: { label: "בטל", onClick: () => undoTap(tap, undoAcceptCaptured) },
        });
      } else if (typeof (res as { id?: unknown }).id === "string") {
        const newId = (res as { id?: unknown }).id as string;
        toast.success(`${vendor.trim()} נשמר`, {
          duration: 10000,
          action: { label: "בטל", onClick: () => act(() => deleteExpense(newId), "ההוצאה בוטלה") },
        });
      }
      if (!tap && !ed) {
        draftRef.current = null;
        clearDraft();
        if (outboxRef.current.some((x) => x.clientId === payload.clientId)) dropOut(payload.clientId); // a fixed one
        clientIdRef.current = newId();
        try {
          localStorage.setItem(LAST_KEY, JSON.stringify({ scope, pay }));
        } catch {}
      }
      buzz(20);
      setDone(true);
      setFresh(vendor.trim());
      setTimeout(() => {
        setOpen(false);
        setDone(false);
        if (window.history.state?.xpSheet) window.history.back();
      }, 900);
      setTimeout(() => setFresh(null), 2600);
    });
  }

  // One tap on an Apple Pay card: straight into the books, with a flash.
  // Taps answered on screen at once; back if the server says no, or on undo.
  const [tapGone, setTapGone] = useState<Set<string>>(new Set());
  const hideTap = (id: string, on: boolean) => {
    if (on) landFocus("xp-inbox-h");
    setTapGone((g) => {
      const n = new Set(g);
      if (on) n.add(id);
      else n.delete(id);
      return n;
    });
  };
  const undoTap = (id: string, fn: (id: string) => Promise<{ ok: boolean; error?: string }>) =>
    start(async () => {
      const u = await safe(() => fn(id));
      if (!u.ok) toast.error(u.error ?? "משהו נכשל");
      else {
        hideTap(id, false);
        toast.success("חזר לרשימה");
      }
    });
  const inboxLeft = inbox.filter((it) => !tapGone.has(it.id));
  function quickAccept(it: InboxItem, sc: Scope, cat: string | null) {
    if (!guardTap()) return;
    buzz(20);
    hideTap(it.id, true);
    start(async () => {
      const res = await safe(() => acceptCaptured(it.id, { scope: sc, category: cat }));
      if (!res.ok) {
        hideTap(it.id, false);
        toast.error(res.error);
        return;
      }
      toast.success(`${it.merchant ?? "Apple Pay"} נרשם כ${sc === "business" ? "עסקי" : "אישי"}`, {
        duration: 10000,
        action: { label: "בטל", onClick: () => undoTap(it.id, undoAcceptCaptured) },
      });
      setFresh((it.merchant ?? "Apple Pay").trim());
      setTimeout(() => setFresh(null), 2600);
    });
  }

  function act(fn: () => Promise<{ ok: boolean; error?: string }>, okMsg: string) {
    start(async () => {
      const res = await safe(() => fn());
      if (res.ok) toast.success(okMsg);
      else toast.error(res.error ?? "משהו נכשל");
      setOpenRow(null);
    });
  }

  // Delete with a way back: the row leaves the list at once, and the delete
  // itself is sent only after the undo window (10s). Undo = it was never sent.
  // Leaving the app inside the window sends it right away; if that does not
  // get through, the row is simply still there next time (never lost).
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const pendingDel = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const delToast = useRef(new Map<string, string | number>());
  const sendDelete = (id: string) => {
    const t = pendingDel.current.get(id);
    if (t === undefined) return;
    clearTimeout(t);
    pendingDel.current.delete(id);
    // Once sent, the undo is gone from the screen too: no "בטל" that does nothing.
    const tid = delToast.current.get(id);
    if (tid !== undefined) toast.dismiss(tid);
    delToast.current.delete(id);
    const back = () =>
      setHidden((h) => {
        const n = new Set(h);
        n.delete(id);
        return n;
      });
    deleteExpense(id)
      .then((res) => {
        if (!res.ok) {
          toast.error(res.error);
          back();
        }
      })
      .catch(() => {
        // Not sent (no signal, or the app was closed): the row stays.
        back();
        if (document.visibilityState === "visible") toast.error("המחיקה לא נשלחה כי אין קליטה. ההוצאה עדיין רשומה");
      });
  };
  useEffect(() => {
    const flush = () => {
      if (document.visibilityState === "hidden") for (const id of [...pendingDel.current.keys()]) sendDelete(id);
    };
    document.addEventListener("visibilitychange", flush);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", flush);
      window.removeEventListener("pagehide", flush);
    };
  });
  function removeRow(r: PhoneRow) {
    if (!guardTap()) return;
    buzz(15);
    setOpenRow(null);
    setHidden((h) => new Set(h).add(r.id));
    pendingDel.current.set(r.id, setTimeout(() => sendDelete(r.id), 10000));
    const tid = toast.success(`${(r.vendor ?? "ההוצאה").trim()} נמחק`, {
      // The toast leaves a second before the delete is sent.
      duration: 9000,
      action: {
        label: "בטל",
        onClick: () => {
          const t = pendingDel.current.get(r.id);
          delToast.current.delete(r.id);
          if (t === undefined) {
            toast.error("המחיקה כבר בוצעה. אפשר לדווח את ההוצאה מחדש");
            return;
          }
          clearTimeout(t);
          pendingDel.current.delete(r.id);
          setHidden((h) => {
            const n = new Set(h);
            n.delete(r.id);
            return n;
          });
        },
      },
    });
    delToast.current.set(r.id, tid);
  }

  // ── review on the phone ──
  const [reviewGone, setReviewGone] = useState<Set<string>>(new Set());
  const [reviewOpen, setReviewOpen] = useState<string | null>(null);
  const reviewLeft = review.filter((r) => !reviewGone.has(r.id));
  const personalCats = useMemo(() => categories.filter((c) => c.scope === "personal").map((c) => c.name_he), [categories]);
  const hideReview = (id: string, on: boolean) => {
    if (on) landFocus("xp-review-h");
    setReviewGone((s) => {
      const n = new Set(s);
      if (on) n.add(id);
      else n.delete(id);
      return n;
    });
  };

  function confirmRow(r: ReviewItem, cat: string) {
    if (!guardTap()) return;
    buzz(15);
    hideReview(r.id, true); // at once: the screen answers the tap, not the server
    setReviewOpen(null);
    start(async () => {
      const res = await safe(() => confirmReview(r.id, cat));
      if (!res.ok) {
        hideReview(r.id, false);
        toast.error(res.error);
        return;
      }
      toast.success(`${r.vendor ?? "ההוצאה"} אושרה כ${cat}`, {
        duration: 12000,
        action: {
          label: "בטל",
          onClick: () =>
            start(async () => {
              const u = await safe(() => undoConfirmReview(r.id, cat, res.prev));
              if (!u.ok) toast.error(u.error);
              else {
                hideReview(r.id, false);
                toast.success("בוטל");
              }
            }),
        },
      });
    });
  }

  function rowToBusiness(r: ReviewItem) {
    if (!guardTap()) return;
    buzz(15);
    hideReview(r.id, true);
    start(async () => {
      const res = await safe(() => reviewToBusiness(r.id));
      if (!res.ok) {
        hideReview(r.id, false);
        toast.error(res.error);
        return;
      }
      toast.success(`${r.vendor ?? "ההוצאה"} עברה לעסקי ומחכה במערכת הכספים`, {
        duration: 12000,
        action: {
          label: "בטל",
          onClick: () =>
            start(async () => {
              const u = await safe(() => undoReviewToBusiness(r.id, res.prevCategory));
              if (!u.ok) toast.error(u.error);
              else {
                hideReview(r.id, false);
                toast.success("בוטל");
              }
            }),
        },
      });
    });
  }

  // ── numbers ──
  const monthKey = today.slice(0, 7);
  const monthRows = useMemo(
    () => rows.filter((r) => r.occurred_at.startsWith(monthKey) && !hidden.has(r.id)),
    [rows, monthKey, hidden],
  );
  // The hero is the month as it really is (personal only):
  // personal spending from every source (card, bank, Gmail, phone), the same
  // number the budget card sums. If that read failed, the personal rows typed
  // on the phone, and the label says so.
  const phonePersonal = monthRows.filter((r) => r.scope === "personal").reduce((s, r) => s + r.amount_gross, 0);
  // A row deleted on screen (inside its 10s undo) is already out of every
  // number, here too: the server's sums still hold it until the delete is sent.
  const goneP = rows.filter((r) => hidden.has(r.id) && r.scope === "personal" && r.duplicate_of === null);
  const goneOn = (key: string) => goneP.filter((r) => r.occurred_at === key).reduce((t, r) => t + r.amount_gross, 0);
  const goneMonth = goneP.filter((r) => r.occurred_at.slice(0, 7) === today.slice(0, 7)).reduce((t, r) => t + r.amount_gross, 0);
  const allSources = personalSpent !== null;
  // The breakdown with the same on-screen deletes taken out, so its lines,
  // "ועוד" and "בלי סיווג" still add up to the hero during an undo window.
  const goneCats = new Map<string | null, number>();
  for (const r of goneP) if (r.occurred_at.slice(0, 7) === today.slice(0, 7)) goneCats.set(r.category, (goneCats.get(r.category) ?? 0) + r.amount_gross);
  const lines = (month?.lines ?? []).map((l) => {
    const spent = l.spent - (goneCats.get(l.category) ?? 0);
    return { ...l, spent, over: l.budget > 0 ? Math.max(0, spent - l.budget) : 0 };
  });
  const uncategorized = (month?.uncategorized ?? 0) - (goneCats.get(null) ?? 0);
  const restLines = lines.slice(6).filter((l) => l.spent > 0);
  const restSum = restLines.reduce((t, l) => t + l.spent, 0);
  const heroTotal = allSources ? personalSpent - goneMonth : phonePersonal;
  const shownTotal = useCountUp(heroTotal);
  const dayOf = (key: string) =>
    personalDays ? (personalDays[key] ?? 0) - goneOn(key) : rows.filter((r) => r.occurred_at === key && r.scope === "personal").reduce((t, r) => t + r.amount_gross, 0);
  const todayTotal = dayOf(today);
  const budget = month?.budget ?? 0;
  const left = budget - heroTotal;
  const daysLeft = month ? month.days - month.day + 1 : 0;
  const perDay = daysLeft > 0 && left > 0 ? Math.floor(left / daysLeft / 100) * 100 : 0;
  const usedPct = budget > 0 ? Math.min(100, (heroTotal / budget) * 100) : 0;
  const pacePct = month && budget > 0 ? Math.min(100, (month.day / month.days) * 100) : 0;

  // Last 14 days as bars.
  const days14 = useMemo(() => {
    const out: { key: string; sum: number }[] = [];
    for (let i = 13; i >= 0; i--) {
      const key = shiftKey(today, -i);
      if (key < BOOKS_START) continue; // nothing before BOOKS_START
      out.push({ key, sum: dayOf(key) });
    }
    return out;
    // dayOf reads rows and personalDays
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, today, personalDays]);
  const maxDay = Math.max(1, ...days14.map((d) => d.sum));

  const byDay = useMemo(() => {
    const g = new Map<string, PhoneRow[]>();
    for (const r of rows.filter((x) => !hidden.has(x.id))) g.set(r.occurred_at, [...(g.get(r.occurred_at) ?? []), r]);
    return [...g.entries()];
  }, [rows, hidden]);

  const shownAmount = amount || "0";

  return (
    <div className="xp-page">
      <h1 className="sr-only" tabIndex={-1}>הוצאות, מסך הבית</h1>
      {/* ── hero: the month at a glance ── */}
      <section className="xp-hero" aria-label="החודש">
        <div className="xp-hero-top">
          <span className="xp-hero-label">{allSources ? "הוצאת החודש, אישי" : "דיווחת החודש, אישי"}</span>
          <span className="xp-hero-today">
            היום <b className="num">{formatShekels(todayTotal)}</b>
          </span>
        </div>
        <div className="xp-hero-total num" aria-hidden="true">
          {formatShekels(shownTotal)}
        </div>
        <p className="sr-only" role="status">
          {allSources ? "הוצאת החודש, אישי" : "דיווחת החודש, אישי"} {formatShekels(heroTotal)}
          {budget > 0 ? `, מתוך ${formatShekels(budget)}` : ""}
        </p>
        {budget > 0 && (
          <>
            <div className={`xp-herobar${left < 0 ? " over" : ""}`} aria-hidden="true">
              <span style={{ width: `${usedPct}%` }} />
              <i style={{ insetInlineStart: `${pacePct}%` }} />
            </div>
            <p className="xp-heroline num">
              {left >= 0
                ? `מתוך ${formatShekels(budget)}. נשארו ${formatShekels(left)}${perDay > 0 ? `, בערך ${formatShekels(perDay)} ליום` : ""}`
                : `מתוך ${formatShekels(budget)}. חריגה של ${formatShekels(-left)}`}
            </p>
          </>
        )}
        {!allSources && <p className="xp-heroline">לא הצלחתי לטעון את הכרטיסים והבנק, אז זה רק מה שדיווחת מהטלפון.</p>}
        <ul className="sr-only" aria-label="הימים האחרונים">
          {days14
            .filter((d) => d.sum > 0)
            .map((d) => (
              <li key={d.key}>
                {shortDate(d.key)}: {formatShekels(d.sum)}
              </li>
            ))}
        </ul>
        <div className="xp-bars" aria-hidden="true" style={{ gridTemplateColumns: `repeat(${days14.length}, minmax(0, 20px))` }}>
          {days14.map((d) => (
            <div key={d.key} className={`xp-bar${d.key === today ? " today" : ""}`} title={`${shortDate(d.key)} ${formatShekels(d.sum)}`}>
              <span style={{ height: `${Math.max(d.sum ? 8 : 3, (d.sum / maxDay) * 100)}%` }} />
              <em>{WEEKDAY[new Date(`${d.key}T00:00:00Z`).getUTCDay()]}</em>
            </div>
          ))}
        </div>
      </section>

      {/* ── Saved with no signal, waiting to be sent ── */}
      {outbox.length > 0 && (
        <section className="xp-card xp-outbox" aria-labelledby="xp-outbox-h">
          <div className="xp-inbox-head">
            <span className="xp-badge num">{outbox.length}</span>
            <h2 className="xp-h2" id="xp-outbox-h">
              מחכה לשליחה
            </h2>
          </div>
          <p className="xp-note">שמור בטלפון, ויישלח לבד כשיש קליטה. לא נכנס עדיין לסכומים.</p>
          <ul className="xp-outlist">
            {outbox.map((it) => (
              <li key={it.clientId} className="xp-outrow">
                <span className="xp-rowtext">
                  <span className="xp-vendor">{it.vendor.trim() || "בלי שם"}</span>
                  <span className="xp-meta num">
                    {shortDate(it.date)} · {it.scope === "business" ? "עסקי" : "אישי"}
                    {it.category ? ` · ${it.category}` : ""}
                  </span>
                  {it.error && <span className="xp-outerr">לא נשמר: {it.error}</span>}
                </span>
                <span className="xp-amt num">₪{it.amount}</span>
                {it.error && (
                  <span className="xp-outacts">
                    <button
                      type="button"
                      className="xp-act"
                      onClick={() => {
                        // The item stays until the fixed save goes through (closing
                        // the sheet without saving leaves it waiting, whole).
                        openSheet({ amount: it.amount, vendor: it.vendor, scope: it.scope, pay: it.pay, category: it.category });
                        setDate(it.date >= shiftKey(today, -60) ? it.date : today);
                        clientIdRef.current = it.clientId; // refused, so never saved: the same id is free
                        setNote(it.note);
                      }}
                    >
                      לתקן
                    </button>
                    <button type="button" className="xp-act" onClick={() => dropOut(it.clientId)}>
                      לוותר
                    </button>
                  </span>
                )}
              </li>
            ))}
          </ul>
          {outbox.some((x) => !x.error) && (
            <button type="button" className="xp-act primary" disabled={sendingNow} onClick={() => void flushOutbox(true)}>
              {sendingNow ? "שולח..." : "לשלוח עכשיו"}
            </button>
          )}
        </section>
      )}

      {/* ── Apple Pay taps waiting for one tap ── */}
      {inboxLeft.length > 0 && (
        <section className="xp-card xp-inbox" aria-labelledby="xp-inbox-h">
          <div className="xp-inbox-head">
            <span className="xp-badge num">{inboxLeft.length}</span>
            <h2 className="xp-h2" id="xp-inbox-h" tabIndex={-1}>
              שילמת, נשאר רק לסווג
            </h2>
          </div>
          {inboxLeft.map((it, i) => {
            const label = it.merchant ?? (it.raw ? it.raw.slice(0, 40) : "תשלום ב-Apple Pay");
            const sug = it.suggest;
            return (
              <div key={it.id} className="xp-tap" style={{ animationDelay: `${i * 60}ms` }}>
                <div className="xp-tap-top">
                  <span className="xp-avatar ap" aria-hidden="true">{label.trim().charAt(0)}</span>
                  <span className="xp-rowtext">
                    <span className="xp-vendor" id={`tap-${it.id}`}>{label}</span>
                    <span className="xp-meta num">
                      {tapTime(it.captured_at, today)}
                      {it.card_name ? ` · ${it.card_name}` : ""}
                    </span>
                  </span>
                  <span className="xp-amt num">{formatShekels(it.amount_gross)}</span>
                </div>
                {sug?.category && (
                  <button
                    type="button"
                    aria-describedby={`tap-${it.id}`}
                    className={`xp-tap-sug ${sug.scope === "business" ? "b" : "p"}`}
                    onClick={() => quickAccept(it, sug.scope, sug.category)}
                  >
                    כמו בפעם הקודמת: {sug.scope === "business" ? "עסקי" : "אישי"}
                    {sug.category ? ` · ${sug.category}` : ""}
                  </button>
                )}
                <div className="xp-tap-acts">
                  {(["personal", "business"] as const).map((sc) => (
                    <button
                      key={sc}
                      type="button"
                      aria-describedby={`tap-${it.id}`}
                      className={`xp-tap-btn ${sc === "business" ? "b" : "p"}`}
                      onClick={() =>
                        !tapLocked() &&
                        openSheet(
                          {
                            amount: String(it.amount_gross / 100),
                            vendor: it.merchant ?? "",
                            scope: sc,
                            pay: "card",
                            category: sug?.scope === sc ? sug.category : (known[normalizeVendor(it.merchant)]?.scope === sc ? known[normalizeVendor(it.merchant)].category : null),
                          },
                          it.id,
                        )
                      }
                    >
                      {sc === "business" ? "עסקי" : "אישי"}
                    </button>
                  ))}
                  <button
                    type="button"
                    aria-describedby={`tap-${it.id}`}
                    className="xp-tap-btn ghost"
                    onClick={() =>
                      !tapLocked() &&
                      openSheet(
                        {
                          amount: String(it.amount_gross / 100),
                          vendor: it.merchant ?? "",
                          scope: sug?.scope,
                          pay: "card",
                          category: sug?.category ?? null,
                        },
                        it.id,
                      )
                    }
                  >
                    פרטים
                  </button>
                  <button
                    type="button"
                    aria-describedby={`tap-${it.id}`}
                    className="xp-tap-btn ghost"
                    onClick={() => {
                      if (!guardTap()) return;
                      buzz(15);
                      hideTap(it.id, true);
                      start(async () => {
                        const res = await safe(() => dismissCaptured(it.id));
                        if (!res.ok) {
                          hideTap(it.id, false);
                          toast.error(res.error);
                          return;
                        }
                        toast.success(`${label} לא נרשם`, {
                          duration: 10000,
                          action: { label: "בטל", onClick: () => undoTap(it.id, undoDismissCaptured) },
                        });
                      });
                    }}
                  >
                    לא לרשום
                  </button>
                </div>
              </div>
            );
          })}
        </section>
      )}

      {/* ── rows the import marked for a look (personal), settled here ── */}
      {(reviewLeft.length > 0 || bizReview > 0) && (
        <section className="xp-card xp-review" aria-label="לאשר">
          <div className="xp-inbox-head">
            <span className="xp-badge num">{reviewLeft.length}</span>
            <h2 className="xp-h2" id="xp-review-h" tabIndex={-1}>
              לאשר
            </h2>
          </div>
          {reviewLeft.slice(0, 8).map((r) => {
            const open = reviewOpen === r.id || !r.category;
            const chips = reviewOpen === r.id ? personalCats : personalCats.filter((c) => c !== r.category).slice(0, 6);
            return (
              <div key={r.id} className="xp-rv">
                <div className="st-top">
                  <span className="xp-rowtext">
                    <span className="xp-vendor">{r.vendor ?? "בלי שם"}</span>
                    <span className="xp-meta num">{shortDate(r.occurred_at)}</span>
                  </span>
                  <span className="xp-amt num">{formatShekels(r.amount_gross)}</span>
                </div>
                {r.category && (
                  <button type="button" className="xp-act primary st-sug" onClick={() => confirmRow(r, r.category!)}>
                    {`אשר: ${r.category}`}
                  </button>
                )}
                {open && (
                  <div className="xp-chips">
                    {chips.map((c) => (
                      <button key={c} type="button" className="xp-chip" onClick={() => confirmRow(r, c)}>
                        {c}
                      </button>
                    ))}
                  </div>
                )}
                {/* Same order as /sort: suggestion, categories, then the quiet actions apart. */}
                <div className="st-more">
                  {r.category ? (
                    <button type="button" className="xp-chip ghost" onClick={() => setReviewOpen(reviewOpen === r.id ? null : r.id)}>
                      {reviewOpen === r.id ? "סגור" : "סיווג אחר"}
                    </button>
                  ) : (
                    personalCats.length > 6 && (
                      <button type="button" className="xp-chip ghost" onClick={() => setReviewOpen(reviewOpen === r.id ? null : r.id)}>
                        {reviewOpen === r.id ? "פחות סיווגים" : "עוד סיווגים"}
                      </button>
                    )
                  )}
                  <button type="button" className="xp-chip ghost" onClick={() => rowToBusiness(r)}>
                    זה עסקי
                  </button>
                </div>
              </div>
            );
          })}
          {reviewLeft.length > 8 && <p className="xp-note num">{`ועוד ${reviewLeft.length - 8}. הן יופיעו כאן אחרי שתסגור את אלה.`}</p>}
          {bizReview > 0 && (
            <p className="xp-note num">
              {`${bizReview} שורות עסקיות מחכות במערכת הכספים, במסך לסיווג. שם קובעים את האחוז המוכר ומספר ההקצאה.`}
            </p>
          )}
        </section>
      )}

      {/* ── expenses with no category: the way into /sort ── */}
      {loose.count > 0 && (
        <Link href="/sort" className="xp-card xp-sortlink">
          <span className="xp-badge num">{loose.count}</span>
          <span className="xp-rowtext">
            <span className="xp-vendor">הוצאות בלי סיווג</span>
            <span className="xp-meta num">{formatShekels(loose.total)} שהתקציבים לא רואים. לחיצה אחת לכל מקום</span>
          </span>
          <ChevronLeft className="xp-go" size={20} aria-hidden="true" />
        </Link>
      )}

      {/* Cash is still taken out of its ATM withdrawal behind the scenes (no
          double counting); the meter itself was removed. */}
      {cashFailed && (
        <section className="xp-wallet" aria-label="מזומן">
          <p>לא הצלחתי לבדוק את משיכות המזומן הפעם, אז ייתכן שמשהו נספר פעמיים. אם זה חוזר גם בפתיחה הבאה, תגיד לי.</p>
        </section>
      )}

      {/* ── decisions only the owner can make ── */}
      {decisions.length > 0 && (
        <section className="xp-card attention" aria-label="צריך את ההחלטה שלך">
          <button type="button" className="xp-attn-head" onClick={() => setDecOpen(!decOpen)} aria-expanded={decOpen}>
            <span className="xp-badge num">{decisions.length}</span>
            <span className="xp-h2">צריך החלטה שלך</span>
            <span className={`xp-chev${decOpen ? " up" : ""}`} aria-hidden="true" />
          </button>
          {decOpen &&
            decisions.map((d) => (
              <div key={d.phone.id} className="xp-decision">
                <p className="xp-dline">
                  {d.phone.vendor} · <span className="num">{formatShekels(d.phone.amount_gross)}</span> ·{" "}
                  {shortDate(d.phone.occurred_at)}
                </p>
                <p className="xp-dwhy">
                  {d.reason === "ambiguous"
                    ? "מצאתי חיוב באותו סכום, אבל לא הייתי בטוח מספיק לחבר לבד. זה אחד מאלה?"
                    : d.reason === "stale"
                      ? "עברו כמה ימים ולא הגיע חיוב בסכום הזה. אולי בתשלומים או בכרטיס אחר?"
                      : "אושרה במערכת הכספים ונשלחה לרו״ח לפני שהותאמה לחיוב, אז כרגע היא נספרת פעמיים. התיקון במערכת הכספים."}
                </p>
                <div className="xp-options">
                  {d.options.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      className="xp-option"
                      disabled={pending}
                      onClick={() => act(() => linkToCard(d.phone.id, c.id), "הותאם לחיוב בכרטיס")}
                    >
                      <span>{c.vendor ?? "חיוב"}</span>
                      <span className="num">
                        {formatShekels(c.amount_gross)} · {shortDate(c.occurred_at)}
                      </span>
                    </button>
                  ))}
                  {d.reason !== "frozen" && (
                    <button
                      type="button"
                      className="xp-option ghost"
                      disabled={pending}
                      onClick={() => act(() => notOnCard(d.phone.id), "נשאר כהוצאה נפרדת")}
                    >
                      {d.reason === "stale" ? "לא שולם באשראי או בביט, להשאיר כהוצאה נפרדת" : "אף אחד מאלה, להשאיר כהוצאה נפרדת"}
                    </button>
                  )}
                </div>
              </div>
            ))}
        </section>
      )}

      {loadFailed && (
        <section className="xp-wallet" aria-label="שגיאה">
          <p>לא הצלחתי לטעון את תמונת החודש או את השורות לאישור. נסה לפתוח שוב בעוד רגע.</p>
        </section>
      )}

      {/* ── the month against the saved budget (every source, personal) ── */}
      {month && (month.spent > 0 || month.budget > 0) && (
        <section className="xp-card xp-month" aria-label="התקציב לפי סיווג">
          {/* The total against the budget is the hero now; this card is the breakdown. */}
          <h2 className="xp-h2">התקציב לפי סיווג</h2>
          <details className="xp-why">
            <summary className="num">{`עברו ${month.day} מתוך ${month.days} ימים. למה המספר נמוך?`}</summary>
            <p className="xp-note">
              הקו על הפס שלמעלה מראה איפה היית אמור להיות בקצב רגיל. שורות הבנק (הוראות קבע, משיכות מזומן) נכנסות פעם בחודש, אז באמצע החודש המספר נראה נמוך מהאמת.
            </p>
          </details>
          <div className="xp-cats">
            {lines.slice(0, 6).map((l, i) => (
              <Link
                key={l.category}
                href={`/expenses?${new URLSearchParams({ scope: "personal", cat: l.category, from: `${today.slice(0, 7)}-01`, to: monthEnd(today) })}`}
                className={`xp-catrow sx-link${l.over > 0 ? " over" : ""}`}
                style={{ animationDelay: `${i * 60}ms` }}
              >
                <div className="xp-catline">
                  <span>{l.category}</span>
                  <span className="num">
                    <b>{formatShekels(l.spent)}</b>
                    {l.budget > 0 ? ` מתוך ${formatShekels(l.budget)}` : ""}
                  </span>
                </div>
                {l.budget > 0 && (
                  <div className="xp-cattrack">
                    <span style={{ width: `${l.spent > 0 ? Math.min(100, Math.max(4, (l.spent / l.budget) * 100)) : 0}%` }} />
                  </div>
                )}
                {l.over > 0 && <span className="xp-overline num">{`חריגה של ${formatShekels(l.over)}`}</span>}
                {l.budget === 0 && <span className="xp-overline soft">אין לזה תקציב</span>}
              </Link>
            ))}
            {restSum > 0 && (
              <p className="xp-note num">
                {`ועוד ${formatShekels(restSum)} ב${restLines.length === 1 ? "סיווג נוסף" : `-${restLines.length} סיווגים נוספים`}`}
              </p>
            )}
          </div>
          <Link href="/fixed" className="xp-link">
            החיובים הקבועים שלך, ומה עלה במחיר
          </Link>
          {uncategorized > 0 && (
            <Link href="/sort" className="xp-link">
              {`עוד ${formatShekels(uncategorized)} החודש בלי סיווג, לא נכנסו לפילוח. למיון`}
            </Link>
          )}
        </section>
      )}

      {/* ── feed ── */}
      <section className="xp-feed" id="feed" aria-label="ההוצאות שלך">
        {byDay.length > 0 && (
          <div className="xp-feedtop">
            <h2 className="xp-h2 xp-feedhead">ההוצאות שדיווחת</h2>
            <p className="xp-note">לחיצה על הוצאה פותחת עריכה, שכפול ומחיקה. לכל פעולה יש ביטול.</p>
          </div>
        )}
        {byDay.length === 0 && (
          <div className="xp-empty">
            <b>עוד אין כאן כלום</b>
            <span>הוצאה ראשונה לוקחת חמש שניות. הכפתור + למטה, באמצע.</span>
          </div>
        )}

        {byDay.map(([day, list]) => (
          <div key={day} className="xp-day">
            <div className="xp-dayhead">
              <span>{dayLabel(day, today)}</span>
              <span className="num">{formatShekels(list.reduce((s, r) => s + r.amount_gross, 0))}</span>
            </div>
            <div className="xp-daycard">
              {list.map((r) => {
                const p = parsePay(r.content_fingerprint);
                const linkedTo = r.duplicate_of ? cardById[r.duplicate_of] : null;
                const status = r.duplicate_of
                  ? { cls: "ok", text: "הותאם לכרטיס" }
                  : p && MATCHABLE.includes(p)
                    ? { cls: "wait", text: "מחכה לחיוב" }
                    : { cls: "", text: PAYS.find((x) => x.key === p)?.label ?? "" };
                const isOpen = openRow === r.id;
                return (
                  <div key={r.id} className={`xp-row${isOpen ? " open" : ""}${fresh && r.vendor?.trim() === fresh ? " fresh" : ""}`}>
                    <button
                      type="button"
                      className="xp-rowmain"
                      aria-expanded={isOpen}
                      onClick={() => setOpenRow(isOpen ? null : r.id)}
                    >
                      <span className={`xp-avatar ${r.scope === "business" ? "b" : "p"}`} aria-hidden="true">
                        {(r.vendor ?? "?").trim().charAt(0)}
                      </span>
                      <span className="xp-rowtext">
                        <span className="xp-vendor">{r.vendor}</span>
                        <span className="xp-meta">
                          {r.scope === "business" ? "עסקי" : "אישי"}
                          {r.category && <span aria-hidden="true">·</span>}
                          {r.category}
                          {status.text && <span className={`xp-pill ${status.cls}`}>{status.text}</span>}
                        </span>
                      </span>
                      <span className="xp-amt num">{formatShekels(r.amount_gross)}</span>
                      <ChevronDown className="xp-rowchev" size={18} aria-hidden="true" />
                    </button>
                    {isOpen && (
                      <div className="xp-rowacts">
                        {linkedTo && (
                          <p className="xp-note">
                            החיוב בכרטיס: {linkedTo.vendor ?? "חיוב"} · {shortDate(linkedTo.date)}
                          </p>
                        )}
                        {r.description && <p className="xp-note">{r.description}</p>}
                        <div className="xp-rowbtns">
                          <button
                            type="button"
                            className="xp-bigact"
                            onClick={() =>
                              openSheet(
                                {
                                amount: String(r.amount_gross / 100),
                                vendor: r.vendor ?? "",
                                scope: r.scope,
                                pay: p ?? undefined,
                                category: r.category,
                              },
                                undefined,
                                { id: r.id, linked: !!r.duplicate_of, date: r.occurred_at, note: r.description ?? "" },
                              )
                            }
                          >
                            <Pencil size={20} aria-hidden="true" />
                            עריכה
                          </button>
                          <button type="button" className="xp-bigact" onClick={() => openSheet({
                                amount: String(r.amount_gross / 100),
                                vendor: r.vendor ?? "",
                                scope: r.scope,
                                pay: p ?? undefined,
                                category: r.category,
                              })}>
                            <Copy size={20} aria-hidden="true" />
                            שוב, היום
                          </button>
                          <button type="button" className="xp-bigact danger" onClick={() => removeRow(r)}>
                            <Trash2 size={20} aria-hidden="true" />
                            מחיקה
                          </button>
                        </div>
                        {r.duplicate_of && (
                          <button
                            type="button"
                            className="xp-link"
                            disabled={pending}
                            onClick={() => act(() => unlink(r.id), "ההתאמה בוטלה")}
                          >
                            זה לא החיוב הנכון בכרטיס, לבטל את ההתאמה
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </section>

      <Link href="/applepay" className={`xp-applink${applePayOn ? "" : " promo"}`}>
        {applePayOn ? (
          "Apple Pay מחובר · הגדרות"
        ) : (
          <>
            <b>חבר את Apple Pay</b>
            <span>כל תשלום בטלפון יופיע כאן לבד, ונשאר לך רק לסווג בלחיצה</span>
          </>
        )}
      </Link>

      {/* ── the sheet ── */}
      <div className={`xp-scrim${open ? " on" : ""}`} onClick={closeSheet} aria-hidden="true" />
      <div
        ref={sheetRef}
        className={`xp-sheet${open ? " on" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-hidden={!open}
        tabIndex={-1}
        aria-label={edit ? "עריכת הוצאה" : inboxId ? "תשלום Apple Pay" : "הוצאה חדשה"}
      >
        <div className="xp-grabzone" aria-hidden="true" {...dragProps}>
          <div className="xp-grab" />
        </div>

        {done ? (
          <div className="xp-done">
            <div className="xp-check" aria-hidden="true" />
            <b>נשמר</b>
            <span className="num">
              {vendor.trim()} · {amountOk ? formatShekels(shekelsToAgorot(amount)!) : ""}
            </span>
          </div>
        ) : step === 1 ? (
          <>
            <div className="xp-sheet-head" {...dragProps}>
              <span />
              <span>כמה?</span>
              <button type="button" className="xp-x" onClick={closeSheet} aria-label="סגירה" />
            </div>
            <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">
              סכום: {shownAmount} שקלים
            </p>
            <div className={`xp-big num${amount ? "" : " empty"}`} dir="ltr" key={shownAmount} aria-hidden="true">
              <span className="cur">₪</span>
              {shownAmount}
            </div>
            <div className="xp-pad" dir="ltr">
              {["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "del"].map((k) => (
                <button
                  key={k}
                  type="button"
                  className={`xp-key${k === "del" ? " del" : ""}`}
                  onClick={() => press(k)}
                  aria-label={k === "del" ? "מחיקת ספרה" : k}
                >
                  {k === "del" ? "" : k}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="xp-save"
              disabled={!amountOk}
              onClick={() => {
                setStep(2);
                buzz();
                // A recent merchant is one tap and needs no keyboard; the
                // keyboard would cover the save button.
                if (vendorHits.length === 0) setTimeout(() => vendorRef.current?.focus(), 250);
              }}
            >
              המשך
            </button>
          </>
        ) : (
          <>
            <div className="xp-sheet-head" {...dragProps}>
              {inboxId || edit?.linked ? (
                <span className="xp-back">
                  <span className="num">{amountOk ? formatShekels(shekelsToAgorot(amount)!) : ""}</span>
                  <small>{edit?.linked ? "לפי החיוב" : "Apple Pay"}</small>
                </span>
              ) : (
                <button type="button" className="xp-back" onClick={() => setStep(1)}>
                  <span className="num">{amountOk ? formatShekels(shekelsToAgorot(amount)!) : ""}</span>
                  <small>שינוי</small>
                </button>
              )}
              <span>{edit ? "עריכה" : "על מה?"}</span>
              <button type="button" className="xp-x" onClick={closeSheet} aria-label="סגירה" />
            </div>

            <input
              ref={vendorRef}
              className="xp-input big"
              placeholder="קפה, דלק, ספר..."
              aria-label="על מה ההוצאה"
              aria-required="true"
              autoComplete="off"
              value={vendor}
              enterKeyHint="done"
              onChange={(e) => typeVendor(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && save()}
            />
            {vendorHits.length > 0 && (
              <div className="xp-chips scroll" role="group" aria-label="מה דיווחת קודם">
                {vendorHits.map((v) => (
                  <button key={v} type="button" className="xp-chip ghost" onClick={() => pickVendor(v)}>
                    {v}
                  </button>
                ))}
              </div>
            )}

            {edit?.linked && (
              <p className="xp-note">מותאמת לחיוב בכרטיס, אז הסכום, התאריך והצד הם של החיוב. אפשר לשנות שם, סיווג והערה.</p>
            )}
            {!edit?.linked && (
            <div className="xp-seg" role="radiogroup" aria-label="אישי או עסקי">
              {SCOPES.map((s) => (
                <button
                  key={s.key}
                  type="button"
                  role="radio"
                  aria-checked={scope === s.key}
                  className={`${scope === s.key ? "on" : ""} ${s.key === "business" ? "b" : "p"}`}
                  onClick={() => {
                    setScope(s.key);
                    setCategory(null);
                    setAutoCat(null);
                    buzz(5);
                  }}
                >
                  {s.label}
                </button>
              ))}
            </div>

            )}

            {!inboxId && !edit && !payOpen && (
              <button type="button" className="xp-paysum" aria-expanded={false} onClick={() => setPayOpen(true)}>
                <span>{`שולם ב${PAYS.find((x) => x.key === pay)?.label ?? ""}`}</span>
                <u>שינוי</u>
              </button>
            )}
            {!inboxId && !edit && payOpen && (
            <div className="xp-seg four" role="radiogroup" aria-label="איך שילמת">
              {PAYS.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  role="radio"
                  aria-checked={pay === p.key}
                  className={pay === p.key ? "on" : ""}
                  onClick={() => {
                    setPay(p.key);
                    setPayOpen(false);
                    buzz(5);
                  }}
                >
                  {p.label}
                </button>
              ))}
            </div>
            )}

            <div className="xp-chips" role="group" aria-label="סיווג">
              {shownCats.map((c) => (
                <button
                  key={c.name_he}
                  type="button"
                  className={`xp-chip${category === c.name_he ? " on" : ""}`}
                  aria-pressed={category === c.name_he}
                  onClick={() => {
                    setAutoCat(null);
                    setCategory(category === c.name_he ? null : c.name_he);
                  }}
                >
                  {c.name_he}
                </button>
              ))}
              {scopeCats.length > TOP_CATS && (
                <button type="button" className="xp-chip ghost" aria-expanded={allCats} onClick={() => setAllCats((v) => !v)}>
                  {allCats ? "פחות" : `עוד ${scopeCats.length - TOP_CATS}`}
                </button>
              )}
              {newCat === null && (
                <button type="button" className="xp-chip ghost" onClick={() => setNewCat("")}>
                  + סיווג חדש
                </button>
              )}
            </div>
            {newCat !== null && (
              <div className="xp-newcat">
                <input
                  className="xp-input"
                  value={newCat}
                  maxLength={40}
                  autoFocus
                  aria-label={scope === "business" ? "שם הסיווג העסקי החדש" : "שם הסיווג האישי החדש"}
                  placeholder={scope === "business" ? "סיווג עסקי חדש" : "סיווג אישי חדש"}
                  onChange={(e) => setNewCat(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      saveNewCat();
                    }
                  }}
                />
                <button type="button" className="xp-act primary" disabled={pending || newCat.trim().length < 2} onClick={saveNewCat}>
                  הוסף
                </button>
                <button type="button" className="xp-act" onClick={() => setNewCat(null)}>
                  ביטול
                </button>
              </div>
            )}

            {!inboxId && !edit?.linked && (
              <div className="xp-chips" role="group" aria-label="מתי">
                {[0, 1, 2].map((n) => {
                  const k = shiftKey(today, -n);
                  return (
                    <button key={k} type="button" className={`xp-chip${date === k ? " on" : ""}`} aria-pressed={date === k} onClick={() => setDate(k)}>
                      {n === 0 ? "היום" : n === 1 ? "אתמול" : "שלשום"}
                    </button>
                  );
                })}
                <button
                  type="button"
                  className={`xp-chip${date < shiftKey(today, -2) ? " on" : " ghost"}`}
                  aria-expanded={more}
                  onClick={() => setMore(true)}
                >
                  {date < shiftKey(today, -2) ? `תאריך: ${shortDate(date)}` : "תאריך אחר"}
                </button>
              </div>
            )}

            {more ? (
              <div className="xp-more">
                {!inboxId && !edit?.linked && (
                  <label>
                    <span>תאריך</span>
                    <input type="date" className="xp-input" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
                  </label>
                )}
                <label>
                  <span>הערה</span>
                  <input className="xp-input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="לא חובה" />
                </label>
              </div>
            ) : (
              <button type="button" className="xp-link" aria-expanded={false} onClick={() => setMore(true)}>
                {note ? `הערה: ${note}` : "הוספת הערה"}
              </button>
            )}

            <button type="button" className="xp-save" disabled={!canSave} onClick={save}>
              {pending ? "שומר..." : !category && amountOk && vendor.trim() ? "בחר סיווג" : edit ? "שמור שינויים" : "שמור הוצאה"}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
