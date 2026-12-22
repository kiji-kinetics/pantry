/**
 * The styles of the frame. The document adopts them as a stylesheet object, so
 * it needs no style file and no inline style of its own.
 */
export const FRAME_CSS = `
:root { color-scheme: light; }
* { box-sizing: border-box; }
html, body { margin: 0; background: transparent; }
.frame {
  --accent: #2f2a26;
  --on-accent: #ffffff;
  --radius: 8px;
  --button-height: 48px;
  --font: system-ui, -apple-system, "Segoe UI", "Hiragino Sans", "Noto Sans JP", sans-serif;
  --text: #231f1c;
  --quiet: #6a615a;
  --line: #d9d2cb;
  --soft: #f5f1ec;
  --danger: #a8231a;
  display: grid;
  gap: 16px;
  padding: 20px;
  background: #ffffff;
  color: var(--text);
  font: 16px/1.5 var(--font);
  -webkit-text-size-adjust: 100%;
}
.frame[data-presentation="headless"] { padding: 2px; }
.frame[data-presentation="inline"] { padding: 4px 2px; }
.frame[data-presentation="inline"] .head { display: none; }
.head { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 40px; }
.head h1 { margin: 0; font-size: 18px; line-height: 1.3; font-weight: 600; }
.icon-button {
  display: grid; place-items: center; width: 40px; height: 40px; margin-right: -8px; padding: 0;
  border: 0; border-radius: 50%; background: transparent; color: var(--quiet); cursor: pointer;
}
.icon-button:hover { background: var(--soft); color: var(--text); }
.icon-button svg { width: 18px; height: 18px; }
.summary { border-bottom: 1px solid var(--line); }
.summary > summary {
  display: flex; justify-content: space-between; gap: 12px; padding: 10px 0; cursor: pointer;
  list-style: none;
}
.summary > summary::-webkit-details-marker { display: none; }
.summary > summary > .amount { font-weight: 600; }
/* A drawn chevron, as a page has for its own order: down, and up when the lines show.
   The 2 px at its right keep its turned corner inside the label. */
.summary > summary > span:first-child::after {
  content: ""; display: inline-block; width: 7px; height: 7px; margin: 0 2px 0 10px;
  border-right: 1.5px solid currentColor; border-bottom: 1.5px solid currentColor;
  transform: translateY(-3px) rotate(45deg);
}
.summary[open] > summary > span:first-child::after { transform: translateY(1px) rotate(225deg); }
.lines { display: grid; gap: 6px; margin: 0; padding: 0 0 12px; list-style: none; color: var(--quiet); }
.lines li { display: flex; justify-content: space-between; gap: 12px; }
.lines li > span:first-child { min-width: 0; overflow-wrap: anywhere; }
.amount { font-variant-numeric: tabular-nums; white-space: nowrap; }
.page, .body, .body > form, .panel, .fields { display: grid; gap: 14px; margin: 0; }
.body > form:empty, .fields:empty { display: none; }
.methods { display: grid; gap: 0; min-width: 0; margin: 0; padding: 0; border: 0; }
.methods > legend { padding: 0 0 8px; font-weight: 600; }
.method { border: 1px solid var(--line); border-top-width: 0; background: #ffffff; }
.method:first-of-type { border-top-width: 1px; border-radius: var(--radius) var(--radius) 0 0; }
.method:last-of-type { border-radius: 0 0 var(--radius) var(--radius); }
.method:only-of-type { border-radius: var(--radius); }
.method > label { display: flex; align-items: center; gap: 10px; min-height: 48px; padding: 0 14px; cursor: pointer; }
.method:has(input:checked) > label { font-weight: 600; }
.method input { width: 18px; height: 18px; margin: 0; accent-color: var(--accent); flex: none; }
.frame[data-layout="accordion"] .method > .panel { padding: 0 14px 14px; }
.frame[data-layout="tabs"] .methods { grid-template-columns: repeat(auto-fit, minmax(96px, 1fr)); gap: 8px; }
.frame[data-layout="tabs"] .methods > legend { grid-column: 1 / -1; }
.frame[data-layout="tabs"] .method { border-width: 1px; border-radius: var(--radius); }
.frame[data-layout="tabs"] .method:has(input:checked) { border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); }
.frame[data-layout="tabs"] .method > label { justify-content: center; text-align: center; padding: 4px 8px; line-height: 1.3; }
.frame[data-layout="tabs"] .method input { position: absolute; opacity: 0; pointer-events: none; }
.frame[data-layout="tabs"] .method:has(input:focus-visible),
.field :focus-visible, .pay:focus-visible, .icon-button:focus-visible, .link:focus-visible, summary:focus-visible {
  outline: 2px solid var(--accent); outline-offset: 2px;
}
.field { display: grid; gap: 6px; }
.field > label { font-size: 14px; font-weight: 600; }
.field > input, .field > select {
  width: 100%; height: 44px; padding: 0 12px; border: 1px solid #8d837b; border-radius: var(--radius);
  background: #ffffff; color: inherit; font: inherit;
}
.field > [aria-invalid="true"] { border-color: var(--danger); }
.field-error, .error { margin: 0; color: var(--danger); font-size: 14px; }
.field-error:empty, .error:empty { display: none; }
.provider { min-height: 44px; }
.provider:empty { min-height: 0; }
.pay {
  display: grid; place-items: center; width: 100%; min-height: var(--button-height); padding: 8px 16px;
  border: 0; border-radius: var(--radius); background: var(--accent); color: var(--on-accent);
  font: inherit; font-weight: 600; text-decoration: none; cursor: pointer;
}
.pay:disabled { opacity: 0.5; cursor: default; }
.pay[hidden], .link[hidden] { display: none; }
.link {
  justify-self: center; min-height: 40px; padding: 8px; border: 0; background: transparent; color: var(--text);
  font: inherit; text-decoration: underline; text-underline-offset: 3px; cursor: pointer;
}
.status { margin: 0; color: var(--quiet); font-size: 14px; }
/* The live region stays in the page when it is empty, so a new text is read. */
.status:empty { position: absolute; }
.read-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.screen { display: grid; gap: 12px; justify-items: center; padding: 16px 0 4px; text-align: center; }
.screen h2 { margin: 0; font-size: 18px; line-height: 1.35; font-weight: 600; text-wrap: balance; }
.screen h2:focus { outline: none; }
.screen p { margin: 0; color: var(--quiet); }
.mark { display: grid; place-items: center; width: 48px; height: 48px; border-radius: 50%; background: var(--accent); color: var(--on-accent); }
.mark svg { width: 24px; height: 24px; }
.spinner {
  width: 28px; height: 28px; border: 3px solid var(--soft); border-top-color: var(--accent); border-radius: 50%;
  animation: spin 0.8s linear infinite;
}
.facts { width: 100%; margin: 0; border-top: 1px solid var(--line); text-align: left; }
.facts > div { display: flex; justify-content: space-between; gap: 16px; padding: 9px 0; border-bottom: 1px solid var(--line); }
.facts dt { color: var(--quiet); }
.facts dd { margin: 0; font-weight: 600; font-variant-numeric: tabular-nums; text-align: right; overflow-wrap: anywhere; }
@keyframes spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .spinner { animation-duration: 2.4s; } }
`;
