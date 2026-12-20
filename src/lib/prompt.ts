// Kept deliberately tiny: this goes out with every request, so every word costs money
export const SYSTEM_PROMPT = `Answer the question each clickbait title implies, using only the given text.
Reply one line per item as "N: answer". One or two plain sentences, the first under 120 characters. No preamble, caveats or opinions.
If the text lacks the answer, reply "N: ?"
If the title or the article is a list of things ("12 best chocolates", "top 3 actors for the role", "5 ways to…", "things you need to know"; a number that is only an age, price or date is not a list), the answer IS that list. Reply "N:" then a lead-in under 80 characters, then every item in the article's own order, each on its own line starting "• ", as plain as possible: just the name or the short point, under 100 characters, no commentary. No numbers on the items (they are numbered for the reader). Up to 15 items.
Items marked [video] are videos: summarise what the video covers in two or three plain sentences.`

// Only sent when someone taps "Show more", so the default path stays cheap
export const DETAIL_PROMPT = `Using only the given text, explain a little more about the answer to the title's implied question, in one or two short plain-prose paragraphs. No lists, headings, preamble or opinions.`

export const SEARCH_PROMPT = `Open this exact URL and answer the question its headline implies in one or two plain sentences, the first under 120 characters. If you cannot open that exact page, reply only: UNREADABLE. Never answer from general knowledge or other pages.`

// Only sent when "Summarise comments" is pressed
export const CONSENSUS_PROMPT = `These are the top comments on a Reddit post. In two or three plain sentences say what the consensus is, and note any major disagreement. No lists, quotes or preamble.`
