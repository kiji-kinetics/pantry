/** Questions of a baker for each read of Brain, not the words of the read. */
export const BRAIN_QUESTIONS = {
  "agent_work.read": {
    en: [
      "What did you do this morning?",
      "Did the nightly schedule run, or did it fail?",
      "What is the mail agent working on right now?",
    ],
    ja: [
      "今朝は何をしましたか？",
      "昨夜のスケジュールは実行されましたか？失敗しましたか？",
      "メールのエージェントは今、何の作業をしていますか？",
    ],
  },
  "agent_work_steps.read": {
    en: [
      "Go through that job step by step for me.",
      "At which step did the agent stop with an error?",
      "Which tools did the agent use to write the reply?",
    ],
    ja: [
      "その作業の手順を順番に教えてください。",
      "エージェントはどの手順でエラーになりましたか？",
      "返信を書くのにどのツールを使いましたか？",
    ],
  },
  "agent_work_step.read": {
    en: [
      "Show me the full content of that one step.",
      "What exactly did the tool answer at step 4?",
      "What did the agent send to the tool in this step?",
    ],
    ja: [
      "その手順の内容を全部見せてください。",
      "手順4でツールは何と答えましたか？",
      "この手順でエージェントは何を入力しましたか？",
    ],
  },
  "memories.read": {
    en: [
      "What do you remember about our flour supplier?",
      "Have you learned anything new that I must review?",
      "What facts do you know about how we like to work?",
    ],
    ja: [
      "小麦粉の仕入先について何を覚えていますか？",
      "私が確認する新しいメモリーはありますか？",
      "うちの店の好みについて、何を記憶していますか？",
    ],
  },
  "memory.read": {
    en: [
      "Where does that memory come from, and who accepted it?",
      "How did this memory change over time?",
      "Is there an older version of what you remember here?",
    ],
    ja: [
      "そのメモリーの根拠は何ですか？誰が承認しましたか？",
      "このメモリーはどう変わりましたか？",
      "このメモリーの前の版はありますか？",
    ],
  },
  "agent_tests.read": {
    en: [
      "Which tests do we have for the mail agent?",
      "Is there an agent test that waits for my review?",
      "How do we check that the agents answer well?",
    ],
    ja: [
      "メールのエージェントにはどんなテストがありますか？",
      "確認待ちのエージェントのテストはありますか？",
      "エージェントの答えが正しいか、どのテストで確かめますか？",
    ],
  },
  "agent_test.read": {
    en: [
      "Did the agent pass this test the last time?",
      "Which scenario of the test failed, and why?",
      "What does this test expect the agent to answer?",
    ],
    ja: [
      "このテストは前回合格しましたか？",
      "テストのどのシナリオが不合格でしたか？",
      "このテストはエージェントに何を期待していますか？",
    ],
  },
} as const;
