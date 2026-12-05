import { BooksPanel } from "./books-panel";
import { Machine } from "./machine";

export default function Home() {
  return (
    <main className="page">
      <Machine />
      <BooksPanel />
    </main>
  );
}
