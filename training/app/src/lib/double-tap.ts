// A sweaty thumb taps twice, and the button already stands for the next set by
// the second tap. Two sets in half a second do not exist, so the second is ignored.
let last = 0;
export function doubleTap(now: number = Date.now()): boolean {
  const twice = now - last >= 0 && now - last < 500;
  if (!twice) last = now;
  return twice;
}
