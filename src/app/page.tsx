import { Scanner } from "./scanner";

export default function Home() {
  return (
    <main className="page">
      <header className="intro">
        <h1>Lint</h1>
        <p>Lint turns the leftovers in your wallet into AI you can use.</p>
        <p className="muted">
          Paste any address to see what is lying around. Nothing is signed and nothing moves.
        </p>
      </header>
      <Scanner />
    </main>
  );
}
