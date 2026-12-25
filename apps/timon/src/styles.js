/**
 * Styles of the plugin. Every rule starts with `.tfx`, so nothing leaks into
 * Timon, and every colour is a Timon theme token, so the page follows the
 * light and dark palettes. Layout depends on the width given to the page
 * (container queries), not on the window: Timon may show it beside a chat.
 */
const CSS = `
.tfx { color: hsl(var(--foreground)); font-size: 14px; line-height: 1.5; }
.tfx *, .tfx *::before, .tfx *::after { box-sizing: border-box; }
.tfx-page { container-type: inline-size; min-height: 100%; }
.tfx-wrap { max-width: 860px; margin: 0 auto; padding: 24px; display: grid; gap: 20px; }
.tfx h1, .tfx h2, .tfx h3, .tfx p, .tfx ul, .tfx ol, .tfx dl, .tfx dd { margin: 0; padding: 0; }
.tfx ul, .tfx ol { list-style: none; }
.tfx h1 { font-size: 22px; font-weight: 650; line-height: 1.25; }
.tfx h2 { font-size: 15px; font-weight: 650; }
.tfx-muted { color: hsl(var(--muted-foreground)); }
.tfx-small { font-size: 12.5px; }
.tfx-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }

.tfx button, .tfx input, .tfx select, .tfx textarea { font: inherit; color: inherit; }
.tfx-btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 34px; padding: 5px 13px;
  border: 1px solid hsl(var(--border)); border-radius: 8px; background: hsl(var(--card)); font-weight: 550; font-size: 13.5px;
  cursor: pointer; text-decoration: none; white-space: nowrap; }
.tfx a.tfx-btn { color: hsl(var(--foreground)); }
.tfx-btn:hover:not(:disabled) { background: hsl(var(--secondary)); }
.tfx-btn:disabled { opacity: .5; cursor: default; }
.tfx .tfx-btn-main { background: hsl(var(--primary)); border-color: hsl(var(--primary)); color: hsl(var(--primary-foreground)); }
.tfx-btn-main:hover:not(:disabled) { background: hsl(var(--primary)); filter: brightness(1.07); }
.tfx-icon-btn { display: inline-grid; place-items: center; width: 30px; height: 30px; padding: 0; border: 0; border-radius: 7px;
  background: transparent; color: hsl(var(--muted-foreground)); cursor: pointer; }
.tfx-icon-btn:hover:not([aria-disabled="true"]):not(:disabled) { background: hsl(var(--secondary)); color: hsl(var(--foreground)); }
.tfx-icon-btn[aria-disabled="true"], .tfx-icon-btn:disabled { opacity: .35; cursor: default; }
.tfx :focus-visible { outline: 2px solid hsl(var(--ring)); outline-offset: 2px; }

.tfx-field { display: grid; gap: 5px; }
.tfx-field > label, .tfx-legend { font-size: 13px; font-weight: 600; }
.tfx-input { width: 100%; min-height: 36px; padding: 7px 10px; border: 1px solid hsl(var(--input)); border-radius: 8px;
  background: hsl(var(--background)); }
.tfx-input::placeholder { color: hsl(var(--muted-foreground)); }
.tfx textarea.tfx-input { min-height: 96px; resize: vertical; }
.tfx-check { display: flex; align-items: center; gap: 9px; cursor: pointer; font-weight: 550; }
.tfx input[type="color"].tfx-input { width: 72px; padding: 3px; cursor: pointer; }
.tfx-check input { width: 17px; height: 17px; margin: 0; accent-color: hsl(var(--primary)); }

.tfx-notice { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; padding: 10px 14px; border: 1px solid hsl(var(--border));
  border-radius: 10px; background: hsl(var(--card)); }
.tfx-notice > p { flex: 1 1 240px; }
.tfx-notice-stacked { flex-direction: column; align-items: flex-start; }
.tfx-notice-stacked > p { flex: none; }
.tfx-notice-error { border-color: hsl(var(--destructive)); }
.tfx-notice-error > svg { color: hsl(var(--destructive)); }
.tfx-notice-done { border-color: hsl(var(--success, var(--primary))); }
.tfx-notice-done > svg { color: hsl(var(--success, var(--primary))); }

/* Forms list */
.tfx-create { display: grid; gap: 10px; padding: 18px; border: 1px solid hsl(var(--border)); border-radius: 12px; background: hsl(var(--card)); }
.tfx-create-row { display: flex; gap: 10px; flex-wrap: wrap; }
.tfx-create-row .tfx-input { flex: 1 1 240px; width: auto; }
.tfx-rows { border: 1px solid hsl(var(--border)); border-radius: 12px; background: hsl(var(--card)); overflow: hidden; }
.tfx-row { display: flex; align-items: center; gap: 12px 16px; flex-wrap: wrap; padding: 13px 16px; }
.tfx-row + .tfx-row { border-top: 1px solid hsl(var(--border)); }
.tfx-row-main { flex: 1 1 240px; min-width: 0; }
.tfx-row-main strong { font-weight: 600; overflow-wrap: anywhere; }
.tfx-actions { display: flex; gap: 8px; flex-wrap: wrap; }
.tfx-status { display: inline-flex; align-items: center; gap: 6px; }
.tfx-status::before { content: ""; width: 8px; height: 8px; border-radius: 50%; border: 2px solid hsl(var(--muted-foreground)); }
.tfx-status[data-status="published"]::before { border-color: hsl(var(--success, var(--primary))); background: hsl(var(--success, var(--primary))); }
.tfx-answers { display: grid; grid-template-columns: minmax(110px, 1fr) 2fr; gap: 6px 16px; }
.tfx-answers dt { color: hsl(var(--muted-foreground)); overflow-wrap: anywhere; }
.tfx-answers dd { overflow-wrap: anywhere; white-space: pre-wrap; }

/* Editor */
.tfx-editor { max-width: 1320px; margin: 0 auto; padding: 0 20px 28px; }
.tfx-bar { position: sticky; top: 0; z-index: 5; display: flex; align-items: center; gap: 10px 12px; flex-wrap: wrap; padding: 14px 0 12px;
  background: hsl(var(--background)); }
.tfx-bar-title { flex: 1 1 200px; min-width: 0; }
.tfx-bar-title h1 { font-size: 18px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tfx-switch { display: inline-flex; padding: 3px; border-radius: 9px; background: hsl(var(--muted)); }
.tfx-switch button { min-height: 28px; padding: 3px 12px; border: 0; border-radius: 7px; background: transparent; font-size: 13px; font-weight: 550;
  cursor: pointer; color: hsl(var(--muted-foreground)); }
.tfx-switch button[aria-pressed="true"] { background: hsl(var(--card)); color: hsl(var(--foreground)); box-shadow: 0 1px 2px hsl(0 0% 0% / .16); }
.tfx-stack { display: grid; gap: 10px; }
.tfx-stack:not(:empty) { margin-bottom: 12px; }
.tfx-steps { display: flex; gap: 6px; flex-wrap: wrap; }
.tfx-steps button[aria-current="step"] { border-color: hsl(var(--primary)); box-shadow: inset 0 0 0 1px hsl(var(--primary)); }
.tfx-cols { display: grid; gap: 18px; align-items: start; grid-template-columns: minmax(0, 1fr); }

.tfx-palette { display: grid; gap: 14px; }
.tfx-palette-group { display: grid; gap: 6px; }
.tfx-palette-group h3 { font-size: 12.5px; font-weight: 600; color: hsl(var(--muted-foreground)); }
.tfx-palette-items { display: grid; gap: 6px; grid-template-columns: repeat(auto-fill, minmax(138px, 1fr)); }
.tfx-palette-item { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 36px; padding: 6px 9px; text-align: left; line-height: 1.25;
  border: 1px solid hsl(var(--border)); border-radius: 8px; background: hsl(var(--card)); font-size: 13px; cursor: grab; touch-action: pan-y;
  user-select: none; -webkit-user-select: none; }
.tfx-palette-item:hover { border-color: hsl(var(--primary)); }
.tfx-palette-item svg { flex: none; color: hsl(var(--primary)); }
.tfx-palette-item > span { min-width: 0; overflow-wrap: anywhere; }
.tfx-palette-item small { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; font-size: 12px;
  color: hsl(var(--muted-foreground)); }
.tfx-palette-item[aria-disabled="true"] { cursor: default; border-style: dashed; border-color: hsl(var(--border)); color: hsl(var(--muted-foreground)); }
.tfx-palette-item[aria-disabled="true"] svg { color: inherit; }

.tfx-canvas { min-width: 0; display: grid; gap: 8px; }
.tfx-sheet { padding: 16px; border: 1px solid hsl(var(--border)); border-radius: 14px; background: hsl(var(--muted)); }
.tfx-sheet[data-dragging="true"] { border-color: hsl(var(--primary)); }
.tfx-list { display: grid; gap: 10px; min-height: 90px; align-content: start; }
.tfx-empty { display: grid; place-content: center; gap: 2px; min-height: 180px; padding: 20px; text-align: center; border: 2px dashed hsl(var(--border));
  border-radius: 10px; }
.tfx-sheet[data-dragging="true"] .tfx-empty { border-color: hsl(var(--primary)); }
.tfx-item { position: relative; }
.tfx-item[data-drop="before"]::before, .tfx-item[data-drop="after"]::after { content: ""; position: absolute; left: 0; right: 0; height: 4px;
  border-radius: 2px; background: hsl(var(--primary)); }
.tfx-item[data-drop="before"]::before { top: -7px; }
.tfx-item[data-drop="after"]::after { bottom: -7px; }
.tfx-card { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: 4px 8px; padding: 10px 8px 12px; border: 1px solid hsl(var(--border));
  border-radius: 10px; background: hsl(var(--card)); cursor: grab; user-select: none; -webkit-user-select: none; }
.tfx-card:hover { border-color: hsl(var(--muted-foreground)); }
.tfx-card[data-selected="true"] { border-color: hsl(var(--primary)); box-shadow: 0 0 0 1px hsl(var(--primary)); }
.tfx-card[data-locked="true"] { border-style: dashed; }
.tfx-item[data-moving="true"] .tfx-card { opacity: .4; }
.tfx-grip { display: grid; place-items: center; width: 24px; height: 30px; color: hsl(var(--muted-foreground)); touch-action: none; }
.tfx-card-body { min-width: 0; display: grid; gap: 7px; padding: 3px 0; }
.tfx-card-name { justify-self: start; max-width: 100%; padding: 0; border: 0; background: none; text-align: left; font-weight: 600; cursor: pointer;
  overflow-wrap: anywhere; border-radius: 3px; }
.tfx-card-name[data-kind="heading"] { font-size: 18px; font-weight: 650; }
.tfx-card-name[data-kind="paragraph"] { font-weight: 400; white-space: pre-wrap; }
.tfx-required { color: hsl(var(--destructive)); }
.tfx-tags { display: flex; gap: 4px 14px; flex-wrap: wrap; font-size: 12.5px; color: hsl(var(--muted-foreground)); }
.tfx-tags span { display: inline-flex; align-items: center; gap: 5px; }
.tfx-tags .tfx-warn { color: hsl(var(--foreground)); font-weight: 600; }
.tfx-tags .tfx-warn svg { color: hsl(var(--destructive)); }
.tfx-tools { display: flex; }

.tfx-mock { pointer-events: none; color: hsl(var(--muted-foreground)); font-size: 13px; }
.tfx-mock-box { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 32px; padding: 5px 10px;
  border: 1px solid hsl(var(--input)); border-radius: 7px; background: hsl(var(--background)); overflow: hidden; }
.tfx-mock-area { min-height: 58px; align-items: flex-start; }
.tfx-mock-pad { min-height: 64px; justify-content: center; border-style: dashed; }
.tfx-widget { gap: 12px; color: hsl(var(--muted-foreground)); }
.tfx-widget svg { flex: none; color: hsl(var(--primary)); }
.tfx-widget > span { min-width: 0; display: grid; overflow-wrap: anywhere; }
.tfx-widget strong { font-weight: 600; color: hsl(var(--foreground)); }
.tfx-widget small { font-size: 12.5px; }
.tfx-mock-row { display: grid; grid-template-columns: repeat(3, minmax(0, 92px)); gap: 6px; }
.tfx-mock-choices { display: grid; gap: 4px; }
.tfx-mock-choices > div { display: flex; align-items: center; gap: 8px; }
.tfx-mock-mark { flex: none; width: 14px; height: 14px; border: 1.5px solid hsl(var(--muted-foreground)); border-radius: 3px; }
.tfx-mock-mark[data-round="true"] { border-radius: 50%; }
.tfx-mock-send { display: inline-flex; padding: 6px 16px; border-radius: 8px; background: hsl(var(--primary)); color: hsl(var(--primary-foreground)); font-weight: 600; }

.tfx-settings { display: grid; gap: 16px; padding: 16px; border: 1px solid hsl(var(--border)); border-radius: 14px; background: hsl(var(--card)); }
.tfx-settings-group { display: grid; gap: 8px; padding-top: 14px; border-top: 1px solid hsl(var(--border)); }
.tfx-option { display: flex; align-items: center; gap: 2px; }
.tfx-option .tfx-input { flex: 1; min-width: 0; margin-right: 4px; }
.tfx-info { display: flex; gap: 9px; padding: 10px 12px; border-radius: 9px; background: hsl(var(--muted)); font-size: 13px; }
.tfx-info svg { flex: none; margin-top: 2px; }

.tfx-preview { max-width: 640px; margin: 0 auto; display: grid; gap: 14px; }
.tfx-preview-sheet { display: grid; gap: 20px; padding: 26px; border: 1px solid hsl(var(--border)); border-radius: 14px; background: hsl(var(--card)); }
.tfx-preview-sheet h2 { font-size: 19px; }
.tfx-preview-text { white-space: pre-wrap; }
.tfx-preview-choices { display: grid; gap: 8px; border: 0; margin: 0; padding: 0; min-width: 0; }
.tfx-preview-choices legend { padding: 0; margin-bottom: 7px; }
.tfx-preview-date { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }

.tfx-ghost { position: fixed; z-index: 2147483000; left: 0; top: 0; display: flex; align-items: center; gap: 8px; max-width: 260px; padding: 9px 13px;
  border: 1px solid hsl(var(--primary)); border-radius: 9px; background: hsl(var(--popover, var(--card))); color: hsl(var(--foreground)); font-size: 13.5px; font-weight: 600;
  box-shadow: 0 8px 24px hsl(0 0% 0% / .28); pointer-events: none; }
.tfx-ghost span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* Narrow page: the settings stay in view at the bottom, whatever the length of the form. */
@container (max-width: 1019px) {
  .tfx-side-settings { position: sticky; bottom: 8px; z-index: 4; max-height: 42vh; overflow-y: auto; border-radius: 14px;
    box-shadow: 0 -4px 20px hsl(0 0% 0% / .16); }
  .tfx-item button { scroll-margin: 110px 0 48vh; }
}
@container (max-width: 699px) {
  .tfx-side:first-child { max-height: 236px; overflow-y: auto; padding: 2px; }
}
@container (min-width: 700px) {
  .tfx-cols { grid-template-columns: 196px minmax(0, 1fr); }
  .tfx-palette-items { grid-template-columns: 1fr; }
  .tfx-side:first-child { position: sticky; top: 74px; max-height: calc(100vh - 110px); overflow-y: auto; padding: 2px; grid-row: 1 / span 2; }
  .tfx-side-settings { grid-column: 2; }
}
@container (min-width: 1020px) {
  .tfx-cols { grid-template-columns: 208px minmax(0, 1fr) 312px; }
  .tfx-side-settings { grid-column: 3; position: sticky; top: 74px; max-height: calc(100vh - 110px); overflow-y: auto; padding: 2px; }
}
@media (prefers-reduced-motion: no-preference) {
  .tfx-card, .tfx-palette-item, .tfx-btn { transition: border-color .12s, background-color .12s; }
}
`;

/** Install the stylesheet, and return what removes it. */
export function installStyles() {
  const style = document.createElement('style');
  style.dataset.plugin = 'trameforms';
  style.textContent = CSS;
  document.head.append(style);
  return () => style.remove();
}
