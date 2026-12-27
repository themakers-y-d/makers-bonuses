import { requireOwner } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { TrainingPr } from "@/lib/training";
import { addDays } from "@/lib/training";
import { israelToday, planStore, readAll } from "@/lib/plan-store";
import { loadProgram } from "@/lib/plan-sync";
import { PlanNotice } from "../PlanNotice";
import { readWindow } from "./history-data";
import { loadOlderHistory } from "./history-actions";
import { readClips } from "./clips-data";
import { clipUrls, deleteClip, discardClipUpload, saveClip, startClipUpload } from "./clips-actions";
import { HistoryError, HistoryView } from "./HistoryView";
import planFile from "../../../../plan/plan.json";

// ── /history: consistency, progress per lift, records, every workout ─────────
// The visit loads the last year; older years come on demand (history-actions).
// If any read of the log fails the page says so instead of drawing a history
// with holes in it. The technique clips fail on their own, inside their card.

const clipActions = { start: startClipUpload, save: saveClip, discard: discardClipUpload, urls: clipUrls, remove: deleteClip };

async function load(today: string) {
  try {
    const db = await createClient();
    const [plan, prs, first, clips] = await Promise.all([
      loadProgram(planFile, planStore(db)),
      readAll<TrainingPr>((a, b) => db.from("training_prs").select("*").order("pr_date", { ascending: false }).order("id").range(a, b)),
      readWindow(db, addDays(today, 1), true), // +1: a phone east of Israel is already on tomorrow
      readClips(db),
    ]);
    return { plan, prs, first, clips };
  } catch (e) {
    console.error("history: read failed", e instanceof Error ? e.message : e);
    return null;
  }
}

export default async function HistoryPage() {
  await requireOwner();
  const today = israelToday();
  const data = await load(today);
  const { program, notice } = data?.plan ?? { program: null, notice: null };

  return (
    <div className="content">
      <div className="page-head">
        <h1>היסטוריה</h1>
      </div>
      {!data && <HistoryError />}
      {notice && <PlanNotice text={notice} />}
      {data && program && (
        <HistoryView {...program} prs={data.prs} first={data.first} clips={data.clips} serverToday={today} loadOlder={loadOlderHistory} clipActions={clipActions} />
      )}
    </div>
  );
}
