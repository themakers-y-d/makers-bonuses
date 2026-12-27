"use client";

import "../../rooms.css";
import "../../clips.css";
import Link from "next/link";
import { type Clip, FILM_EVERY_DAYS, filmNext } from "@/lib/clips";
import { type TrainingDay, type TrainingExercise, type TrainingSession, addDays } from "@/lib/training";
import { type SetRow, movementName } from "@/lib/progress";
import { lookBook } from "@/lib/kinds";
import { Glyph, Words } from "../rooms";
import { usePaths } from "@/components/paths";
import { useStored } from "./client-hooks";

// ── A quiet reminder, once a month ───────────────────────────────────────────
// Renders nothing while a clip is under a month old, for a month after it was
// dismissed, when no loaded lift was trained lately, and when the clips could
// not be read (null): silence is better than a wrong reminder.

const KEY = "training-film-nudge-off";

export function FilmNudge({
  clips, days, exercises, sessions, sets, today,
}: {
  clips: Clip[] | null;
  days: TrainingDay[];
  exercises: TrainingExercise[];
  sessions: TrainingSession[];
  sets: SetRow[];
  today: string;
}) {
  const { history } = usePaths();
  const [off, setOff] = useStored(KEY);
  if (clips === null || (off && off > addDays(today, -FILM_EVERY_DAYS))) return null;
  const next = filmNext(clips, days, exercises, sessions, sets, today);
  if (!next) return null;
  const { kind, world } = lookBook(exercises, movementName)(next.movement);
  const again = clips.some((c) => c.movement === next.movement);
  return (
    <aside className="cl cl-nudge rx-deep" data-rw={world} aria-label="תזכורת לצלם סט">
      <div className="cl-nudge-head" data-ri={world}>
        <Glyph kind={kind} kg={null} />
        <p className="cl-name rx-cas"><Words>{`סט אחד לצילום: ${next.movement}`}</Words></p>
      </div>
      <p className="cl-text">{again ? "עבר חודש מהסרטון האחרון. סרטון חדש יופיע ליד הקודם." : "סרטון אחד עכשיו, ובעוד חודש יהיה למה להשוות."}</p>
      <div className="cl-row">
        <Link href={`${history}#clips`} className="rx-btn" data-main="">להוסיף סרטון</Link>
        <button type="button" className="rx-btn" onClick={() => setOff(today)}>לא החודש</button>
      </div>
    </aside>
  );
}
