import type { CSSProperties, ReactNode } from 'react';

// Atomes d'interface partagés par les onglets de la console Trameforms dans Twenty
// (éditeur visuel, correspondances CRM). Styles inline pour la mise en page (motif déjà utilisé
// par la console) + une feuille <style> dont TOUTES les classes sont préfixées `trameforms-` :
// la CSS d'un composant front est injectée sans isolation dans Twenty, un préfixe évite toute
// fuite sur le reste de l'interface.

export type Translate = (descriptor: string, values?: Record<string, string | number>) => string;

export const styles = {
  page: { fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif', padding: '24px', color: '#1f2933', display: 'flex', flexDirection: 'column', gap: '16px' } as CSSProperties,
  section: { border: '1px solid #e4e7eb', borderRadius: '8px', padding: '16px', display: 'flex', flexDirection: 'column', gap: '10px' } as CSSProperties,
  row: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } as CSSProperties,
  column: { display: 'flex', flexDirection: 'column', gap: '8px' } as CSSProperties,
  button: { padding: '6px 12px', borderRadius: '6px', border: '1px solid #cbd2d9', background: '#ffffff', cursor: 'pointer', fontSize: '13px' } as CSSProperties,
  primaryButton: { padding: '6px 12px', borderRadius: '6px', border: '1px solid #1f2933', background: '#1f2933', color: '#ffffff', cursor: 'pointer', fontSize: '13px' } as CSSProperties,
  input: { padding: '6px 8px', borderRadius: '6px', border: '1px solid #cbd2d9', fontSize: '13px', minWidth: '220px' } as CSSProperties,
  smallInput: { padding: '4px 6px', borderRadius: '6px', border: '1px solid #cbd2d9', fontSize: '13px', minWidth: '120px' } as CSSProperties,
  select: { padding: '6px 8px', borderRadius: '6px', border: '1px solid #cbd2d9', fontSize: '13px', background: '#ffffff', maxWidth: '100%' } as CSSProperties,
  error: { color: '#b42318', fontSize: '13px' } as CSSProperties,
  notice: { color: '#067647', fontSize: '13px' } as CSSProperties,
  muted: { color: '#52606d', fontSize: '12px' } as CSSProperties,
  title: { fontSize: '18px', fontWeight: 600, margin: 0 } as CSSProperties,
  subtitle: { fontSize: '14px', fontWeight: 600, margin: 0 } as CSSProperties,
  badge: { fontSize: '11px', padding: '1px 6px', borderRadius: '4px', background: '#f2f4f7', color: '#52606d', border: '1px solid #e4e7eb' } as CSSProperties,
  badgeWarn: { fontSize: '11px', padding: '1px 6px', borderRadius: '4px', background: '#fffaeb', color: '#b54708', border: '1px solid #fedf89' } as CSSProperties,
  fieldRow: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', padding: '8px', border: '1px solid #e4e7eb', borderRadius: '6px', background: '#ffffff' } as CSSProperties,
  fieldRowSelected: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', padding: '8px', border: '1px solid #1f2933', borderRadius: '6px', background: '#f9fafb' } as CSSProperties,
  dropTarget: { outline: '2px dashed #b42318', outlineOffset: '2px' } as CSSProperties,
  handle: { cursor: 'grab', color: '#52606d', fontSize: '14px', padding: '0 4px', userSelect: 'none' } as CSSProperties,
  paletteButton: { padding: '6px 10px', borderRadius: '6px', border: '1px solid #cbd2d9', background: '#ffffff', cursor: 'grab', fontSize: '13px', textAlign: 'left' } as CSSProperties,
  widgetButton: { display: 'flex', gap: '8px', alignItems: 'center', maxWidth: '320px', padding: '6px 10px', borderRadius: '6px', border: '1px solid #cbd2d9', background: '#ffffff', cursor: 'grab', fontSize: '13px', textAlign: 'left' } as CSSProperties,
  widgetThumbnail: { display: 'flex', gap: '10px', alignItems: 'center', padding: '12px', border: '1px dashed #cbd2d9', borderRadius: '6px', background: '#f9fafb', fontSize: '13px' } as CSSProperties,
  table: { width: '100%', borderCollapse: 'collapse', fontSize: '13px' } as CSSProperties,
  cell: { textAlign: 'left', padding: '6px 8px', borderBottom: '1px solid #e4e7eb', verticalAlign: 'top' } as CSSProperties,
} as const;

// Feuille de style préfixée : survols et états de glisser que le inline ne peut pas exprimer.
// Préfixe `trameforms-` obligatoire (injection sans isolation dans Twenty).
export const PREFIXED_CSS = `
.trameforms-btn:hover:not(:disabled) { background: #f2f4f7; }
.trameforms-btn-primary:hover:not(:disabled) { background: #3e4c59; }
.trameforms-btn:disabled, .trameforms-btn-primary:disabled { opacity: 0.5; cursor: default; }
.trameforms-palette:hover:not(:disabled) { background: #f2f4f7; }
.trameforms-palette:disabled { opacity: 0.6; cursor: default; }
.trameforms-field-row[draggable="true"]:hover { border-color: #9aa5b1; }
.trameforms-drop-before { box-shadow: inset 0 2px 0 #b42318; }
.trameforms-chip { cursor: grab; }
.trameforms-chip:hover { background: #f2f4f7; }
`;

export function PrefixedStyle() {
  return <style>{PREFIXED_CSS}</style>;
}

export function Btn({
  children,
  onClick,
  disabled,
  primary,
  title,
  ariaLabel,
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  primary?: boolean;
  title?: string;
  ariaLabel?: string;
}) {
  return (
    <button
      type="button"
      className={primary ? 'trameforms-btn-primary' : 'trameforms-btn'}
      style={primary ? styles.primaryButton : styles.button}
      disabled={disabled}
      onClick={onClick}
      title={title}
      aria-label={ariaLabel}
    >
      {children}
    </button>
  );
}

export function Section({ children, labelledBy }: { children: ReactNode; labelledBy?: string }) {
  return (
    <section style={styles.section} aria-labelledby={labelledBy}>
      {children}
    </section>
  );
}
