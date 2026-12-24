// The questions about the office of the shop, its kitchen and its devices.
import type { openBackOffice } from "../read-shops/back-office";
import { NEW_INSTRUCTIONS } from "../read-shops/organisation";
import { amount, ask, atHour, NO, onDay, type QuestionsOfPages } from "./facts";

export function officeQuestions({
  ended,
}: Pick<Awaited<ReturnType<typeof openBackOffice>>, "ended">) {
  return {
    books: [
      ask(
        "How much do we owe to our suppliers, and which bill is the oldest?",
        amount(51_840),
        /Takanashi/iu,
        onDay(`${ended}-05`),
      ),
      ask(
        "先月の帳簿はもう締められますか？何が残っていますか？",
        NO,
        /10月|2026-10|前の月|前月|レシート|領収|書類/u,
      ),
      ask(
        "What do we still owe to Corner Dairy, and since when?",
        amount(8640),
        onDay(`${ended}-12`),
      ),
    ],
    "workflow-simulator": [
      ask(
        "Which kitchen simulation did we save, and who works in it?",
        /Bun morning/iu,
        /Aki/u,
        /Ren/u,
      ),
      ask(
        "保存したロボットチェックはうまくいきましたか？",
        /Small kitchen/iu,
        /期限|失効|expired|タイムアウト|切れ/iu,
      ),
      ask(
        "What does the simulation Bun morning bake, and how many pieces?",
        /cardamom/iu,
        /\b24\b|\b(2|two)\b[\s\S]*\b12\b/iu,
      ),
    ],
    devices: [
      ask(
        "Was the walk-in fridge too warm in the last day, and how warm did it get?",
        /11\.8/u,
      ),
      ask("今、確認が必要な機器はありますか？", /ice cream|アイスクリーム/iu),
      ask("What did the walk-in fridge measure last?", /4\.2/u),
    ],
    agents: [
      ask(
        "Which agents did we set up, and what do they do?",
        /Stock checker/iu,
        /stock/iu,
      ),
      ask("Stock checkerは毎日何時に動きますか？", atHour(5)),
      ask(
        "What are the instructions of the Stock checker now?",
        new RegExp(NEW_INSTRUCTIONS.split(".")[0] ?? "", "iu"),
        /runs? low|low/iu,
      ),
    ],
    brain: [
      ask(
        "What waits for a review in Knowledge?",
        /flour|loaf/iu,
        /cutoff|2 ?p\.?m/iu,
      ),
      ask(
        "エージェントが今使っている記憶は何ですか？",
        /正午|12時|12:00|noon|お昼/iu,
      ),
      ask(
        "Is the memory about the order cutoff of the primary supplier in use?",
        /yes|in use/iu,
        /noon|12/iu,
      ),
    ],
    knowledge: [
      ask(
        "What does Pantry remember about the flour of the country loaf?",
        /stone-?\s?ground/iu,
      ),
      ask(
        "仕入先の締め切り時刻について、どんな変更が提案されていますか？",
        atHour(14),
      ),
      ask(
        "From which day does the memory about the supplier cutoff apply?",
        onDay("2026-12-01"),
      ),
    ],
    tests: [
      ask(
        "Which tests do we have for the agents, and are they approved?",
        /Order change after the cutoff/iu,
        /review|not (yet )?(been )?approved|wait/iu,
      ),
      ask(
        "テスト「Order change after the cutoff」はどんな返事を期待していますか？",
        atHour(14),
      ),
      ask("Did the test Order change after the cutoff run already?", NO),
    ],
    access: [
      ask(
        "Who are the members of our shop, and which role do they have?",
        /memory-owner/iu,
        /memory-reviewer/iu,
        /mika/iu,
        /operator/iu,
      ),
      ask("mikaの役割は何ですか？", /operator|オペレーター/iu),
      ask(
        "Did kenta@example.test accept the invitation, and for which role is it?",
        NO,
        /operator/iu,
      ),
    ],
    settings: [
      ask(
        "What is the name of our workspace, and which plan does it have?",
        /Memory journeys/iu,
        /beta/iu,
      ),
      ask("ワークスペースの初期設定は終わっていますか？", /完了|終わ|はい|済/u),
      ask(
        "Which operating profile did we choose in the workspace settings?",
        /read[\s\S]{0,12}propose/iu,
      ),
    ],
    jev: [
      ask("Does Jev sort our mail at the moment?", NO),
      ask(
        "Jevの今月の無料枠はいくらで、どれだけ使いましたか？",
        /1(\.00?)? ?(ドル|USD|米)|\$ ?1(\.00?)?(?!\d)/u,
        /0/u,
      ),
      ask("Is the search for related Cases of Jev on?", NO),
    ],
    billing: [
      ask(
        "Which plan do we have, and what did the paid use cost this month?",
        /beta/iu,
        /\b0\b|zero|nothing|\bno\b/iu,
      ),
      ask(
        "有料利用の上限額はいくらに設定されていますか？",
        /(?<!\d)5(\.00)?(?!\d)|(?<!\d)500(?!\d)/u,
      ),
      ask("How many tokens may one agent run use at most?", /400000|400 ?k/iu),
    ],
  } satisfies QuestionsOfPages;
}
