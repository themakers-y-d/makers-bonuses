import "../rooms.css";

// One sentence about the plan file: it is broken, or it did not enter yet.
export function PlanNotice({ text }: { text: string }) {
  return (
    <div className="rx-page pn">
      <p className="rx-alert" role="status">
        {text}
      </p>
    </div>
  );
}
