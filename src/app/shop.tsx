"use client";

import { useCallback, useEffect, useState } from "react";
import { BooksPanel, type Books } from "./books-panel";
import { Street } from "./decor";
import { Machine } from "./machine";
import type { Mood } from "./neko";

/**
 * The cat's mood comes from the agent's real books: fed when its cut covers its own costs. It naps
 * until Lint has bought something; an agent run with nothing to sell doesn't count as being fed.
 */
export function moodOf(books: Books | null): Mood {
  if (!books || books.leftoversBought.count === 0) return "waiting";
  return books.agent.netUsd >= 0 ? "fed" : "hungry";
}

/**
 * The shopfront: banners on the street to the left, the machine in the middle, and the agent's
 * books on the right, so they stay in view instead of sitting at the bottom of the page.
 */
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
    <div className="shop">
      <Street />
      <Machine mood={moodOf(books)} onActivity={() => load().catch(() => undefined)} />
      <div className="ledger-col">
        <BooksPanel books={books} mood={moodOf(books)} />
      </div>
    </div>
  );
}
