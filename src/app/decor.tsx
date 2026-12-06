/** Decorative pieces of the shopfront. None of them change what the machine does. */

/** A short noren curtain hung under the sign, with the shop's name across its panels. */
export function Noren() {
  return (
    <div className="noren" aria-hidden="true">
      {["り", "ん", "と"].map((ch) => (
        <span key={ch} className="noren-panel" lang="ja">
          {ch}
        </span>
      ))}
    </div>
  );
}

/** A gold diamond plaque, like the one on Sensō-ji's lantern: "leftovers specialty shop". */
export function ShopBadge() {
  return (
    <div className="shop-badge" aria-label="Leftovers specialty shop">
      <span lang="ja">
        残り物
        <br />
        専門店
      </span>
    </div>
  );
}

const LUCK = ["大吉", "中吉", "小吉", "末吉", "吉"];

/**
 * An omikuji slip. The luck level the agent chose is brushed large and vertical in a red frame,
 * as on a real slip; the rest of the fortune reads beside it.
 */
export function Omikuji({ text, caption = "Your fortune", small = false }: { text: string; caption?: string; small?: boolean }) {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const first = lines[0] ?? "";
  const luck = LUCK.find((l) => first.startsWith(l));
  const body = luck ? lines.slice(1) : lines;
  const luckEnglish = luck ? first.slice(luck.length).trim() : "";

  return (
    <figure className={`omikuji${small ? " small-slip" : ""}`}>
      <div className="omikuji-side" aria-hidden={!luck}>
        <span className="omikuji-title" lang="ja">
          御神籤
        </span>
        {luck && (
          <span className="omikuji-luck" lang="ja">
            {luck}
          </span>
        )}
      </div>
      <div className="omikuji-body">
        <figcaption>
          <span lang="ja">おみくじ</span> {caption}
          {luckEnglish && <strong> · {luckEnglish}</strong>}
        </figcaption>
        {body.map((line, i) => (
          <p key={i}>{line}</p>
        ))}
      </div>
    </figure>
  );
}

/** The cover of a daifukuchō, the merchant's ledger: 大福帳, brushed vertically, string-bound. */
export function DaifukuchoCover() {
  return (
    <div className="daifukucho" aria-hidden="true">
      <span className="daifukucho-title" lang="ja">
        大福帳
      </span>
      <span className="daifukucho-seal" lang="ja">
        福
      </span>
    </div>
  );
}
