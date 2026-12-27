import { type Clip, clipMime } from "@/lib/clips";
import type { ClipInput } from "./clips-actions";

// ── Phone side of an upload: sign, send, save ────────────────────────────────

export type ClipActions = {
  start: (input: { mime: string; size: number }) => Promise<{ path: string; url: string } | null>;
  save: (input: ClipInput) => Promise<Clip | null>;
  discard: (path: string) => Promise<void>;
  urls: (ids: string[]) => Promise<Record<string, string> | null>;
  remove: (id: string) => Promise<boolean>;
};

export type UploadFailure = "sign" | "send" | "save" | "unsure" | "cancelled";

// XHR and not fetch: only XHR reports how much of the body has gone out.
function putFile(url: string, file: File, mime: string, onProgress: (part: number) => void, signal: AbortSignal): Promise<boolean> {
  return new Promise((done) => {
    const xhr = new XMLHttpRequest();
    const stop = () => xhr.abort();
    const end = (ok: boolean) => {
      signal.removeEventListener("abort", stop);
      done(ok);
    };
    xhr.open("PUT", url);
    xhr.setRequestHeader("content-type", mime);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => end(xhr.status >= 200 && xhr.status < 300);
    xhr.onerror = xhr.onabort = () => end(false);
    if (signal.aborted) return end(false);
    signal.addEventListener("abort", stop);
    xhr.send(file);
  });
}

export async function uploadClip(
  actions: ClipActions,
  file: File,
  details: Omit<ClipInput, "path">,
  onProgress: (part: number) => void,
  signal: AbortSignal,
): Promise<Clip | UploadFailure> {
  const mime = clipMime(file);
  const slot = mime ? await actions.start({ mime, size: file.size }).catch(() => null) : null;
  if (!slot || !mime) return signal.aborted ? "cancelled" : "sign";
  const sent = await putFile(slot.url, file, mime, onProgress, signal);
  if (!sent || signal.aborted) {
    // The server also sweeps what this misses, on the next upload.
    void actions.discard(slot.path).catch(() => {});
    return signal.aborted ? "cancelled" : "send";
  }
  try {
    const clip = await actions.save({ ...details, path: slot.path });
    return clip ?? "save"; // the server already cleaned the file
  } catch {
    // The line dropped: the row may exist. One more ask tells, or saves it.
    const clip = await actions.save({ ...details, path: slot.path }).catch(() => undefined);
    return clip === undefined ? "unsure" : (clip ?? "save");
  }
}
