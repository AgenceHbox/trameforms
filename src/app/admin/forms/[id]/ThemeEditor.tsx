"use client";

import { useActionState, useState, type CSSProperties } from "react";
import {
  actionPresets,
  checkContrast,
  colorKeys,
  colorLabels,
  contrastRatio,
  fontLabels,
  formatRatio,
  themeStyle,
  type Theme,
} from "@/lib/theme";
import { tokens } from "@/lib/tokens";
import { updateWorkspaceTheme, type ThemeState } from "../../w/actions";

// Éditeur du thème de l'espace (maquette 06-maquettes/03-editeur-theme.html) : couleurs, police,
// nom d'en-tête et logo, avec un aperçu en direct de la page publique. La garde de contraste
// s'affiche ici pour aider ; c'est le serveur qui refuse (updateWorkspaceTheme → parseTheme).
export default function ThemeEditor({
  workspaceSlug,
  workspaceName,
  formId,
  title,
  initial,
}: {
  workspaceSlug?: string;
  workspaceName: string;
  formId: string;
  title: string;
  initial: Theme;
}) {
  const [state, action, pending] = useActionState<ThemeState, FormData>(
    updateWorkspaceTheme.bind(null, workspaceSlug, formId),
    undefined,
  );
  const [theme, setTheme] = useState<Theme>(initial);
  // Après un enregistrement, l'éditeur reprend le thème effectif renvoyé par le serveur (normalisé,
  // ou défaut rétabli).
  const [syncedState, setSyncedState] = useState(state);
  if (state !== syncedState) {
    setSyncedState(state);
    if (state?.theme) setTheme(state.theme);
  }
  const warning = checkContrast(theme.colors);
  const whiteOnAction = contrastRatio(tokens.white, theme.colors.action);

  const setColor = (key: keyof Theme["colors"], value: string) =>
    setTheme((current) => ({ ...current, colors: { ...current.colors, [key]: value.toUpperCase() } }));

  return (
    <form action={action} className="tf-theme-editor">
      <div>
        <p className="tf-card-note">
          Appliqué à toutes les pages publiques de l&rsquo;espace « {workspaceName} ». La palette Trameforms suit le
          mode clair ou sombre choisi par le visiteur ; la palette Exemple garde ses couleurs propres.
        </p>
        {state?.error && (
          <p className="tf-alert" role="alert">
            {state.error}
          </p>
        )}
        {state?.message && (
          <p className="tf-alert tf-alert-ok" role="status">
            {state.message}
          </p>
        )}

        <fieldset className="tf-theme-group">
          <legend>Couleur des boutons</legend>
          <div className="tf-theme-presets">
            {actionPresets.map((preset) => {
              const pressed = theme.colors.action === preset.action && theme.colors.actionHover === preset.actionHover;
              return (
                <button
                  key={preset.label}
                  type="button"
                  className="tf-theme-swatch"
                  aria-pressed={pressed}
                  onClick={() =>
                    setTheme((current) => ({
                      ...current,
                      colors: { ...current.colors, action: preset.action, actionHover: preset.actionHover },
                    }))
                  }
                >
                  <span className="tf-theme-swatch-color" style={{ background: preset.action }} aria-hidden="true" />
                  {preset.label}
                </button>
              );
            })}
          </div>
          <p className="tf-help">
            Blanc écrit sur la couleur des boutons : {formatRatio(whiteOnAction)} (minimum 4,5:1). Une couleur trop
            claire pour les boutons reste utilisable pour le filet décoratif.
          </p>
        </fieldset>

        <fieldset className="tf-theme-group">
          <legend>Couleurs détaillées</legend>
          <div className="tf-theme-colors">
            {colorKeys.map((key) => (
              <div className="tf-field" key={key}>
                <label htmlFor={`theme-${key}`}>{colorLabels[key]}</label>
                <div className="tf-theme-color-row">
                  <input
                    className="tf-theme-color"
                    type="color"
                    id={`theme-${key}`}
                    name={`color-${key}`}
                    value={theme.colors[key].toLowerCase()}
                    onChange={(event) => setColor(key, event.target.value)}
                  />
                  <code>{theme.colors[key]}</code>
                </div>
              </div>
            ))}
          </div>
          <p className={warning ? "tf-theme-warning" : "tf-help"} aria-live="polite">
            {warning ?? "Toutes les couleurs respectent les contrastes minimaux (WCAG 2.2 AA)."}
          </p>
        </fieldset>

        <fieldset className="tf-theme-group">
          <legend>Police</legend>
          {(Object.keys(fontLabels) as Theme["font"][]).map((font) => (
            <label className="tf-theme-radio" key={font}>
              <input
                type="radio"
                name="font"
                value={font}
                checked={theme.font === font}
                onChange={() => setTheme((current) => ({ ...current, font }))}
              />
              {fontLabels[font]}
            </label>
          ))}
        </fieldset>

        <fieldset className="tf-theme-group">
          <legend>Logo et en-tête</legend>
          <div className="tf-field">
            <label htmlFor="theme-name">Nom affiché en haut du formulaire</label>
            <input
              className="tf-input"
              id="theme-name"
              name="name"
              required
              maxLength={120}
              value={theme.name}
              onChange={(event) => setTheme((current) => ({ ...current, name: event.target.value }))}
            />
          </div>
          <div className="tf-field">
            <label htmlFor="theme-logo">Logo (facultatif)</label>
            <input
              className="tf-input"
              id="theme-logo"
              name="logoUrl"
              type="text"
              inputMode="url"
              placeholder="/brand/…"
              aria-describedby="theme-logo-help"
              value={theme.logoUrl ?? ""}
              onChange={(event) => setTheme((current) => ({ ...current, logoUrl: event.target.value }))}
            />
            <p className="tf-help" id="theme-logo-help">
              Fichier local de /brand/ (SVG ou PNG, hauteur conseillée 44 px). Une adresse HTTPS externe est
              refusée : elle transmettrait l&rsquo;adresse IP des répondants à un tiers (opt-in
              FORMS_ALLOW_EXTERNAL_LOGO=1, voir docs/rgpd/export-suppression.md). Le logo remplace le nom, qui
              devient son texte alternatif.
            </p>
          </div>
          <div className="tf-field">
            <label htmlFor="theme-site">Lien du logo vers votre site (facultatif)</label>
            <input
              className="tf-input"
              id="theme-site"
              name="siteUrl"
              type="url"
              placeholder="https://…"
              value={theme.siteUrl ?? ""}
              onChange={(event) => setTheme((current) => ({ ...current, siteUrl: event.target.value }))}
            />
          </div>
        </fieldset>

        <div className="tf-theme-actions">
          <button type="submit" className="tf-btn" name="intent" value="save" disabled={pending}>
            {pending ? "Enregistrement…" : "Enregistrer le thème"}
          </button>
          <button
            type="submit"
            className="tf-btn tf-btn-secondary"
            name="intent"
            value="reset"
            disabled={pending}
            formNoValidate
          >
            Rétablir le thème par défaut
          </button>
        </div>
      </div>

      <aside aria-labelledby="theme-preview-title">
        <h3 id="theme-preview-title" className="tf-theme-preview-title">
          Aperçu en direct
        </h3>
        <div className="tf-theme-preview" style={themeStyle(theme) as CSSProperties} aria-hidden="true">
          <div className="tf-theme-preview-header">
            {theme.logoUrl ? (
              // Aperçu seulement : l'adresse est revalidée par le serveur à l'enregistrement.
              // eslint-disable-next-line @next/next/no-img-element
              <img src={theme.logoUrl} alt="" height={32} referrerPolicy="no-referrer" />
            ) : (
              <strong>{theme.name || "Trameforms"}</strong>
            )}
          </div>
          <div className="tf-theme-preview-body">
            <p className="tf-theme-preview-form-title">{title}</p>
            <span className="tf-theme-preview-label">Nom et prénom</span>
            <span className="tf-theme-preview-input" />
            <span className="tf-theme-preview-label">Adresse e-mail</span>
            <span className="tf-theme-preview-input" />
            <span className="tf-theme-preview-button">Envoyer</span>
            <p className="tf-theme-preview-muted">Un champ obligatoire est signalé par son étiquette.</p>
          </div>
        </div>
        <p className="tf-help">L&rsquo;aperçu montre la page publique telle qu&rsquo;un répondant la verra sur téléphone.</p>
      </aside>
    </form>
  );
}
