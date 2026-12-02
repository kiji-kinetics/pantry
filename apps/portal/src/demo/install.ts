import { DEFAULT_LANGUAGE, isLanguage } from "@kiji-kinetics/std/language";
import { installDemoBackend } from "./backend";
import { startDemoClock } from "./clock";
import { DEMO_ROOT } from "./entry";
import {
  EXAMPLE_DATA_ATTRIBUTE,
  EXAMPLE_DATA_EXIT,
  EXAMPLE_DATA_FLOATING_CLASS,
  exampleDataWords,
} from "@kiji-kinetics/ui/example-data";

/*
 * Starts the demo in this tab. The session cookie that a write needs exists
 * only below the demo's own address, so a real session is never touched.
 */
export function startDemo(): void {
  startDemoClock();
  installDemoBackend();
  document.cookie = `pantry_csrf=demo; path=${DEMO_ROOT}; SameSite=Strict`;
  showExampleLabel();
}

/**
 * Each page of the demo says that its data is an example, in the language of
 * the page: the label follows the `lang` attribute of the document. The label
 * floats at the bottom start of the page. A page that fills the window shows
 * the label in its header (`ExampleDataLabel`), and the floating one hides.
 */
function showExampleLabel(): void {
  document.documentElement.setAttribute(EXAMPLE_DATA_ATTRIBUTE, "");
  const label = document.createElement("a");
  label.href = EXAMPLE_DATA_EXIT;
  label.className = EXAMPLE_DATA_FLOATING_CLASS;
  nameExampleLabel(label);
  new MutationObserver(nameExampleLabel.bind(null, label)).observe(
    document.documentElement,
    { attributes: true, attributeFilter: ["lang"] },
  );
  label.style.cssText =
    "position:fixed;left:14px;bottom:76px;z-index:2147483000;" +
    "padding:4px 12px;border-radius:999px;font:500 12px/1.5 system-ui,sans-serif;" +
    "color:#fff;background:rgb(32 33 36 / 82%);text-decoration:none";
  document.body.append(label);
}

function nameExampleLabel(label: HTMLAnchorElement): void {
  const lang = document.documentElement.lang;
  const words = exampleDataWords(isLanguage(lang) ? lang : DEFAULT_LANGUAGE);
  label.textContent = words.text;
  label.setAttribute("aria-label", words.name);
}
