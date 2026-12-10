import type { RecipeStep } from "@kiji-kinetics/commerce-contracts";

import { localText } from "./language";

/*
 * The method of each recipe of the demo shop: the steps that the Recipes page
 * shows under "With method". A step names an ingredient of its recipe as a
 * mention, so that the page shows the quantity from the recipe lines.
 */

/** A text in English and in Japanese. */
type Words = readonly [english: string, japanese: string];
/**
 * One step: what to do, and a short fact such as a time or a temperature. In
 * the method of a set of flavours, `flavour` is the menu item of the one
 * flavour that the step is for.
 */
type Step = readonly [
  text: Words,
  detail?: Words,
  flavour?: string,
  time?: Time,
];
/** How long a step takes; `wait` for a step that needs no hands. */
type Time = readonly [minutes: number, kind?: "wait"];

/** A step with its time, for the preparation timeline. */
function timed(step: Step, minutes: number, kind?: "wait"): Step {
  return [
    step[0],
    step[1],
    step[2],
    kind === undefined ? [minutes] : [minutes, kind],
  ];
}

const at = (item: string): string => `@{inventory_${item}}`;
const BUTTER = at("cultured_butter");
const EGG_WHITE = at("egg_white");
const WHOLE_EGG = at("whole_egg");
const SUGAR = at("sugar");
const ALMOND = at("almond_flour");
const HAZELNUT = at("hazelnut_flour");
const FLOUR = at("pastry_flour");
const HONEY = at("honey_maple");
const SESAME = at("black_sesame");
const MATCHA = at("matcha_powder");
const HOUJICHA = at("houjicha_powder");
const GINGER = at("ginger");
const CITRUS = at("candied_citrus");
const FRUIT = at("orchard_fruit");
const ESPRESSO = at("espresso_beans");
const FILTER = at("filter_coffee_beans");
const WATER = at("water");
const MILK = at("whole_milk");
const CREAM = at("heavy_cream");
const BEEF = at("chuck_beef");
const CHICKEN = at("chicken_thigh");
const MIREPOIX = at("mirepoix_stock");
const BAG = at("financier_bag");
const HOTCAKE_BOX = at("hotcake_box");
const PIE_BOX = at("pie_box");
const PASTRY_BOX = at("pastry_box");
const CUP = at("cup_sleeve");
/** A part: the shop makes it with its own recipe. */
const SHORTCRUST = at("demo_shortcrust");

/* ---- Financiers ---- */

const BROWN_BUTTER: Step = timed(
  [
    [
      `Cook ${BUTTER} until it is brown and smells of hazelnut. Strain it and let it cool.`,
      `${BUTTER}を鍋で焦がし、ヘーゼルナッツ色になったらこして冷ます。`,
    ],
    ["Cool to 60 °C", "60 °Cまで冷ます"],
  ],
  10,
);
const SIFT: Step = timed(
  [
    [
      `Sift ${ALMOND}, ${FLOUR} and ${SUGAR} into a bowl.`,
      `${ALMOND}、${FLOUR}、${SUGAR}を合わせてボウルにふるう。`,
    ],
  ],
  5,
);
const STIR_EGG_WHITE: Step = timed(
  [
    [
      `Add ${EGG_WHITE} and stir with a whisk until smooth. Do not whip air into it.`,
      `${EGG_WHITE}を加え、泡立てないようにホイッパーでなめらかに混ぜる。`,
    ],
  ],
  5,
);
const STIR_HONEY: Step = [
  [`Warm ${HONEY} to 40 °C and stir it in.`, `${HONEY}を40 °Cに温めて混ぜる。`],
];
const ADD_BUTTER: Step = timed(
  [
    [
      "Add the brown butter in three parts and mix until the batter shines.",
      "焦がしバターを3回に分けて加え、つやが出るまで混ぜる。",
    ],
  ],
  5,
);
const REST_BATTER: Step = timed(
  [
    [
      "Cover the batter and rest it in the refrigerator.",
      "ラップをして冷蔵庫で休ませる。",
    ],
    ["Overnight, 4 °C", "一晩、4 °C"],
  ],
  720,
  "wait",
);
const FILL_MOULDS: Step = timed(
  [
    [
      "Butter the moulds. Pipe the batter to 2 mm below the edge.",
      "型にバターを塗り、生地を縁の2 mm下まで絞る。",
    ],
  ],
  10,
);
const BAKE_FINANCIERS: Step = timed(
  [
    [
      "Bake until the edges are deep gold and the centre springs back.",
      "縁が濃いきつね色になり、中央を押して弾力が出るまで焼く。",
    ],
    ["190 °C fan, 11 min", "190 °C コンベクション、11分"],
  ],
  11,
  "wait",
);
const PACK_FINANCIERS: Step = timed(
  [
    [
      `Turn the financiers out onto a rack at once. Pack each cold financier: ${BAG}.`,
      `焼き上がったらすぐ型から外し、網の上で冷ます。冷めたら1個ずつ包装する：${BAG}`,
    ],
  ],
  10,
);

/** What one flavour adds to the financier that all flavours share. */
type Flavour = Readonly<{
  /** Before the dry ingredients. */
  prepare?: Step;
  /** Into the sieve, with the dry ingredients. */
  sift?: Step;
  /** After the egg whites, before the butter. */
  stir?: Step;
  /** On the filled moulds. */
  top?: Step;
  /** On the baked financiers. */
  finish?: Step;
}>;

/** The financiers are one set of flavours: each menu item is one flavour. */
const FINANCIER_FLAVOURS: Readonly<Record<string, Flavour>> = {
  financier_black_sesame: {
    prepare: [
      [
        `Toast ${SESAME} in a dry pan for 3 minutes. Grind it to a coarse powder.`,
        `${SESAME}を乾いたフライパンで3分煎り、粗くすりつぶす。`,
      ],
    ],
    stir: [
      [
        `Stir in the ground sesame. Warm ${HONEY} to 40 °C and stir it in.`,
        `すった黒ごまを混ぜる。${HONEY}を40 °Cに温めて加える。`,
      ],
    ],
  },
  financier_hazelnut: {
    sift: [
      [
        `Sift ${HAZELNUT} with them. Keep the nibs that stay in the sieve for the top.`,
        `${HAZELNUT}も一緒にふるう。ふるいに残ったクラッシュは飾り用に取っておく。`,
      ],
    ],
    stir: STIR_HONEY,
    top: [
      [
        "Scatter the kept hazelnut nibs on each one.",
        "取っておいたヘーゼルナッツのクラッシュを散らす。",
      ],
    ],
  },
  financier_maple: {
    stir: [
      [
        `Stir in two thirds of ${HONEY}. Keep the rest for the glaze.`,
        `${HONEY}の3分の2を混ぜる。残りは仕上げ用に取っておく。`,
      ],
    ],
    finish: [
      [
        "Brush the hot financiers with the kept maple.",
        "熱いうちに、取っておいたメープルを刷毛で塗る。",
      ],
    ],
  },
  financier_matcha: {
    sift: [
      [
        `Sift ${MATCHA} with them twice, so that no lumps of matcha stay.`,
        `${MATCHA}も一緒に2回ふるい、だまを残さない。`,
      ],
    ],
    stir: STIR_HONEY,
  },
  financier_ginger_citrus: {
    prepare: [
      [
        `Grate ${GINGER} finely. Cut ${CITRUS} into 3 mm pieces.`,
        `${GINGER}を細かくすりおろす。${CITRUS}を3 mm角に刻む。`,
      ],
    ],
    stir: [["Stir in the ginger and the peel.", "生姜とピールを混ぜ込む。"]],
  },
  financier_apple_cinnamon: {
    prepare: [
      [
        `Cut ${FRUIT} into 8 mm cubes. Cook them with ${HONEY} and a pinch of cinnamon until soft, then cool them.`,
        `${FRUIT}を8 mm角に切る。${HONEY}とシナモンひとつまみを加えて柔らかくなるまで煮て、冷ます。`,
      ],
      ["Medium heat, 8 min", "中火で8分"],
    ],
    top: [
      [
        "Put a spoon of the apple on each one.",
        "りんごをスプーン1杯ずつのせる。",
      ],
    ],
  },
  financier_coffee: {
    prepare: [
      [
        `Grind ${ESPRESSO} to a very fine powder.`,
        `${ESPRESSO}を極細挽きにする。`,
      ],
    ],
    sift: [
      ["Sift the ground coffee with them.", "挽いたコーヒーも一緒にふるう。"],
    ],
    stir: STIR_HONEY,
  },
  financier_houjicha: {
    sift: [[`Sift ${HOUJICHA} with them.`, `${HOUJICHA}も一緒にふるう。`]],
    stir: STIR_HONEY,
  },
};

/**
 * The method of the set of financiers: the steps that each flavour shares,
 * and after each of them the steps of one flavour.
 */
function financierSet(): readonly Step[] {
  const flavours = Object.entries(FINANCIER_FLAVOURS);
  const of = (moment: keyof Flavour): readonly Step[] =>
    flavours.flatMap(([slug, flavour]): Step[] => {
      const step = flavour[moment];
      return step === undefined ? [] : [[step[0], step[1], slug, step[3]]];
    });
  return [
    BROWN_BUTTER,
    ...of("prepare"),
    SIFT,
    ...of("sift"),
    STIR_EGG_WHITE,
    ...of("stir"),
    ADD_BUTTER,
    REST_BATTER,
    FILL_MOULDS,
    ...of("top"),
    BAKE_FINANCIERS,
    ...of("finish"),
    PACK_FINANCIERS,
  ];
}

/* ---- Pies ---- */

const BRAISE: Words = ["150 °C, 2 h 30 min", "150 °C、2時間30分"];
const BROWN_BEEF: Step = timed(
  [
    [
      `Cut ${BEEF} into 2 cm cubes and season them. Brown them in a hot pan, in small batches.`,
      `${BEEF}を2 cm角に切り、塩こしょうをする。熱したフライパンで少しずつ焼き色をつける。`,
    ],
  ],
  15,
);
const BROWN_CHICKEN: Step = timed(
  [
    [
      `Cut ${CHICKEN} into 2 cm pieces and season them. Brown them in a hot pan, skin side first.`,
      `${CHICKEN}を2 cm角に切り、塩こしょうをする。熱したフライパンで皮目から焼き色をつける。`,
    ],
  ],
  15,
);

/** The base of each pie: a part with its own recipe. */
const SHORTCRUST_STEPS: readonly Step[] = [
  timed(
    [
      [
        `Rub cold ${BUTTER} into ${FLOUR} with the fingertips, until the mix looks like coarse sand.`,
        `冷たい${BUTTER}を${FLOUR}に指先ですり混ぜ、粗い砂のような状態にする。`,
      ],
    ],
    10,
  ),
  timed(
    [
      [
        `Add ${WHOLE_EGG} and press the dough together. Do not knead it.`,
        `${WHOLE_EGG}を加え、生地をひとまとめにする。こねない。`,
      ],
    ],
    5,
  ),
  timed(
    [
      [
        "Flatten the dough, wrap it and rest it in the refrigerator.",
        "生地を平らにしてラップで包み、冷蔵庫で休ませる。",
      ],
      ["1 h, 4 °C", "1時間、4 °C"],
    ],
    60,
    "wait",
  ),
];

/** A pie: the lid pastry, the meat, its filling, then the same assembly. */
function pie(
  meat: Step,
  filling: Step,
  /** The minutes that the filling cooks with no hands. */
  cook: number,
): readonly Step[] {
  const steps: readonly Step[] = [
    [
      [
        `Make puff pastry for the lids from ${FLOUR} and ${BUTTER}. Rest it in the refrigerator.`,
        `${FLOUR}と${BUTTER}で、ふた用のパイ生地を作る。冷蔵庫で休ませる。`,
      ],
      ["2 h, 4 °C", "2時間、4 °C"],
    ],
    meat,
    filling,
    [
      [
        "Cool the filling fully, so that it does not melt the pastry.",
        "フィリングを完全に冷ます。温かいと生地のバターが溶ける。",
      ],
      ["Below 5 °C", "5 °C以下"],
    ],
    [
      [
        `Roll ${SHORTCRUST} to 3 mm and line 12 cm rings. Fill each one to the edge.`,
        `${SHORTCRUST}を3 mmにのばし、直径12 cmのセルクルに敷く。フィリングを縁まで詰める。`,
      ],
    ],
    [
      [
        `Beat ${WHOLE_EGG}. Brush the edges, put on the puff pastry lids and press them closed. Cut a steam hole in each lid.`,
        `${WHOLE_EGG}を溶く。縁に塗り、パイ生地のふたをのせてしっかり閉じる。ふたの中央に蒸気穴をあける。`,
      ],
    ],
    [
      [
        "Brush the lids with egg. Rest the pies in the refrigerator.",
        "ふたに溶き卵を塗り、冷蔵庫で休ませる。",
      ],
      ["20 min, 4 °C", "20分、4 °C"],
    ],
    [
      [
        "Bake until the lid is deep gold and the filling bubbles at the hole.",
        "ふたが濃いきつね色になり、蒸気穴からフィリングが沸くまで焼く。",
      ],
      ["200 °C, 35 min", "200 °C、35分"],
    ],
    [
      [
        `Cool for 15 minutes. Pack each pie: ${PIE_BOX}.`,
        `15分おいて粗熱を取る。1個ずつ箱に入れる：${PIE_BOX}`,
      ],
    ],
  ];
  // Lid pastry, meat, filling, chill, line, lids, rest, bake, cool.
  const times: readonly Time[] = [
    [40],
    [15],
    [cook, "wait"],
    [60, "wait"],
    [20],
    [15],
    [20, "wait"],
    [35, "wait"],
    [15, "wait"],
  ];
  return steps.map((step, index) => {
    const time = times[index];
    return time === undefined ? step : timed(step, ...time);
  });
}

/* ---- Pastries ---- */

const TURNS: Words = ["30 min rest each", "毎回30分休ませる"];
const PUFF_PASTRY: Step = [
  [
    `Make puff pastry from ${FLOUR} and ${BUTTER} with six single turns. Rest the dough between the turns.`,
    `${FLOUR}と${BUTTER}で折り込みパイ生地を作る。三つ折りを6回、折るたびに生地を休ませる。`,
  ],
  TURNS,
];
const CUT_SQUARES: Step = [
  [
    "Roll the pastry to 3 mm, cut 10 cm squares and chill them.",
    "生地を3 mmにのばし、10 cm角に切って冷やす。",
  ],
];
const GLAZE_FRUIT: Step = [
  [
    `Warm ${HONEY} and brush it over the hot fruit as a glaze.`,
    `${HONEY}を温め、熱いうちに果物に塗ってつやを出す。`,
  ],
];
const PACK_PASTRIES: Step = [
  [
    `Cool on a rack. Pack each pastry: ${PASTRY_BOX}.`,
    `網の上で冷ます。1個ずつ箱に入れる：${PASTRY_BOX}`,
  ],
];
function bakePastries(minutes: number): Step {
  return [
    [
      "Bake until the pastry has risen and the edges of the fruit are brown.",
      "生地がしっかり浮き、果物の縁に焼き色がつくまで焼く。",
    ],
    [`190 °C fan, ${minutes} min`, `190 °C コンベクション、${minutes}分`],
  ];
}

/* ---- Drinks ---- */

const PULL_SHOT: readonly Step[] = [
  [
    [
      `Grind ${ESPRESSO} fine. Dose the basket and tamp level.`,
      `${ESPRESSO}を細挽きにする。バスケットに詰め、水平にタンピングする。`,
    ],
  ],
  [
    [
      `Extract a double shot with ${WATER}.`,
      `${WATER}でダブルショットを抽出する。`,
    ],
    ["93 °C, 27 s", "93 °C、27秒"],
  ],
];
const STEAM_MILK: Step = [
  [
    `Steam ${MILK} to a fine, glossy foam.`,
    `${MILK}をスチームし、きめ細かくつやのあるフォームにする。`,
  ],
  ["60 °C", "60 °C"],
];
/** The last step of a drink with milk: what goes into the cup first. */
function pourMilkOver(english: string, japanese: string): Step {
  return [
    [
      `Pour ${english} into the cup, then the milk. Serve: ${CUP}.`,
      `${japanese}、ミルクの順に注ぐ。カップで提供する：${CUP}`,
    ],
  ];
}

const METHODS: Readonly<Record<string, readonly Step[]>> = {
  // The base of the set of financiers holds the steps of each flavour.
  financier_maple: financierSet(),
  hotcake_financier: [
    BROWN_BUTTER,
    SIFT,
    [
      [
        `Add ${EGG_WHITE} and ${WHOLE_EGG}. Stir with a whisk until smooth. Do not whip air into them.`,
        `${EGG_WHITE}と${WHOLE_EGG}を加え、泡立てないようにホイッパーでなめらかに混ぜる。`,
      ],
    ],
    STIR_HONEY,
    ADD_BUTTER,
    REST_BATTER,
    [
      [
        "Butter a 15 cm ring and put it on a lined tray. Pour in the batter to a depth of 3 cm.",
        "直径15 cmのセルクルにバターを塗り、紙を敷いた天板に置く。生地を3 cmの高さまで流す。",
      ],
    ],
    [
      [
        "Bake until the edge is crisp and a skewer comes out clean.",
        "縁がさっくりと焼け、竹串に生地がつかなくなるまで焼く。",
      ],
      ["170 °C fan, 24 min", "170 °C コンベクション、24分"],
    ],
    [
      [
        `Cool in the ring for 10 minutes, then remove the ring. Pack the cold cake: ${HOTCAKE_BOX}.`,
        `セルクルのまま10分おいてから外す。冷めたら箱に入れる：${HOTCAKE_BOX}`,
      ],
    ],
  ],
  part_shortcrust: SHORTCRUST_STEPS,
  pie_steak_pepper: pie(
    BROWN_BEEF,
    [
      [
        `Add ${MIREPOIX} and much cracked black pepper. Cover and braise until the beef is tender.`,
        `${MIREPOIX}と粗挽き黒こしょうをたっぷり加える。ふたをして、牛肉が柔らかくなるまで煮込む。`,
      ],
      BRAISE,
    ],
    150,
  ),
  pie_beef_carotte: pie(
    BROWN_BEEF,
    [
      [
        `Add ${MIREPOIX} with thick slices of carrot and the thyme. Cover and braise until the beef is tender.`,
        `${MIREPOIX}に、厚切りのにんじんとタイムを加える。ふたをして、牛肉が柔らかくなるまで煮込む。`,
      ],
      BRAISE,
    ],
    150,
  ),
  pie_taiwanese_beef: pie(
    BROWN_BEEF,
    [
      [
        `Add ${MIREPOIX} with tomato, soy sauce, doubanjiang, star anise and ginger. Cover and braise until the beef is tender, reduce to a thick gravy, and fold in chopped pickled mustard greens and scallions.`,
        `${MIREPOIX}に、トマト、醤油、豆板醤、八角、生姜を加える。ふたをして牛肉が柔らかくなるまで煮込み、濃厚なグレイビーに煮詰めてから刻んだ酸菜と青ねぎを合わせる。`,
      ],
      BRAISE,
    ],
    150,
  ),
  pie_curry_chicken: pie(
    BROWN_CHICKEN,
    [
      [
        `Add ${MIREPOIX}, the curry spices and potato in 1 cm cubes. Simmer until the potato is soft, then stir in ${CREAM}.`,
        `${MIREPOIX}、カレースパイス、1 cm角のじゃがいもを加える。じゃがいもが柔らかくなるまで煮て、${CREAM}を混ぜる。`,
      ],
      ["Low heat, 35 min", "弱火で35分"],
    ],
    35,
  ),
  pie_chicken_vegetables: pie(
    BROWN_CHICKEN,
    [
      [
        `Add ${MIREPOIX} with the leek and the carrot and simmer until soft. Stir in ${CREAM} and reduce until the sauce coats a spoon.`,
        `${MIREPOIX}に、ポロねぎとにんじんを加えて柔らかくなるまで煮る。${CREAM}を加え、スプーンの背に残るくらいまで煮詰める。`,
      ],
      ["Low heat, 30 min", "弱火で30分"],
    ],
    30,
  ),
  pastry_apple: [
    PUFF_PASTRY,
    CUT_SQUARES,
    [
      [
        `Peel ${FRUIT} and slice it thinly. Toss the slices with ${SUGAR} and the seeds of a vanilla pod.`,
        `${FRUIT}の皮をむき、薄切りにする。${SUGAR}とバニラビーンズの種をまぶす。`,
      ],
    ],
    [
      [
        `Beat ${WHOLE_EGG} and brush each square. Lay the apple slices in a fan, 1 cm from the edge.`,
        `${WHOLE_EGG}を溶いて生地に塗る。縁を1 cm残して、りんごを扇形に並べる。`,
      ],
    ],
    bakePastries(22),
    GLAZE_FRUIT,
    PACK_PASTRIES,
  ],
  pastry_pear: [
    [
      [
        `Make puff pastry from ${FLOUR} and ${BUTTER} with six single turns. Keep one tenth of the butter for the almond cream.`,
        `${FLOUR}と${BUTTER}で折り込みパイ生地を作る。三つ折りを6回。バターの1割はアーモンドクリーム用に取っておく。`,
      ],
      TURNS,
    ],
    CUT_SQUARES,
    [
      [
        `Beat the kept butter with ${SUGAR} and ${ALMOND}. Add half of ${WHOLE_EGG} and mix to a smooth almond cream.`,
        `取っておいたバターを${SUGAR}、${ALMOND}とすり混ぜる。${WHOLE_EGG}の半量を加え、なめらかなアーモンドクリームにする。`,
      ],
    ],
    [
      [
        `Peel ${FRUIT}, cut it in halves and slice each half thinly.`,
        `${FRUIT}の皮をむいて半分に切り、薄切りにする。`,
      ],
    ],
    [
      [
        "Pipe almond cream on each square and lay a sliced pear half on it. Brush the edges with the rest of the egg.",
        "生地にアーモンドクリームを絞り、薄切りの洋梨をのせる。縁に残りの卵を塗る。",
      ],
    ],
    bakePastries(24),
    PACK_PASTRIES,
  ],
  pastry_nectarine: [
    PUFF_PASTRY,
    CUT_SQUARES,
    [
      [
        `Mix ${ALMOND} with ${SUGAR} and spread a thin layer on each square. It takes up the juice of the fruit.`,
        `${ALMOND}と${SUGAR}を混ぜ、生地に薄く広げる。果汁を吸わせるため。`,
      ],
    ],
    [
      [
        `Cut ${FRUIT} into wedges with the skin on. Lay the wedges in two rows.`,
        `${FRUIT}を皮つきのままくし形に切り、2列に並べる。`,
      ],
    ],
    [
      [
        `Beat ${WHOLE_EGG} and brush the edges.`,
        `${WHOLE_EGG}を溶いて縁に塗る。`,
      ],
    ],
    bakePastries(22),
    GLAZE_FRUIT,
    PACK_PASTRIES,
  ],
  drink_pour_over: [
    [[`Grind ${FILTER} medium-coarse.`, `${FILTER}を中粗挽きにする。`]],
    [
      [
        "Rinse the paper filter with hot water and warm the server.",
        "ペーパーフィルターを湯通しし、サーバーを温める。",
      ],
    ],
    [
      [
        `Heat ${WATER}. Pour 60 ml and let the coffee bloom.`,
        `${WATER}を沸かす。60 mlを注いで蒸らす。`,
      ],
      ["93 °C, 30 s", "93 °C、30秒"],
    ],
    [
      [
        "Pour the rest in slow circles, in three parts.",
        "残りを3回に分け、ゆっくり円を描くように注ぐ。",
      ],
      ["Finish at 2 min 45 s", "2分45秒で落としきる"],
    ],
    [[`Serve: ${CUP}.`, `カップで提供する：${CUP}`]],
  ],
  drink_espresso: [
    ...PULL_SHOT,
    [[`Serve at once: ${CUP}.`, `すぐに提供する：${CUP}`]],
  ],
  drink_caffe_latte: [
    ...PULL_SHOT,
    STEAM_MILK,
    pourMilkOver("the espresso", "エスプレッソ"),
  ],
  drink_matcha_latte: [
    [[`Sift ${MATCHA} into a warm bowl.`, `${MATCHA}を温めた茶碗にふるう。`]],
    [
      [
        `Add ${WATER} and whisk fast in an M shape until a fine foam forms.`,
        `${WATER}を加え、茶筅でMの字に手早く点て、細かい泡を立てる。`,
      ],
      ["80 °C", "80 °C"],
    ],
    STEAM_MILK,
    pourMilkOver("the matcha", "抹茶"),
  ],
  drink_houjicha_latte: [
    [[`Put ${HOUJICHA} in a warm bowl.`, `${HOUJICHA}を温めた茶碗に入れる。`]],
    [
      [
        `Add ${WATER} and whisk until no powder stays.`,
        `${WATER}を加え、粉が残らないように茶筅で溶く。`,
      ],
      ["90 °C", "90 °C"],
    ],
    STEAM_MILK,
    pourMilkOver("the tea", "ほうじ茶"),
  ],
  drink_black_sesame_latte: [
    [
      [
        `Toast ${SESAME} until it smells nutty. Grind it with ${SUGAR} to a smooth paste.`,
        `${SESAME}を香りが立つまで煎る。${SUGAR}と合わせて、なめらかなペーストになるまでする。`,
      ],
    ],
    [
      [
        `Heat ${WATER} and loosen the paste with it.`,
        `${WATER}を沸かし、ペーストをのばす。`,
      ],
    ],
    STEAM_MILK,
    pourMilkOver("the sesame paste", "黒ごまペースト"),
  ],
  drink_ginger_latte: [
    [
      [
        `Slice ${GINGER} thinly. Simmer it with ${SUGAR} and ${WATER}, then strain the syrup.`,
        `${GINGER}を薄切りにする。${SUGAR}、${WATER}と一緒に煮出し、こしてシロップにする。`,
      ],
      ["Low heat, 5 min", "弱火で5分"],
    ],
    STEAM_MILK,
    pourMilkOver("the syrup", "シロップ"),
  ],
};

/**
 * The method of a recipe, by the slug of its menu item or of its part.
 * `recipeIdOf` gives the recipe of a menu item, for a step of one flavour.
 */
export function recipeMethod(
  slug: string,
  recipeIdOf: (slug: string) => string,
): readonly RecipeStep[] {
  return (METHODS[slug] ?? []).map(([text, detail, flavour, time]) => ({
    text: localText(...text),
    ...(detail === undefined ? {} : { detail: localText(...detail) }),
    ...(flavour === undefined ? {} : { flavour: recipeIdOf(flavour) }),
    ...(time === undefined ? {} : { minutes: time[0] }),
    ...(time?.[1] === "wait" ? { waiting: true } : {}),
  }));
}
