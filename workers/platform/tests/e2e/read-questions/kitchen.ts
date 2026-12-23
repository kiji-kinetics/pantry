/** Questions of a baker for each read of the Kitchen, not the words of the read. */
export const KITCHEN_QUESTIONS = {
  "recipe_steps.read": {
    en: [
      "How many minutes does the croissant dough rest before we shape it?",
      "Can one person make the lemon tart alone, or do two people need to work on it?",
      "Which steps of the baguette need the deck oven?",
    ],
    ja: [
      "クロワッサンの生地は成形の前に何分休ませますか？",
      "バゲットはどの手順でデッキオーブンを使いますか？",
      "レモンタルトは一人で全部作れますか？",
    ],
  },
  "recipe_proposal.read": {
    en: [
      "You wanted to add a step to the brioche. What exactly was it?",
      "What happens to the recipe if I say yes to your suggestion?",
      "Is there still a change of the latte that I must accept?",
    ],
    ja: [
      "ブリオッシュに足したいと言っていた手順は何ですか？",
      "提案を承認すると、レシピはどうなりますか？",
      "ラテの変更で、私がまだ返事をしていないものはありますか？",
    ],
  },
  "kitchen_scenarios.read": {
    en: [
      "Which kitchen simulations have we kept?",
      "Do we already have a trial plan for a Christmas morning?",
      "Show me the shift experiments that we made in the simulator.",
    ],
    ja: [
      "今まで作った厨房のシミュレーションを見せてください。",
      "クリスマスの朝を試したシナリオはもうありますか？",
      "シミュレーターで試したシフトを全部教えてください。",
    ],
  },
  "kitchen_scenario.read": {
    en: [
      "How many bakers did I put in the Saturday simulation?",
      "What did the first version of the Christmas scenario look like?",
      "How many batches of buns are in the busy morning scenario?",
    ],
    ja: [
      "土曜日のシミュレーションには何人のスタッフを入れましたか？",
      "クリスマスのシナリオは最初どんな内容でしたか？",
      "忙しい朝のシナリオでは、パンを何回焼きますか？",
    ],
  },
  "kitchen_scenario_costs.read": {
    en: [
      "If we ran the shift like the Saturday simulation, how much would the staff cost?",
      "How much would we throw away in the busy morning scenario?",
      "Which oven uses the most power in the trial shift?",
    ],
    ja: [
      "土曜日のシミュレーション通りに動くと、人件費はいくらですか？",
      "忙しい朝のシナリオでは、どのくらい廃棄が出ますか？",
      "試しのシフトで電気をいちばん使うオーブンはどれですか？",
    ],
  },
  "physics_jobs.read": {
    en: [
      "Is the robot simulation finished, or is it still running?",
      "Why did the last robot test stop?",
      "Which floors did we test with the robot arm?",
    ],
    ja: [
      "ロボットのシミュレーションは終わりましたか、まだ動いていますか？",
      "前回のロボットのテストはなぜ止まりましたか？",
      "ロボットアームでどのレイアウトを試しましたか？",
    ],
  },
  "physics_recording.read": {
    en: [
      "Did the robot test save a video that I can replay?",
      "How many files did the robot simulation leave?",
      "Which robot stations are in the recorded test?",
    ],
    ja: [
      "ロボットのテストは後から再生できるように保存されましたか？",
      "ロボットのシミュレーションはファイルをいくつ残しましたか？",
      "記録されたテストにはどのロボットの作業台がありますか？",
    ],
  },
} as const;
