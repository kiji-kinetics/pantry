import {
  MENU_BOARD_DESIGNS,
  type MenuBoardDesign,
  type MenuBoardLayout,
} from "@kiji-kinetics/menu-board-crdt/board";

/*
 * The menus of the café preview. "cafe" is the Kiji shop's own menu, with
 * the public photos of its storefront; the café pages use it. The other
 * menus are demo menus for the designed menus (?menu=…), so that each
 * design shows other products: toast, madeleines, little tarts, a coffee
 * stand, coffee cups from above, croissants, pizza and small plates.
 *
 * The demo photos are not in the repository. They come from other shops'
 * pictures, so they stay in a local folder (output/menu-demo-photos), and
 * the page reads them from ?photos=<address ending in "/">. Without it, a
 * designed menu keeps each photo's place empty.
 */

type PreviewMenuItem = Readonly<{
  id: string;
  productId: string;
  displayName: string;
  description: string;
  sectionId: string;
  /** The price in yen. */
  price: number;
  /** The photo's file name under the menu's photo address; null for none. */
  photo: string | null;
  soldOut: boolean;
}>;

type PreviewMenu = Readonly<{
  title: string;
  sections: readonly Readonly<{ id: string; title: string }>[];
  items: readonly PreviewMenuItem[];
  /** Where the photos are, ending in "/"; null shows no photo. */
  photoBase: string | null;
}>;

type ItemLine = readonly [
  key: string,
  name: string,
  price: number,
  description?: string,
  photo?: string | null,
  soldOut?: "sold out",
];

/** A demo menu from its sections, each with its items. */
function demoMenu(
  title: string,
  sections: readonly (readonly [title: string, items: readonly ItemLine[]])[],
  photoBase: string | null,
): PreviewMenu {
  return {
    title,
    sections: sections.map(([sectionTitle]) => ({ id: sectionId(sectionTitle), title: sectionTitle })),
    items: sections.flatMap(([sectionTitle, items]) =>
      items.map(([key, name, price, description = "", photo = null, soldOut]) => ({
        id: `item_${key}`,
        productId: `product_${key}`,
        displayName: name,
        description,
        sectionId: sectionId(sectionTitle),
        price,
        photo: photo === null ? null : `${photo}.jpg`,
        soldOut: soldOut !== undefined,
      })),
    ),
    photoBase,
  };
}

function sectionId(title: string): string {
  return title.toLowerCase().replaceAll(/[^a-z0-9]+/gu, "_");
}

/** The Kiji shop's own menu, with its storefront's public photos. */
export const CAFE_MENU: PreviewMenu = {
  title: "Café menu",
  sections: [
    { id: "coffee", title: "Coffee" },
    { id: "pastries", title: "Pastries" },
  ],
  items: [
    cafeItem("latte", "Café latte", 620, "coffee", "Double shot with steamed milk.", "drink_caffe_latte"),
    cafeItem("cappuccino", "Espresso", 600, "coffee", "", "drink_espresso"),
    cafeItem("matcha", "Matcha latte", 680, "coffee", "Uji matcha whisked with milk.", "drink_matcha_latte"),
    cafeItem("hojicha", "Hojicha latte", 650, "coffee", "", "drink_houjicha_latte"),
    cafeItem("croissant", "Apple danish", 420, "pastries", "Fermented butter, baked each morning.", "pastry_apple"),
    cafeItem("pain", "Pear danish", 460, "pastries", "", "pastry_pear"),
    cafeItem("financier", "Brown butter financier", 380, "pastries", "Almond cake with a crisp edge.", "financier_hazelnut"),
    { ...cafeItem("canele", "Matcha financier", 400, "pastries", "", "financier_matcha"), soldOut: true },
  ],
  photoBase: "https://shop.kiji.sh/products/patisserie/",
};

function cafeItem(
  key: string,
  name: string,
  price: number,
  section: string,
  description: string,
  photo: string,
): PreviewMenuItem {
  return {
    id: `item_${key}`,
    productId: `product_${key}`,
    displayName: name,
    description,
    sectionId: section,
    price,
    photo: `${photo}.webp`,
    soldOut: false,
  };
}

function demoMenus(photoBase: string | null): Readonly<Record<string, PreviewMenu>> {
  return {
    toast: demoMenu("Toast menu", [
      ["Savoury", [
        ["bacon_egg", "Bacon and egg toast", 780, "Thick-cut bacon and a soft fried egg.", "toast-bacon-egg"],
        ["greens", "Garden toast", 720, "Pea shoots, red onion and roast vegetables.", "toast-greens"],
        ["pizza_toast", "Pizza toast", 740, "Tomato, olives, peppers and cheese.", "toast-pizza"],
        ["gratin", "Gratin toast", 760, "Ham and béchamel under melted cheese.", "toast-gratin"],
      ]],
      ["Sweet", [
        ["butter", "Butter toast", 480, "Thick toast with a square of butter.", "toast-butter"],
        ["apple", "Apple toast", 620, "Thin apple slices baked with sugar.", "toast-apple"],
        ["berries", "Berry cream toast", 680, "Whipped cream and fresh berries.", "toast-berries", "sold out"],
      ]],
    ], photoBase),
    patisserie: demoMenu("Gift box", [
      ["Madeleines", [
        ["olive", "Olive oil", 380, "Lemon, olive oil and cultured butter.", "kami-olive"],
        ["apricot", "Apricot", 400, "Apricot, paprika and dried apricot.", "kami-apricot"],
        ["soy", "Roasted tea", 400, "Soybean flour and roasted green tea.", "kami-soy"],
      ]],
      ["Cakes", [
        ["pomme", "Apple pound cake", 2600, "Apple, fennel and orange blossom.", "kami-pomme"],
        ["canele", "Rum canelé", 420, "Vanilla and dark rum, baked dark.", "kami-canele"],
      ]],
    ], photoBase),
    tarts: demoMenu("Little tarts", [
      ["Classic", [
        ["berries", "Three berries", 680, "Vanilla custard with three berries.", "tart-berries"],
        ["meringue", "Lime meringue", 640, "Lime custard under toasted meringue.", "tart-meringue"],
        ["pecan", "Pecan", 620, "Baked pecans and maple fudge.", "tart-pecan"],
        ["brulee", "Crème brûlée", 660, "Burnt sugar over vanilla cream.", "tart-brulee"],
        ["passion", "Passion fruit", 640, "Passion fruit ganache and cream.", "tart-passion"],
      ]],
      ["Curious", [
        ["greentea", "Green tea", 680, "Matcha sponge with blueberry.", "tart-greentea"],
        ["pepper", "Black pepper", 700, "Dark chocolate with a little pepper.", "tart-pepper"],
        ["wasabi", "Wasabi", 700, "Wasabi chocolate and blood orange.", "tart-wasabi"],
        ["yuzu", "Yuzu", 680, "Yuzu cream and white chocolate.", "tart-yuzu", "sold out"],
        ["caramel", "Sea salt caramel", 660, "Salted caramel and macadamia.", "tart-caramel"],
      ]],
    ], photoBase),
    kissaten: demoMenu("Coffee stand", [
      ["Brewed coffee", [
        ["handdrip", "Hand drip", 470, "House blend, or single origin on request.", "kissa-handdrip"],
        ["coldbrew", "Cold brew", 490, "Steeped for twelve hours.", "kissa-coldbrew"],
      ]],
      ["Espresso", [
        ["latte", "Café latte", 500, "", "kissa-latte"],
        ["cappuccino", "Cappuccino", 470, "Dry foam, served hot.", "kissa-cappuccino"],
        ["espresso", "Espresso", 360, "Single or double shot.", "kissa-espresso"],
      ]],
      ["Latte", [
        ["hazelnut", "Hazelnut latte", 550, "", "kissa-hazelnut"],
        ["vanilla", "Vanilla latte", 550, "", "kissa-vanilla"],
        ["caramel", "Caramel latte", 550, "", "kissa-caramel"],
        ["honey", "Honey latte", 550],
      ]],
      ["Food", [
        ["hotdog", "Hot dog", 680, "Onion and mustard on a soft bun.", "kissa-hotdog"],
        ["reuben", "Reuben sandwich", 700, "Corned beef, cheese and sauerkraut.", "kissa-reuben"],
        ["avocado", "Avocado sandwich", 700, "Avocado and chicken on ciabatta.", "kissa-guacamole", "sold out"],
        ["honeytoast", "Honey butter toast", 420, "", "kissa-honeytoast"],
      ]],
      ["Shakes and floats", [
        ["bananashake", "Banana espresso shake", 740, "", "kissa-bananashake"],
        ["float", "Coffee float", 630, "Cold brew with vanilla ice cream.", "kissa-float"],
      ]],
    ], photoBase),
    coffee: demoMenu("Coffee", [
      ["Espresso", [
        ["espresso", "Espresso", 400, "A short, strong shot.", "cup-espresso"],
        ["double", "Double espresso", 500, "Two shots, no milk.", "cup-double"],
        ["americano", "Americano", 480, "Espresso with hot water.", "cup-americano"],
        ["flatwhite", "Flat white", 560, "A double shot with thin milk.", "cup-flatwhite"],
      ]],
      ["Milk", [
        ["latte", "Café latte", 560, "Espresso with steamed milk.", "cup-latte"],
        ["macchiato", "Macchiato", 520, "Espresso with a little foam.", "cup-macchiato"],
        ["cappuccino", "Cappuccino", 540, "Equal milk and foam.", "cup-cappuccino"],
        ["mocha", "Mocha", 600, "Espresso, chocolate and milk.", "cup-mocha"],
      ]],
      ["Iced", [
        ["affogato", "Affogato", 650, "Espresso over vanilla ice cream.", "cup-affogato"],
        ["icedmacchiato", "Iced macchiato", 560, "Espresso over cold milk.", "cup-icedmacchiato"],
        ["icedcappuccino", "Iced cappuccino", 580, "Cold foam and espresso.", "cup-icedcappuccino"],
        ["icedlatte", "Iced latte", 600, "Espresso, milk and ice.", "cup-icedlatte"],
      ]],
      ["Food", [
        ["chicken", "Chicken sandwich", 1200, "Chicken, tomato, lettuce and cheese."],
        ["burger", "Beef burger", 1400, "Beef, onion, lettuce and our sauce."],
        ["tuna", "Tuna sandwich", 950, "Tuna, onion and lettuce on wheat bread."],
        ["egg", "Egg sandwich", 850, "Soft egg salad on milk bread."],
      ]],
      ["Dessert", [
        ["waffle", "Chocolate waffle", 700, "Warm waffle with chocolate sauce."],
        ["strawberry", "Strawberry waffle", 750, "Fresh strawberries and cream."],
        ["cake", "Chocolate cake", 650, "Dark chocolate layer cake."],
        ["icecream", "Ice cream", 500, "Vanilla, chocolate or green tea."],
      ]],
    ], photoBase),
    croissants: demoMenu("Croissants", [
      ["Croissants", [
        ["plain", "Croissant", 320, "French flour and fermented butter.", "croissant-plain"],
        ["salt", "Salted croissant", 340, "Sea salt on a crisp crust.", "croissant-salt"],
        ["almond", "Honey almond", 380, "Honey glaze and flaked almonds.", "croissant-almond"],
        ["cheddar", "Cheddar", 400, "Baked with a crust of cheddar.", "croissant-cheddar"],
      ]],
      ["Specials", [
        ["raspberry", "Raspberry almond", 450, "Almond cream and raspberry sauce.", "croissant-raspberry"],
        ["frenchtoast", "French toast", 420, "Soaked in custard and baked again.", "croissant-toast"],
        ["roe", "Spicy cod roe", 420, "Cod roe and white sauce.", "croissant-roe"],
      ]],
    ], photoBase),
    pizza: demoMenu("Pizza", [
      ["White", [
        ["honey", "Cheesy honey", 1990, "Four cheeses and honey.", "pizza-honey"],
        ["shrimp", "Shrimp and broccoli", 2290, "Shrimp, broccoli and cocktail sauce.", "pizza-shrimp"],
        ["salmon", "Creamy salmon", 2590, "Salmon, miso cream and black sesame.", "pizza-salmon"],
      ]],
      ["Red", [
        ["burrata", "Rocket burrata", 2190, "Rocket, prosciutto and burrata.", "pizza-burrata"],
        ["tuna", "Tuna curry", 2090, "Tuna with a mild curry sauce.", "pizza-tuna"],
        ["beef", "Beef and egg", 2190, "Soy-sauce beef and a soft egg.", "pizza-beef"],
      ]],
    ], photoBase),
    dishes: demoMenu("Kitchen", [
      ["Roast and braise", [
        ["charsiu", "Char siu", 1400, "Honey-roast pork, sliced to order.", "dish-charsiu"],
        ["chicken", "Soy sauce chicken", 1600, "Braised in soy and spices.", "dish-chicken"],
        ["egg", "Century egg and pork", 1100, "Minced pork over century egg.", "dish-egg"],
      ]],
      ["Small plates", [
        ["wontons", "Chilli oil wontons", 900, "Pork wontons in chilli oil.", "dish-wontons"],
        ["chives", "Garlic chives", 800, "Stir-fried with a little ginger.", "dish-greens"],
        ["buns", "Steamed buns", 700, "Pork buns from the bamboo steamer.", "dish-buns"],
      ]],
    ], photoBase),
  };
}

const query = new URLSearchParams(window.location.search);

/** The photo address of ?photos=, when it is an http address that ends in "/". */
function photoAddress(): string | null {
  const value = query.get("photos");
  if (value === null || !value.endsWith("/")) return null;
  try {
    const url = new URL(value, window.location.href);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

/** The menu that the preview shows: ?menu=…, or the shop's own menu. */
export const PREVIEW_MENU: PreviewMenu =
  demoMenus(photoAddress())[query.get("menu") ?? ""] ?? CAFE_MENU;

/** The design of the first preview menu: ?design=…, or Poster. */
export const PREVIEW_DESIGN: MenuBoardDesign =
  (Object.keys(MENU_BOARD_DESIGNS) as MenuBoardDesign[]).find(
    (design) => design === query.get("design"),
  ) ?? "poster";

/** The free canvas of the preview boards: ?layout=canvas_portrait or canvas_tablet. */
export const PREVIEW_LAYOUT: MenuBoardLayout =
  (["canvas_portrait", "canvas_tablet"] as const).find(
    (layout) => layout === query.get("layout"),
  ) ?? "canvas_landscape";

/** A preview item's photo, as the screen facts carry it; null with none. */
export function previewPhoto(
  item: PreviewMenuItem,
): Readonly<{ url: string; altText: string }> | null {
  const base = PREVIEW_MENU.photoBase;
  return base === null || item.photo === null
    ? null
    : { url: `${base}${item.photo}`, altText: item.displayName };
}
