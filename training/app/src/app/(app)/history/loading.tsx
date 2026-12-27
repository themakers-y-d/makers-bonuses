import "../../rooms.css";
import "../../history.css";

// The first tap on "היסטוריה" answers at once, while the year is being read.
export default function HistoryLoading() {
  return (
    <div className="content" aria-busy="true">
      <div className="page-head">
        <h1>היסטוריה</h1>
      </div>
      <div className="hx rx-page">
        <section className="hx-sec">
          <h2 className="hx-h rx-cas">טוען את האימונים</h2>
          <div className="hx-cal" aria-hidden="true">
            {Array.from({ length: 35 }, (_, i) => (
              <span key={i} className="hx-day" />
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
