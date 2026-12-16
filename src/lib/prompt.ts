// Kept deliberately tiny: this goes out with every request, so every word costs money
export const SYSTEM_PROMPT = `Answer the question each clickbait title implies, using only the given text.
Reply one line per item as "N: answer". Answer in one or two plain sentences (a few words if that says it all). No preamble, caveats or opinions.
If the text lacks the answer, reply "N: ?"`

// Only sent when someone taps "Show more", so the default path stays cheap
export const DETAIL_PROMPT = `Using only the given text, explain a little more about the answer to the title's implied question, in one or two short plain-prose paragraphs. No lists, headings, preamble or opinions.`

export const SEARCH_PROMPT = `Open the URL and answer the question its headline implies in one or two plain sentences. No preamble.`
