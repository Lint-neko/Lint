/** A few cherry-blossom petals drifting behind the machine. Decorative only; off for reduced motion. */
const PETALS = [
  { left: "6%", delay: "0s", duration: "17s", size: 12 },
  { left: "18%", delay: "6s", duration: "21s", size: 9 },
  { left: "37%", delay: "11s", duration: "19s", size: 11 },
  { left: "63%", delay: "3s", duration: "23s", size: 10 },
  { left: "81%", delay: "9s", duration: "18s", size: 13 },
  { left: "93%", delay: "14s", duration: "22s", size: 8 },
];

export function Petals() {
  return (
    <div className="petals" aria-hidden="true">
      {PETALS.map((p, i) => (
        <span
          key={i}
          className="petal"
          style={{ left: p.left, animationDelay: p.delay, animationDuration: p.duration, width: p.size, height: p.size * 0.8 }}
        />
      ))}
    </div>
  );
}
