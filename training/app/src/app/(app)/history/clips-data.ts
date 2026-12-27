import type { createClient } from "@/lib/supabase/server";
import type { Clip } from "@/lib/clips";
import { readAll } from "@/lib/plan-store";

// Every technique clip, newest first. Read only, after requireOwner() in the
// caller. The file's place in the bucket is not sent to the phone: it asks for
// a signed URL by id. Null = the read failed, which is not "no clips yet".
type Db = Awaited<ReturnType<typeof createClient>>;

export const CLIP_COLUMNS = "id, exercise_id, movement, clip_date, reps, weight_kg, note";

export async function readClips(db: Db): Promise<Clip[] | null> {
  try {
    return await readAll<Clip>((a, b) =>
      db.from("training_clips").select(CLIP_COLUMNS).order("clip_date", { ascending: false }).order("id").range(a, b),
    );
  } catch (e) {
    console.error("clips: read failed", e instanceof Error ? e.message : e);
    return null;
  }
}
