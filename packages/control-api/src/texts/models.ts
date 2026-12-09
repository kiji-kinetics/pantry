import { defineServerTexts } from "@kiji-kinetics/std/language";

/**
 * The descriptions of the models in the chat's model menu. The server sends
 * the English description (`MODEL_TEXTS.text`), and the menu shows the
 * description of its person's language (`MODEL_TEXTS.in`). A model name stays
 * as it is.
 */
export const MODEL_TEXTS = defineServerTexts({
  // A ChatGPT plan.
  "Most capable for complex research and connector design.":
    "複雑な調査とコネクターの設計に最も強いモデルです。",
  "Strong reasoning for demanding work.":
    "難しい作業に向いた、推論の強いモデルです。",
  "Balanced intelligence and speed.":
    "性能と速さのバランスが取れたモデルです。",
  "Fast for everyday requests.": "日々の依頼に速く答えるモデルです。",

  // Claude.
  "Most capable Claude for complex research and planning.":
    "複雑な調査と計画に最も強い Claude です。",
  "Balanced Claude intelligence for everyday work.":
    "日々の作業に向いた、バランスの良い Claude です。",
  "The earlier Sonnet, for chats that began on it.":
    "以前の Sonnet です。このモデルで始めたチャットに使います。",

  // Gemini.
  "The lowest-cost Gemini 4 model, for everyday work.":
    "Gemini 4 で最も低価格なモデルです。日々の作業に使います。",
  "Gemini 4 for demanding research and planning.":
    "難しい調査と計画のための Gemini 4 です。",
  "Gemini 4 at the price of Carbon, for everyday and complex work.":
    "Carbon と同じ価格の Gemini 4 です。日々の作業にも複雑な作業にも使えます。",
  "The highest-priced Gemini 4 model, for the hardest work.":
    "Gemini 4 で最も高価格なモデルです。最も難しい作業に使います。",

  // The one model of a route with no menu.
  "The model configured for this workspace inference source.":
    "このワークスペースのAIアカウントに設定されたモデルです。",
});
