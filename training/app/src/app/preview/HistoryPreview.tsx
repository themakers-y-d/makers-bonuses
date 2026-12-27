"use client";

import { toast } from "sonner";
import { PREVIEW_ONLY } from "@/lib/preview-mode";
import type { Program } from "@/lib/program";
import type { SampleLog } from "@/lib/sample";
import { addDays } from "@/lib/training";
import type { ClipActions } from "../(app)/history/clip-upload";
import { HistoryView } from "../(app)/history/HistoryView";

// The real history screen over the made up log. Uploading needs the storage of a
// real account, so it says so and stops.
const noClips: ClipActions = {
  start: async () => {
    toast(PREVIEW_ONLY);
    return null;
  },
  save: async () => null,
  discard: async () => {},
  urls: async () => null,
  remove: async () => false,
};

export function HistoryPreview({ program, log, today }: { program: Program; log: SampleLog; today: string }) {
  return (
    <HistoryView
      {...program}
      prs={[]}
      first={{ ...log, since: addDays(today, -365), hasOlder: false }}
      clips={[]}
      serverToday={today}
      loadOlder={async () => null}
      clipActions={noClips}
    />
  );
}
