export type QuoteCategory = "nietzsche" | "funny" | "stoic" | "craft";

export type AlmanacQuote = {
  text: string;
  author: string;
  category: QuoteCategory;
};

export const QUOTE_CATEGORY_LABELS: Record<QuoteCategory | "all", string> = {
  all: "All",
  nietzsche: "Nietzsche",
  funny: "Wit",
  stoic: "Stoic",
  craft: "Craft",
};

/** Curated Almanac daily aphorisms: Nietzsche, sharp humor, Stoics, and builders. */
export const ALMANAC_QUOTES: AlmanacQuote[] = [
  // Nietzsche
  {
    text: "One must still have chaos in oneself to be able to give birth to a dancing star.",
    author: "Friedrich Nietzsche",
    category: "nietzsche",
  },
  {
    text: "He who has a why to live for can bear almost any how.",
    author: "Friedrich Nietzsche",
    category: "nietzsche",
  },
  {
    text: "Become who you are.",
    author: "Friedrich Nietzsche",
    category: "nietzsche",
  },
  {
    text: "Without music, life would be a mistake.",
    author: "Friedrich Nietzsche",
    category: "nietzsche",
  },
  {
    text: "And those who were seen dancing were thought to be insane by those who could not hear the music.",
    author: "Friedrich Nietzsche",
    category: "nietzsche",
  },
  {
    text: "The snake which cannot cast its skin has to die. As well the minds which are prevented from changing their opinions.",
    author: "Friedrich Nietzsche",
    category: "nietzsche",
  },
  {
    text: "There are no facts, only interpretations — now go ship the PR anyway.",
    author: "Nietzsche (barely paraphrased)",
    category: "nietzsche",
  },
  {
    text: "In heaven, all the interesting people are missing.",
    author: "Friedrich Nietzsche",
    category: "nietzsche",
  },

  // Funny & Dry Wit
  {
    text: "I love deadlines. I love the whooshing noise they make as they go by.",
    author: "Douglas Adams",
    category: "funny",
  },
  {
    text: "Weeks of coding can easily save you hours of planning.",
    author: "Engineering Proverb",
    category: "funny",
  },
  {
    text: "The trouble with having an open mind is that people will insist on coming along and trying to put things in it.",
    author: "Terry Pratchett",
    category: "funny",
  },
  {
    text: "Before you criticize someone, walk a mile in their shoes. That way, when you criticize them, you're a mile away and you have their shoes.",
    author: "Jack Handey",
    category: "funny",
  },
  {
    text: "I can resist everything except temptation — and refactoring a working file at 1 AM.",
    author: "Oscar Wilde (updated)",
    category: "funny",
  },
  {
    text: "I am not procrastinating; I am strategically letting future me handle this with fresher eyes.",
    author: "Almanac Field Notes",
    category: "funny",
  },
  {
    text: "Two things are infinite: the universe and unread browser tabs. And I'm not sure about the universe.",
    author: "Modernized Einstein",
    category: "funny",
  },
  {
    text: "If at first you don't succeed, call it version 0.1 and write a changelog.",
    author: "Shipwright's Axiom",
    category: "funny",
  },

  // Stoic & Existential
  {
    text: "The impediment to action advances action. What stands in the way becomes the way.",
    author: "Marcus Aurelius",
    category: "stoic",
  },
  {
    text: "We suffer more often in imagination than in reality.",
    author: "Seneca",
    category: "stoic",
  },
  {
    text: "In the midst of winter, I found there was, within me, an invincible summer.",
    author: "Albert Camus",
    category: "stoic",
  },
  {
    text: "Waste no more time arguing what a good builder should be. Be one.",
    author: "Marcus Aurelius",
    category: "stoic",
  },
  {
    text: "Luck is what happens when preparation meets opportunity.",
    author: "Seneca",
    category: "stoic",
  },

  // Craft & First Principles
  {
    text: "Less, but better.",
    author: "Dieter Rams",
    category: "craft",
  },
  {
    text: "The first principle is that you must not fool yourself — and you are the easiest person to fool.",
    author: "Richard Feynman",
    category: "craft",
  },
  {
    text: "Simplicity is the ultimate sophistication.",
    author: "Leonardo da Vinci",
    category: "craft",
  },
  {
    text: "How we spend our days is, of course, how we spend our lives.",
    author: "Annie Dillard",
    category: "craft",
  },
  {
    text: "Taste is what happens when you care enough to notice what everyone else walks past.",
    author: "Studio Note",
    category: "craft",
  },
];

/** Stable daily quote index so SSR and hydration always agree on initial render. */
export function dailyQuoteIndex(date: Date = new Date()): number {
  const daySeed = date.getFullYear() * 372 + (date.getMonth() + 1) * 31 + date.getDate();
  return Math.abs(daySeed) % ALMANAC_QUOTES.length;
}
