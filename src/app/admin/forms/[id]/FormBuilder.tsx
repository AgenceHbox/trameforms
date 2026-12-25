"use client";

// Builder Formio branché sur le brouillon du formulaire, dans l'enveloppe piste C « Gazette »
// (Phase 3 lot 4) : barre supérieure (retour, nom éditable, état d'enregistrement en
// role="status", Enregistrer / Aperçu / Publier avec récapitulatif), palette de champs
// personnalisée à gauche, canevas Form.io au centre (look Bootstrap 5 assumé, structure.md §7),
// panneau droit à onglets Champ / Formulaire / Apparence. Sous 1024 px, palette et panneau
// deviennent des tiroirs repliables (un seul ouvert à la fois).
//
// Comme le renderer public, le builder manipule le DOM hors de React : il vit dans un hôte que
// React ne recycle jamais (piège connu). La palette pilote le builder par son propre mécanisme
// de dépôt (`onDrop`, voir builder-dom.ts) : glisser-déposer dragula, dialogues .formio-dialog
// et comportement natif sont conservés tels quels.

import { useEffect, useRef, useState, useTransition, type CSSProperties } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { formioFr } from "@/lib/formio-fr";
import { builderOption, formioBuilderFr, localizeBuilderComponents, type BuilderComponents as FormioComponents } from "@/lib/formio-builder-fr";
import type { FormioSchema } from "@/lib/jotform/import";
import { applyLayout, layoutOf, type Layout } from "@/lib/presentation";
import { getTheme, themeStyle } from "@/lib/theme";
import { EDITOR_FRAME_OPTION, type EditorFrameOption } from "@/app/f/[slug]/library-widget-component";
import { isLibraryComponent, isStaticLibraryComponent, resolveWidgetSettings, WIDGET_SETTINGS_KEY } from "@/lib/widgets/library";
import { LIBRARY_GROUP_KEY, libraryEntryId } from "@/lib/widgets/library-builder";
import { WIDGET_EDITOR_MESSAGES } from "@/lib/widgets/library-messages";
import { editorFrameProps, exhaustedWidgets, libraryWidgetOf, repeatedWidgets, type LibraryEditorWidget } from "@/lib/widgets/library-palette";
import { PALETTE_GROUP_KEY, type BuilderGroup } from "@/lib/widgets/palette";
import { publish, renameForm, saveDraft } from "../../actions";
import { registerBuilderLibrary, registerBuilderWidgets, type BuilderComponents } from "./builder-widgets";
import {
  applySelectionClass,
  componentKeyAt,
  dropZoneFor,
  guardPaste,
  installPlainEditors,
  keepSubmitLast,
  openComponentEdit,
  patchInitDragula,
  paletteGroupsFrom,
  PLAIN_EDITORS,
  pushPaletteContainers,
  simulateMove,
  simulatePaletteDrop,
  superviseEditDialog,
  watchEditedComponent,
  type BuilderInternals,
} from "./builder-dom";
import { builderTemplates } from "./builder-templates";
import {
  componentTypeTitle,
  countFields,
  countPaletteEntries,
  filterPalette,
  findComponentRef,
  hasSubmitButton,
  moveInsertionIndex,
  withLibraryCards,
  withSubmitButton,
  type ComponentSchema,
  type PaletteEntryData,
  type PaletteGroupData,
} from "./editor-schema";
import EditorPalette from "./EditorPalette";
import EditorPanel, { type EditorTab, type FormInfo, type QuickEditPatch, type SelectedField } from "./EditorPanel";
import PublishDialog from "./PublishDialog";

// Styles des widgets (classes .tf-carte, .tf-etab…) dans le canevas : form.css est importé par
// admin.css (couche « trameforms »), pas ici — un import hors couche passerait devant les utilitaires.

// Charte neutre pour l'aperçu des widgets : le builder ne dépend pas du thème de l'instance.
const WIDGET_PREVIEW_STYLE = themeStyle(getTheme("hbox")) as CSSProperties;

export default function FormBuilder({
  workspaceSlug,
  formId,
  draftId,
  version,
  schema,
  title,
  formStatus,
  statusLabel,
  questionCount,
  fieldCount,
  hasSubmit,
  listHref,
  previewHref,
  formHref,
  formInfo,
  extraWidgets,
  libraryWidgets,
}: {
  workspaceSlug?: string;
  formId: string;
  draftId: string;
  version: number;
  schema: object;
  title: string;
  formStatus: string;
  statusLabel: string;
  questionCount: number;
  fieldCount: number;
  hasSubmit: boolean;
  listHref: string;
  previewHref: string;
  /** Chemin de la page elle-même (retour après publication, bandeau de réussite). */
  formHref: string;
  formInfo: FormInfo;
  /** Modules extra activés sur l'instance (src/lib/widgets/extras.ts). */
  extraWidgets: string[];
  /** Widgets de la bibliothèque de l'espace, désactivés compris (ils restent réglables là où ils sont posés). */
  libraryWidgets: LibraryEditorWidget[];
}) {
  // Figés au montage : un nouveau rendu de la page ne recrée pas le builder.
  const [enabledExtras] = useState(extraWidgets);
  const [library] = useState(libraryWidgets);
  const editedRef = useRef<ComponentSchema | null>(null);
  const [widgetTitles, setWidgetTitles] = useState<Record<string, string>>({});
  const [exhausted, setExhausted] = useState<string[]>([]);
  const router = useRouter();
  const container = useRef<HTMLDivElement>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const builderRef = useRef<BuilderInternals | null>(null);
  const paletteContainers = useRef(new Map<string, HTMLUListElement>());
  const selectedKeyRef = useRef<string | null>(null);
  const paletteToggleRef = useRef<HTMLButtonElement>(null);
  const panelToggleRef = useRef<HTMLButtonElement>(null);
  const drawerOrigin = useRef<"palette" | "panel">("palette");
  const [ready, setReady] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [statusText, setStatusText] = useState<string | null>(null);
  const [statusIsError, setStatusIsError] = useState(false);
  const [widgetsError, setWidgetsError] = useState(false);
  const [pending, startTransition] = useTransition();
  const [publishPending, startPublishTransition] = useTransition();
  const [publishOpen, setPublishOpen] = useState(false);
  // Présentation choisie ici (G9, I5) : elle fait partie du schéma du brouillon. Passer d'une
  // seule page à plusieurs étapes change le builder Formio (display) : il est alors recréé sur le
  // schéma en cours d'édition, rien n'est perdu.
  const [sourceSchema, setSourceSchema] = useState(schema);
  const [liveSchema, setLiveSchema] = useState(schema);
  const [layout, setLayout] = useState<Layout>(() => layoutOf(schema));
  const [paletteGroups, setPaletteGroups] = useState<PaletteGroupData[]>([]);
  const [paletteQuery, setPaletteQuery] = useState("");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [selected, setSelected] = useState<SelectedField | null>(null);
  const [canMove, setCanMove] = useState({ up: false, down: false });
  const [fieldTotal, setFieldTotal] = useState(questionCount);
  const [liveHasSubmit, setLiveHasSubmit] = useState(hasSubmit);
  const [tick, setTick] = useState(0);
  // Incrémenté à chaque (re)création du builder : réapplique la sélection et le résumé du champ
  // sur le nouveau canevas, même si ni tick ni selectedKey n'ont changé (après un enregistrement).
  const [builderEpoch, setBuilderEpoch] = useState(0);
  const [drawer, setDrawer] = useState<"palette" | "panel" | null>(null);
  const [activeTab, setActiveTab] = useState<EditorTab>("champ");
  const [announce, setAnnounce] = useState("");
  // Confirmation après l'enregistrement d'un champ, avec ce qu'il reste à faire ; retirée dès la suite.
  const [fieldNotice, setFieldNotice] = useState<string | null>(null);
  if (sourceSchema !== schema) {
    // Nouveau brouillon servi par la page (enregistrement, publication) : il fait foi.
    setSourceSchema(schema);
    setLiveSchema(schema);
    setLayout(layoutOf(schema));
  }

  const changeLayout = (next: Layout) => {
    const current = builderRef.current?.schema ?? liveSchema;
    const updated = applyLayout(current, next);
    setLayout(next);
    setDirty(true);
    setStatusText(null);
    // Le builder n'est recréé que si le display Formio change (une page ↔ étapes).
    if ((updated as { display?: unknown }).display !== (current as { display?: unknown }).display) setLiveSchema(updated);
  };

  // Un widget « une seule fois » déjà posé : le refus est dit, rien n'est ajouté.
  const refuseRepeated = (name: string) => {
    setStatusIsError(true);
    setStatusText(WIDGET_EDITOR_MESSAGES.once(name));
  };

  useEffect(() => {
    let cancelled = false;
    const host = document.createElement("div");
    (async () => {
      // Formio manipule le DOM : chargement côté navigateur uniquement.
      const { Formio, Components } = await import("@formio/js");
      if (cancelled || !container.current) return;
      // B1 : noms français, onglets traduits et palette par intention. Avant les widgets, pour que
      // leurs onglets de base héritent aussi de la traduction (baseEditForm/component.editForm).
      localizeBuilderComponents(Components as unknown as FormioComponents);
      installPlainEditors(Components.components.textarea as { prototype: object } | undefined);
      // Widgets du registre (ADR 0002) : palette « Widgets H-Box » et rendu dans le canevas. Un
      // registre invalide n'empêche pas d'éditer les champs standard.
      let widgetGroup: BuilderGroup | undefined;
      try {
        const registered = registerBuilderWidgets(Components as unknown as BuilderComponents, undefined, undefined, enabledExtras);
        widgetGroup = registered.group;
        setWidgetTitles(registered.titles);
        for (const error of registered.errors) console.error(error);
      } catch (error) {
        console.error("Registre de widgets :", error);
        setWidgetsError(true);
      }
      const libraryGroup = registerBuilderLibrary(Components as unknown as BuilderComponents, library, () => editedRef.current);
      const frameOption: EditorFrameOption = (component) => editorFrameProps(component, library);
      container.current.appendChild(host);
      const instance = (await Formio.builder(host, withSubmitButton(liveSchema), {
        language: "fr",
        i18n: { fr: { ...formioFr, ...formioBuilderFr } },
        builder: builderOption({ [LIBRARY_GROUP_KEY]: libraryGroup, ...(widgetGroup ? { [PALETTE_GROUP_KEY]: widgetGroup } : {}) }),
        [EDITOR_FRAME_OPTION]: frameOption,
        templates: builderTemplates,
        editForm: PLAIN_EDITORS,
      })) as unknown as BuilderInternals;
      if (cancelled) {
        instance.destroy?.();
        return;
      }
      builderRef.current = instance;
      watchEditedComponent(instance, (component) => {
        editedRef.current = component;
        // Le dialogue montre les réglages réellement appliqués (défauts des réglages absents ou refusés).
        const widget = libraryWidgetOf(component, library);
        if (widget) component[WIDGET_SETTINGS_KEY] = resolveWidgetSettings(widget, component[WIDGET_SETTINGS_KEY]);
      });
      guardPaste(instance, (copied) => {
        const [repeated] = repeatedWidgets(instance.form as Partial<FormioSchema>, [copied], library);
        if (repeated) refuseRepeated(repeated.label);
        return !repeated;
      });
      // Glisser-déposer depuis la palette personnalisée : nos conteneurs sont enregistrés auprès
      // de dragula et repoussés à chaque reconstruction du builder (wrapper sur initDragula).
      superviseEditDialog(instance, host, (component) => {
        const label = typeof component.label === "string" ? component.label.trim() : "";
        const notice = `${label ? `Champ « ${label} » enregistré` : "Champ enregistré"} dans l’éditeur. Enregistrez maintenant le formulaire, puis publiez-le pour le mettre en ligne.`;
        setFieldNotice(notice);
        setAnnounce(notice);
      });
      keepSubmitLast(instance, host);
      patchInitDragula(instance, () => [...paletteContainers.current.values()]);
      setPaletteGroups(paletteGroupsFrom(instance));
      instance.on("change", () => {
        setDirty(true);
        setStatusText(null);
        setTick((value) => value + 1);
      });
      setBuilderEpoch((value) => value + 1);
      setReady(true);
    })();
    return () => {
      cancelled = true;
      builderRef.current?.destroy?.();
      builderRef.current = null;
      host.remove();
    };
  }, [liveSchema, enabledExtras, library]);

  // Conteneurs de la palette auprès de dragula dès qu'ils existent (groupes lus après init).
  useEffect(() => {
    const builder = builderRef.current;
    if (!builder || !ready) return;
    pushPaletteContainers(builder, [...paletteContainers.current.values()]);
  }, [paletteGroups, ready]);

  useEffect(() => {
    selectedKeyRef.current = selectedKey;
  }, [selectedKey]);

  // Sélection, résumé du champ et gardes Monter/Descendre recalculés à chaque changement de
  // schéma : la sélection survit aux reconstructions du canevas, et disparaît si le composant
  // n'existe plus (suppression, annulation d'un ajout).
  useEffect(() => {
    const builder = builderRef.current;
    const host = container.current;
    if (!builder || !host || !ready) return;
    if (selectedKey !== null && findComponentRef(builder.form, selectedKey) === null) {
      setSelectedKey(null);
      setSelected(null);
      setCanMove({ up: false, down: false });
      applySelectionClass(host, null);
      return;
    }
    applySelectionClass(host, selectedKey);
    const ref = selectedKey === null ? null : findComponentRef(builder.form, selectedKey);
    if (ref === null) {
      setSelected(null);
      setCanMove({ up: false, down: false });
    } else {
      const component = ref.schema;
      const type = typeof component.type === "string" ? component.type : "";
      const widget = libraryWidgetOf(component, library);
      const warning = !widget ? WIDGET_EDITOR_MESSAGES.unknown : widget.status === "disabled" ? WIDGET_EDITOR_MESSAGES.disabled : null;
      setSelected({
        key: selectedKey ?? "",
        type,
        title: isLibraryComponent(component) ? (widget?.label ?? WIDGET_EDITOR_MESSAGES.fallbackName) : componentTypeTitle(type, widgetTitles),
        library: isLibraryComponent(component) ? { isStatic: isStaticLibraryComponent(component), warning } : null,
        label: typeof component.label === "string" ? component.label : "",
        placeholder: typeof component.placeholder === "string" ? component.placeholder : "",
        description: typeof component.description === "string" ? component.description : "",
        required: component.validate?.required === true,
      });
      setCanMove({
        up: moveInsertionIndex(ref, "up") !== null,
        down: moveInsertionIndex(ref, "down") !== null,
      });
    }
    setFieldTotal(countFields(builder.form));
    setLiveHasSubmit(hasSubmitButton(builder.form));
    setExhausted(exhaustedWidgets(builder.form as Partial<FormioSchema>, library));
  }, [tick, selectedKey, ready, builderEpoch, library, widgetTitles]);

  // La palette reste sous la barre, dont la hauteur change (retour à la ligne, confirmation).
  useEffect(() => {
    const editor = editorRef.current;
    const bar = barRef.current;
    if (!editor || !bar) return;
    const observer = new ResizeObserver(() => editor.style.setProperty("--tf-editor-bar-height", `${bar.offsetHeight}px`));
    observer.observe(bar);
    return () => observer.disconnect();
  }, []);

  // Quitter la page avec des modifications non enregistrées demande confirmation.
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // Tiroirs mobiles : Échap ferme et rend le focus au bouton qui a ouvert le tiroir.
  useEffect(() => {
    if (drawer === null) return;
    const panel = document.getElementById(drawer === "palette" ? "tf-editor-palette" : "tf-editor-panel");
    panel?.querySelector<HTMLElement>("button")?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setDrawer(null);
      (drawerOrigin.current === "palette" ? paletteToggleRef : panelToggleRef).current?.focus();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [drawer]);

  const toggleDrawer = (which: "palette" | "panel") => {
    drawerOrigin.current = which;
    setDrawer((current) => (current === which ? null : which));
  };

  const closeDrawer = () => {
    setDrawer(null);
    (drawerOrigin.current === "palette" ? paletteToggleRef : panelToggleRef).current?.focus();
  };

  // Clic dans le canevas : sélectionne le composant (onglet Champ), sans gêner les boutons
  // d'action natifs ni le glisser-déposer.
  const onCanvasClick = (event: React.MouseEvent) => {
    const host = container.current;
    if (!host) return;
    const key = componentKeyAt(host, event.target);
    if (key === null) return;
    setSelectedKey(key);
    setActiveTab("champ");
  };

  // Clic-ajouter depuis la palette (WCAG 2.5.7) : dépôt simulé sur le mécanisme natif — même
  // résultat que le glisser-déposer, dialogue d'édition compris.
  const addFromPalette = (entry: PaletteEntryData, groupKey: string) => {
    const builder = builderRef.current;
    const host = container.current;
    if (!builder || !host) return;
    const widget = library.find(({ id }) => id === libraryEntryId(entry.key));
    if (widget && exhaustedWidgets(builder.form as Partial<FormioSchema>, [widget]).length > 0) {
      refuseRepeated(widget.label);
      return;
    }
    if (!simulatePaletteDrop(builder, host, entry, groupKey, selectedKeyRef.current)) {
      setStatusIsError(true);
      setStatusText("Ajout impossible : rechargez la page puis réessayez.");
    }
  };

  const move = (direction: "up" | "down") => {
    const builder = builderRef.current;
    const host = container.current;
    const key = selectedKeyRef.current;
    if (!builder || !host || key === null) return;
    if (simulateMove(builder, host, key, direction)) {
      setAnnounce(direction === "up" ? "Champ monté." : "Champ descendu.");
    }
  };

  // Réglage rapide du panneau Champ : mutation du schéma vivant puis reconstruction du parent
  // et événement `change` — la même séquence que la sauvegarde du dialogue natif (saveComponent).
  const quickEdit = (patch: QuickEditPatch) => {
    const builder = builderRef.current;
    const host = container.current;
    const key = selectedKeyRef.current;
    if (!builder || !host || key === null) return;
    const ref = findComponentRef(builder.form, key);
    if (ref === null) return;
    if (patch.label !== undefined) ref.schema.label = patch.label;
    if (patch.placeholder !== undefined) ref.schema.placeholder = patch.placeholder;
    if (patch.description !== undefined) ref.schema.description = patch.description;
    if (patch.required !== undefined) {
      ref.schema.validate = { ...(ref.schema.validate ?? {}), required: patch.required };
    }
    const zone = dropZoneFor(host, ref.parentArray);
    const parent = zone?.formioComponent as { rebuild?: () => unknown } | undefined;
    Promise.resolve(parent?.rebuild?.()).then(() => builder.emit("change", builder.form));
  };

  const openEdit = () => {
    const host = container.current;
    const key = selectedKeyRef.current;
    if (!host || key === null) return;
    openComponentEdit(host, key);
  };

  const save = () => {
    const builder = builderRef.current;
    if (!builder) return;
    setStatusIsError(false);
    setStatusText("Enregistrement…");
    setFieldNotice(null);
    startTransition(async () => {
      // Le mode de présentation est posé sur le schéma enregistré (il sera figé à la publication).
      const result = await saveDraft(workspaceSlug, formId, draftId, JSON.stringify(applyLayout(builder.schema, layout)));
      setStatusIsError(!result.ok);
      if (result.ok) {
        setDirty(false);
        setStatusText(`Enregistré à ${new Date().toLocaleTimeString("fr-FR")}. À publier pour le mettre en ligne.`);
      } else {
        setStatusText(`Enregistrement impossible : ${result.error} Vos modifications sont gardées, réessayez.`);
      }
    });
  };

  const confirmPublish = () => {
    setPublishOpen(false);
    startPublishTransition(async () => {
      // Modifications en cours : elles sont enregistrées d'abord, sinon la publication figerait
      // une version qui ne correspond pas à ce que l'écran montre (review iter 1). Un échec
      // d'enregistrement annule la publication, les modifications restent dans le builder.
      if (dirty) {
        const builder = builderRef.current;
        if (!builder) {
          setStatusIsError(true);
          setStatusText("Enregistrement impossible : rechargez la page puis réessayez. Publication annulée.");
          return;
        }
        const saved = await saveDraft(workspaceSlug, formId, draftId, JSON.stringify(applyLayout(builder.schema, layout)));
        if (!saved.ok) {
          setStatusIsError(true);
          setStatusText(`Enregistrement impossible : ${saved.error} Publication annulée, vos modifications sont gardées.`);
          return;
        }
        setDirty(false);
      }
      const result = await publish(workspaceSlug, formId, draftId);
      if (result.ok) {
        // Retour sur la page avec le bandeau de réussite (le brouillon publié n'existe plus :
        // l'éditeur se démonte, le bandeau est servi par la page, ?publie=).
        router.push(`${formHref}?publie=${version}`);
      } else {
        setStatusIsError(true);
        setStatusText(result.error);
      }
    });
  };

  const filteredGroups = filterPalette(withLibraryCards(paletteGroups, library, exhausted), paletteQuery);
  // Le texte d'erreur est porté par l'alerte (role="alert") : la région status reste sur l'état
  // d'enregistrement, pour ne pas annoncer deux fois le même message.
  const saveStateText = statusIsError
    ? dirty
      ? "Modifications non enregistrées"
      : "Enregistré"
    : (statusText ?? (dirty ? "Modifications non enregistrées" : ready ? "Enregistré" : "Chargement des questions…"));
  const noQuestions = ready && fieldTotal === 0;

  return (
    <div className="tf-editor" ref={editorRef}>
      <h1 className="tf-sr-only">Éditeur : {title}</h1>
      <div className="tf-editor-bar" ref={barRef}>
        <div className="tf-editor-bar-left">
          <Link href={listHref} className="tf-btn tf-btn-secondary tf-editor-back" aria-label="Retour à la liste des formulaires">
            ← Formulaires
          </Link>
          <FormTitleEdit
            workspaceSlug={workspaceSlug}
            formId={formId}
            title={title}
            onRenamed={(message) => {
              setStatusIsError(false);
              setStatusText(message);
            }}
          />
          <span className="tf-badge tf-badge-draft">Brouillon v{version}</span>
          {formStatus !== "DRAFT" && <span className={`tf-badge tf-badge-${formStatus.toLowerCase()}`}>{statusLabel}</span>}
        </div>
        <div className="tf-editor-bar-right">
          <p className="tf-editor-save-state" role="status" aria-live="polite" data-unsaved={dirty && !pending ? "true" : undefined}>
            {saveStateText}
          </p>
          <button type="button" className="tf-btn tf-btn-secondary" onClick={save} disabled={!ready || !dirty || pending}>
            {pending ? "Enregistrement…" : "Enregistrer"}
          </button>
          {!dirty && (
            <Link className="tf-btn tf-btn-secondary" href={previewHref}>
              Aperçu
            </Link>
          )}
          <button
            type="button"
            className="tf-btn"
            onClick={() => setPublishOpen(true)}
            disabled={!ready || publishPending || noQuestions}
          >
            {publishPending ? "Publication…" : "Publier"}
          </button>
          {/* Lue par la région d'annonces plus bas : pas de rôle ici, sinon elle serait annoncée deux fois. */}
          {fieldNotice && <p className="tf-editor-notice">{fieldNotice}</p>}
        </div>
      </div>
      {statusIsError && statusText && (
        <p className="tf-alert" role="alert">
          {statusText}
        </p>
      )}
      {noQuestions && (
        <p className="tf-alert" role="alert">
          Ajoutez au moins une question avant de publier.
        </p>
      )}
      {widgetsError && (
        <p className="tf-alert" role="alert">
          Registre de widgets invalide : les widgets H-Box sont indisponibles dans ce builder.
        </p>
      )}
      <div className="tf-editor-toggles">
        <button
          ref={paletteToggleRef}
          type="button"
          className="tf-btn tf-btn-secondary"
          aria-expanded={drawer === "palette"}
          aria-controls="tf-editor-palette"
          onClick={() => toggleDrawer("palette")}
        >
          Champs
        </button>
        <span className="tf-editor-count">
          {fieldTotal} question{fieldTotal > 1 ? "s" : ""}
        </span>
        <button
          ref={panelToggleRef}
          type="button"
          className="tf-btn tf-btn-secondary"
          aria-expanded={drawer === "panel"}
          aria-controls="tf-editor-panel"
          onClick={() => toggleDrawer("panel")}
        >
          Réglages
        </button>
      </div>
      <div className="tf-editor-grid">
        <EditorPalette
          groups={filteredGroups}
          query={paletteQuery}
          resultCount={countPaletteEntries(filteredGroups)}
          ready={ready}
          drawerOpen={drawer === "palette"}
          onQueryChange={setPaletteQuery}
          onAdd={addFromPalette}
          onCloseDrawer={closeDrawer}
          registerContainer={(groupKey, element) => {
            if (element) paletteContainers.current.set(groupKey, element);
            else paletteContainers.current.delete(groupKey);
          }}
        />
        {/* Region et non <main> : le shell admin porte déjà le landmark main de la page. */}
        <div className="tf-editor-stage" id="tf-editor-canevas" role="region" aria-label="Canevas du formulaire">
          <div className="tf-editor-sheet">
            <p className="tf-editor-sheet-hint">
              Votre formulaire tel que le verront les personnes qui le remplissent. Le rendu des champs est celui de Form.io.
            </p>
            <div className="tf-editor-canvas" onClick={onCanvasClick}>
              <div ref={container} style={WIDGET_PREVIEW_STYLE} />
            </div>
          </div>
          <p className="tf-sr-only" role="status" aria-live="polite">
            {announce}
          </p>
        </div>
        <EditorPanel
          activeTab={activeTab}
          onTabChange={setActiveTab}
          drawerOpen={drawer === "panel"}
          onCloseDrawer={closeDrawer}
          selected={selected}
          canMoveUp={canMove.up}
          canMoveDown={canMove.down}
          onQuickEdit={quickEdit}
          onMove={move}
          onOpenEdit={openEdit}
          layout={layout}
          onLayoutChange={changeLayout}
          formInfo={formInfo}
        />
      </div>
      <PublishDialog
        open={publishOpen}
        onClose={() => setPublishOpen(false)}
        onConfirm={confirmPublish}
        draftVersion={version}
        fieldCount={ready ? fieldTotal : fieldCount}
        hasSubmitButton={ready ? liveHasSubmit : hasSubmit}
        pending={publishPending}
        dirty={dirty}
      />
    </div>
  );
}

// Nom du formulaire éditable dans la barre (structure.md §3) : appliqué à la sortie du champ
// (blur ou Entrée), même garde serveur que updateSettings via l'action renameForm.
function FormTitleEdit({
  workspaceSlug,
  formId,
  title,
  onRenamed,
}: {
  workspaceSlug?: string;
  formId: string;
  title: string;
  onRenamed: (message: string) => void;
}) {
  const [value, setValue] = useState(title);
  const [lastTitle, setLastTitle] = useState(title);
  const [lastSubmitted, setLastSubmitted] = useState(title);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  // Garde anti double-soumission (Entrée puis blur) : une ref lue/écrite uniquement dans les
  // gestionnaires d'événements, jamais pendant le rendu.
  const submittingRef = useRef(false);
  if (title !== lastTitle) {
    // La page a été revalidée (renommage ailleurs, publication) : le serveur fait foi.
    setLastTitle(title);
    setValue(title);
    setLastSubmitted(title);
  }

  const submit = () => {
    const trimmed = value.trim();
    if (trimmed === lastSubmitted || submittingRef.current) return;
    submittingRef.current = true;
    startTransition(async () => {
      const result = await renameForm(workspaceSlug, formId, trimmed);
      submittingRef.current = false;
      if (result.ok) {
        setLastSubmitted(trimmed);
        setError(null);
        onRenamed(result.message);
      } else {
        setError(result.error);
      }
    });
  };

  return (
    <div className="tf-editor-title">
      <label htmlFor="tf-editor-title-input">Nom du formulaire</label>
      <input
        id="tf-editor-title-input"
        className="tf-input"
        type="text"
        autoComplete="off"
        value={value}
        maxLength={120}
        disabled={pending}
        onChange={(event) => setValue(event.target.value)}
        onBlur={submit}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            submit();
          } else if (event.key === "Escape") {
            setValue(lastSubmitted);
            setError(null);
          }
        }}
        aria-describedby={error ? "tf-editor-title-error" : undefined}
      />
      {error && (
        <p className="tf-field-error" id="tf-editor-title-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
