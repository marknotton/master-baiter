// Kept deliberately tiny: this goes out with every request, so every word costs money
export const SYSTEM_PROMPT = `Answer the question each clickbait title implies, using only the given text.
Reply one line per item as "N: answer". Shortest possible: a word, number, name or one short sentence. No preamble, caveats or opinions.
If the text lacks the answer, reply "N: ?"`

export const SEARCH_PROMPT = `Open the URL and answer the question its headline implies. Shortest possible: a word, number, name or one short sentence. No preamble.`
