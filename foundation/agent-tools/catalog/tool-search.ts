/**
 * The order of the matches of `tool_search`. A question is in the words of
 * the person, in English or in Japanese, and a tool is described for the
 * model. So a word counts more when few tools have it, and the words that
 * people use for a tool (`search` of its definition) count three times, or two
 * times for another form of the word.
 */

type SearchedTool = Readonly<{
  name: string;
  description: string;
  /** The words that people use for the tool, in each language. */
  search: string | null;
}>;

/** The best matches first. A tool with no common word is not a match. */
export function rankTools<Tool extends SearchedTool>(
  query: string,
  tools: readonly Tool[],
  limit: number,
): Tool[] {
  const text = foldText(query);
  const named = new Set(text.split(/[\s,]+/u));
  const documents = tools.map((tool) => ({
    tool,
    own: searchTerms(`${tool.name} ${tool.search ?? ""}`),
    described: searchTerms(tool.description),
  }));
  const words = [...searchTerms(text)];
  const content = words.filter((word) => !ENGLISH_GRAMMAR.has(word));
  const terms = (content.length === 0 ? words : content).map((term) => {
    const holders = documents.filter(
      ({ own, described }) =>
        found(own, term) !== null || found(described, term) !== null,
    ).length;
    const rare = Math.log(1 + tools.length / Math.max(holders, 1));
    return { term, weight: HALF_GRAMMAR.test(term) ? rare / 2 : rare };
  });
  return documents
    .map(({ tool, own, described }) => {
      const name = foldText(tool.name);
      // A query can name several tools: each named tool comes before a tool
      // whose description only repeats the words of the names.
      let score =
        name === text
          ? 1000
          : named.has(name)
            ? 500
            : name.includes(text)
              ? 100
              : 0;
      for (const { term, weight } of terms) {
        const inOwn = found(own, term);
        if (inOwn !== null) score += (inOwn === "word" ? 3 : 2) * weight;
        else if (found(described, term) !== null) score += weight;
      }
      return { tool, score };
    })
    .filter(({ score }) => score > 0)
    .sort(
      (first, second) =>
        second.score - first.score ||
        first.tool.name.localeCompare(second.tool.name),
    )
    .slice(0, limit)
    .map(({ tool }) => tool);
}

function foldText(text: string): string {
  return text.normalize("NFKC").toLowerCase().trim();
}

/**
 * The terms of a text. Japanese has no space between its words, so each pair
 * of neighbour characters is a term. A pair of only Hiragana is grammar in
 * almost each case, so it is not one.
 */
function searchTerms(text: string): Set<string> {
  const folded = foldText(text);
  const terms = new Set<string>(folded.match(/[a-z0-9]+/gu) ?? []);
  for (const [run] of folded.matchAll(
    /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー々]+/gu,
  )) {
    const characters = [...run];
    if (characters.length === 1) terms.add(run);
    for (let index = 0; index + 1 < characters.length; index += 1) {
      const pair = `${characters[index]}${characters[index + 1]}`;
      if (!/^\p{Script=Hiragana}+$/u.test(pair)) terms.add(pair);
    }
  }
  return terms;
}

/** A pair with one Hiragana is half of a word and half grammar: "ーは". */
const HALF_GRAMMAR = /^\p{Script=Hiragana}|\p{Script=Hiragana}$/u;

/**
 * The words of an English question that name nothing. Each question has some,
 * so they must not choose between two tools.
 */
const ENGLISH_GRAMMAR: ReadonlySet<string> = new Set(
  (
    "a an the is are was were be been am do does did have has had can could " +
    "will would should may i me my we us our you your it its this that these " +
    "those there what which of to in on at for from by with and or as if any " +
    "please now today one more again"
  ).split(" "),
);

/** The shortest word that also finds its longer forms: "sale" finds "sales". */
const SHORTEST_STEM = 4;

/** The word itself, another form of it ("waits" and "waiting"), or null. */
function found(
  terms: ReadonlySet<string>,
  term: string,
): "word" | "form" | null {
  if (terms.has(term)) return "word";
  if (!/^[a-z]+$/u.test(term)) return null;
  for (const other of terms) {
    const [short, long] =
      other.length < term.length ? [other, term] : [term, other];
    if (short.length >= SHORTEST_STEM && long.startsWith(short)) return "form";
  }
  return null;
}
