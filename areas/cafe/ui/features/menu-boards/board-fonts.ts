// The fonts of a menu board come with the Portal (CAFE-01). A TV, a tablet,
// the editor and the picture that Sous Chef looks at then set a text in the
// same letters, so a text that fits in one of them fits in all of them. Each
// family is in parts by script (`unicode-range`): a browser loads only the
// parts of the texts that it shows. The board's CSS names the families
// (`--board-serif`, `--board-sans`, `--board-rounded`, `--board-mono` and
// the condensed capitals of a price list).
import "@fontsource-variable/fraunces/opsz.css";
import "@fontsource-variable/inter/wght.css";
import "@fontsource-variable/jetbrains-mono/wght.css";
import "@fontsource-variable/noto-sans-jp/wght.css";
import "@fontsource-variable/noto-serif-jp/wght.css";
import "@fontsource-variable/roboto-condensed/wght.css";
// Zen Maru Gothic has no variable file. A board takes the regular weight for
// 300 to 500, and the bold one above.
import "@fontsource/zen-maru-gothic/400.css";
import "@fontsource/zen-maru-gothic/700.css";
