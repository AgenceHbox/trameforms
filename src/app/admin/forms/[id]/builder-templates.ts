// Gabarits Form.io remplacés dans l'éditeur (option `templates` du builder) : fenêtre de réglages d'un champ
// et barre d'outils du champ sélectionné. Sans DOM, testable.
//
// Contrat avec WebformBuilder.js 5.6.1 (à revérifier à chaque montée de version) : le builder retrouve ses
// éléments par leur attribut `ref` (editForm, preview, saveButton, cancelButton, removeButton, previewButton,
// puis removeComponent, copyComponent, pasteComponent, editJson, moveComponent, editComponent) et par les
// classes `component-settings-button-*`. Les valeurs reçues sont déjà du HTML, comme dans ses gabarits.

export const DIALOG_TITLE_ID = "tf-field-dialog-title";

type TemplateContext = {
  t: (key: string) => string;
  html: string;
  editForm: string;
  preview: string | false;
  showPreview: boolean;
  helplinks?: string | false;
  componentInfo: { title?: string; help?: string; documentation?: string };
  design?: boolean;
  editJson?: boolean;
  editComponent?: unknown;
  disableBuilderActions?: boolean;
  childComponent?: { type?: string };
};

// Form.io nettoie ses gabarits et retire tout <svg> : les icônes sont des classes `bi-…`, dessinées par
// admin.css (la police d'icônes que Form.io attend n'est pas chargée).
const TOOL_ICONS = {
  remove: "trash",
  copy: "copy",
  pasteBelow: "clipboard",
  editJson: "braces",
  move: "arrows-move",
  edit: "pencil",
} as const;

// Un outil : son nom sert aussi d'info-bulle (posée par le builder avec la même clé de traduction).
const tool = (ctx: TemplateContext, name: keyof typeof TOOL_ICONS, ref: string, modifier: string) =>
  `<button type="button" class="component-settings-button component-settings-button-${modifier}" ref="${ref}" aria-label="${ctx.t(name)}"><span class="bi bi-${TOOL_ICONS[name]}" aria-hidden="true"></span></button>`;

function builderComponent(ctx: TemplateContext): string {
  const editable = ctx.editComponent && !(ctx.design && ctx.childComponent?.type === "reviewpage");
  const tools = [
    tool(ctx, "remove", "removeComponent", "remove"),
    ...(ctx.design
      ? []
      : [
          tool(ctx, "copy", "copyComponent", "copy"),
          tool(ctx, "pasteBelow", "pasteComponent", "paste"),
          ...(ctx.editJson === false ? [] : [tool(ctx, "editJson", "editJson", "edit-json")]),
        ]),
    tool(ctx, "move", "moveComponent", "move"),
    ...(editable ? [tool(ctx, "edit", "editComponent", "edit")] : []),
  ];
  return `<div class="builder-component" ref="dragComponent" tabindex="-1">
  ${ctx.disableBuilderActions ? "" : `<div class="component-btn-group" data-noattach="true">${tools.join("")}</div>`}
  ${ctx.html}
</div>`;
}

function builderEditForm(ctx: TemplateContext): string {
  const { title = "", help, documentation } = ctx.componentInfo;
  const preview = ctx.showPreview && ctx.preview;
  return `<div class="tf-field-dialog">
  <div class="tf-field-dialog-head">
    <h2 id="${DIALOG_TITLE_ID}">Réglages du champ : ${ctx.t(title)}</h2>
    ${ctx.helplinks && documentation ? `<a href="${ctx.helplinks}${documentation}" target="_blank" rel="noopener noreferrer">Aide de Form.io (en anglais)</a>` : ""}
  </div>
  <div class="tf-field-dialog-body${preview ? " tf-field-dialog-split" : ""}">
    <div class="component-edit-tabs"><div ref="editForm">${ctx.editForm}</div></div>
    ${
      preview
        ? `<div class="tf-field-dialog-preview">
      <h3>${ctx.t("preview")}</h3>
      <div class="component-preview" ref="preview">${ctx.preview}</div>
      ${help ? `<p class="tf-field-dialog-help">${ctx.t(help)}</p>` : ""}
    </div>`
        : ""
    }
  </div>
  <div class="tf-field-dialog-foot">
    <p>Ensuite, enregistrez et publiez le formulaire pour mettre ce réglage en ligne.</p>
    <div class="tf-field-dialog-actions">
      <button type="button" class="tf-btn tf-btn-danger" ref="removeButton">Supprimer le champ</button>
      ${ctx.preview ? `<button type="button" class="tf-btn tf-btn-quiet" ref="previewButton">${ctx.t(ctx.showPreview ? "hidePreview" : "showPreview")}</button>` : ""}
      <button type="button" class="tf-btn tf-btn-secondary" ref="cancelButton">${ctx.t("cancel")}</button>
      <button type="button" class="tf-btn" ref="saveButton">Enregistrer le champ</button>
    </div>
  </div>
</div>`;
}

export const builderTemplates = {
  builderComponent: { form: builderComponent },
  builderEditForm: { form: builderEditForm },
};
