"use client";

import { useCallback, useEffect, useState } from "react";
import { BooksPanel, type Books } from "./books-panel";
import { Machine } from "./machine";
import type { Mood } from "./neko";

/** The cat's mood comes from the agent's real books: fed when its cut covers its own costs. */
export function moodOf(books: Books | null): Mood {
  if (!books || (books.leftoversBought.count === 0 && books.recentRuns.length === 0)) return "waiting";
  return books.agent.netUsd >= 0 ? "fed" : "hungry";
}

/** Holds the agent's books once for the whole page, so the machine's cat and the books agree. */
export function Shop() {
  const [books, setBooks] = useState<Books | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/books");
    if (res.ok) setBooks(await res.json());
  }, []);

  useEffect(() => {
    load().catch(() => undefined);
    const id = setInterval(() => load().catch(() => undefined), 30_000);
    return () => clearInterval(id);
  }, [load]);

  return (
    <>
      <Machine mood={moodOf(books)} onActivity={() => load().catch(() => undefined)} />
      <BooksPanel books={books} mood={moodOf(books)} />
    </>
  );
}
