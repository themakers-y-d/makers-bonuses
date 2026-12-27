import { Fragment } from "react";

// Numbers and Latin words keep their own direction inside a Hebrew line. A
// Hebrew word with a hyphen inside ("גט-אפ") stays on one line.
const LATIN = /([A-Za-z]+(?: [A-Za-z]+)*(?: ?\d+)?|\d[\d,.:]*\d|\d)/;
const HYPHENED = /([א-ת0-9]+-[א-ת0-9]+)/;

function mixed(text: string) {
  return text.split(LATIN).map((p, k) =>
    k % 2 ? (
      <span key={k} className="rx-lat" dir="ltr">
        {p}
      </span>
    ) : (
      <Fragment key={k}>{p}</Fragment>
    ),
  );
}

export function Words({ children }: { children: string }) {
  return children.split(HYPHENED).map((p, k) =>
    k % 2 ? (
      <span key={k} className="rx-nb">
        {mixed(p)}
      </span>
    ) : (
      <Fragment key={k}>{mixed(p)}</Fragment>
    ),
  );
}
