// Digits that roll. `value` is what mmss() gives. Keys run from the right, so
// 10:00 to 9:59 takes a column off the left and the others keep rolling.
const DIGITS = Array.from("0123456789");

export function Roll({ value }: { value: string }) {
  const chars = [...value];
  return (
    <span className="rx-roll" role="timer" aria-label={value} data-len={chars.length}>
      {chars.map((c, k) => {
        const key = chars.length - k;
        return /\d/.test(c) ? (
          <span key={key} className="rx-d" aria-hidden="true">
            <span className="rx-col" style={{ transform: `translateY(-${Number(c) * 10}%)` }}>
              {DIGITS.map((x) => (
                <i key={x}>{x}</i>
              ))}
            </span>
          </span>
        ) : (
          <span key={key} className="rx-colon" aria-hidden="true" />
        );
      })}
    </span>
  );
}
