// Kept deliberately tiny: this goes out with every request, so every word costs money
export const SYSTEM_PROMPT = `Answer the question each clickbait title implies, using only the given text.
Reply one line per item as "N: answer". One or two plain sentences, the first under 120 characters. No preamble, caveats or opinions.
If the text lacks the answer, reply "N: ?"`

// Only sent when someone taps "Show more", so the default path stays cheap
export const DETAIL_PROMPT = `Using only the given text, explain a little more about the answer to the title's implied question, in one or two short plain-prose paragraphs. No lists, headings, preamble or opinions.`

export const SEARCH_PROMPT = `Open this exact URL and answer the question its headline implies in one or two plain sentences, the first under 120 characters. If you cannot open that exact page, reply only: UNREADABLE. Never answer from general knowledge or other pages.`
