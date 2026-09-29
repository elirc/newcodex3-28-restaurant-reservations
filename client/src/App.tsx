import { useState } from "react";

const tables = [
  { id: "t1", label: "T1", capacity: 2, x: 20, y: 40, occupied: false },
  { id: "t2", label: "T2", capacity: 2, x: 120, y: 40, occupied: true },
  { id: "t3", label: "T3", capacity: 4, x: 220, y: 40, occupied: false },
  { id: "t4", label: "T4", capacity: 6, x: 80, y: 160, occupied: false }
];

export default function App() {
  const [partySize, setPartySize] = useState(2);
  const [booked, setBooked] = useState(false);

  return (
    <main className="reservation-shell">
      <section className="widget">
        <h1>Little Star</h1>
        <label>Party size<input type="number" min={1} value={partySize} onChange={(event) => setPartySize(Number(event.target.value))} /></label>
        <button onClick={() => setBooked(true)}>Book 7:00 PM</button>
        {booked && <strong>Confirmed. SMS sent.</strong>}
      </section>

      <section className="floor">
        <h2>Floor</h2>
        <div className="floor-plan">
          {tables.map((table) => (
            <div className={table.occupied ? "table occupied" : "table"} key={table.id} style={{ left: table.x, top: table.y }}>
              {table.label}<small>{table.capacity}</small>
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}
