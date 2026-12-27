// A sweaty thumb taps twice, and the button already stands for the next set by
// the second tap. Two sets on one button in half a second do not exist, so the
// second is ignored. Another button is another set, however fast it came.
let last = { button: "", at: 0 };
export function doubleTap(button: string, now: number = Date.now()): boolean {
  const since = now - last.at;
  const twice = last.button === button && since >= 0 && since < 500;
  if (!twice) last = { button, at: now };
  return twice;
}
