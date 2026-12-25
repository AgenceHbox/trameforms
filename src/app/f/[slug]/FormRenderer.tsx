"use client";

import { useEffect, useRef, useState } from "react";
import { formioFr } from "@/lib/formio-fr";
import type { FormioSchema } from "@/lib/jotform/import";
import { isQuestionMode } from "@/lib/presentation";
import { prefillFromSearchParams } from "@/lib/prefill";
import { submitLabelOf } from "@/lib/submit-label";
import { altchaAnchor, isWizardSchema, stepOf, type Step } from "./altcha-placement";
import { creerGestionnaireGoogle } from "./carte-component";
import { loadDraft } from "./draft-resume";
import ThankYou from "./ThankYou";
import { collectWidgetValues } from "./library-widget-component";
import { registerWidgets } from "./widgets";
import { createUploadService, withUploadUrls } from "./upload-service";
import { pageStepName, summarizeSubmission } from "./form-summary";
import {
  buildScreens,
  isAskable,
  isShown,
  nextIndex,
  positionOf,
  previousIndex,
  progressText,
  REVIEW_PROGRESS,
  REVIEW_TITLE,
  screenStyle,
  screenTitle,
  type MonoInstance,
  type Screen,
  type ScreenModel,
} from "./question-mode";

type Props = {
  slug: string;
  schema: object;
  // Information des répondants de l'espace résolu par l'hôte (ADR 0001 §13.1), rendue côté serveur.
  notice: { controllerName: string | null; privacyNotice: string | null; privacyPolicyUrl: string | null } | null;
  // Libellé du champ e-mail qui déclenche la confirmation au répondant (V2.1), null sinon : la
  // mention « Vos données » (art. 13 RGPD) cite alors ce champ en une ligne.
  confirmationEmail?: string | null;
  thankYou?: { message: string | null; delay: string | null };
  // Aperçu du brouillon (B3) : ALTCHA désactivé, aucun envoi ni suivi de visite ; l'envoi affiche un
  // rappel « aucune réponse n'est enregistrée » au lieu de transmettre.
  preview?: boolean;
};
type FormioForm = {
  nosubmit: boolean;
  page?: number;
  pages?: unknown[];
  isLastPage?: () => boolean;
  element?: HTMLElement | null;
  on: (event: string, handler: (arg: unknown) => void) => void;
  emit: (event: string, arg?: unknown) => void;
  submitted?: boolean;
  customErrors?: { message: string }[];
  submission?: { data?: Record<string, unknown> };
  getValue?: () => { data?: Record<string, unknown> };
  setAlert: (type: string, message: string) => void;
  showErrors: (errors: unknown[], triggerEvent?: boolean) => void;
  destroy: () => void;
  // Mode une question par écran : composants rendus et envoi déclenché par le mode.
  components?: MonoInstance[];
  data?: Record<string, unknown>;
  submit?: () => Promise<unknown>;
  // Wizard : navigation entre étapes.
  nextPage?: () => Promise<unknown>;
  prevPage?: () => Promise<unknown>;
};
// Instance Formio vue par la validation écran par écran.
type FormioInstance = MonoInstance & {
  setPristine?: (pristine: boolean) => void;
  checkValidity?: (data: null, dirty: boolean, row: null, silentCheck: boolean) => boolean;
  focus?: () => void;
};
type AltchaWidget = HTMLElement & { reset?: () => void };
// État affiché du mode une question par écran.
type MonoView = {
  review: boolean;
  position: number;
  total: number;
  progress: string;
  title: string;
  recap: Array<{ label: string; value: string }>;
};

const ALTCHA_MISSING = "Vérification anti-robot manquante.";

export default function FormRenderer({ slug, schema, notice, confirmationEmail = null, thankYou = { message: null, delay: null }, preview = false }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const altchaPayload = useRef<string | null>(null);
  const [step, setStep] = useState<Step | null>(null);
  const [stepLabel, setStepLabel] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const doneTitle = useRef<HTMLHeadingElement>(null);
  const [recap, setRecap] = useState<Array<{ label: string; value: string }>>([]);
  const [ready, setReady] = useState(false);

  // Mode « une question par écran » (I5) : choisi dans le builder, figé dans le schéma publié.
  const mono = isQuestionMode(schema);
  const submitSlot = useRef<HTMLDivElement>(null);
  const monoTop = useRef<HTMLDivElement>(null);
  const monoTitle = useRef<HTMLHeadingElement>(null);
  const monoApi = useRef<{ next: () => void; back: () => void; send: () => void } | null>(null);
  const [monoView, setMonoView] = useState<MonoView | null>(null);
  const [monoFocus, setMonoFocus] = useState(0);
  const [sending, setSending] = useState(false);
  // Instance Formio courante, pour le bouton « Reprendre plus tard » (hors de l'effet de montage).
  const formRef = useRef<FormioForm | null>(null);
  // Brouillon « Reprendre plus tard » : lien de reprise + erreur éventuelle.
  const [draftInfo, setDraftInfo] = useState<{ url: string; expiresAt: string } | null>(null);
  const [savingDraft, setSavingDraft] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [draftCopied, setDraftCopied] = useState(false);

  // L'effet ne dépend que de ces trois clés primitives, jamais de l'objet `notice` : il est réhydraté
  // par le serveur, et toute nouvelle identité (router.refresh, revalidation) détruirait puis
  // recréerait le formulaire Formio, ce qui effacerait la saisie en cours.
  const controllerName = notice?.controllerName ?? null;
  const privacyNotice = notice?.privacyNotice ?? null;
  const privacyPolicyUrl = notice?.privacyPolicyUrl ?? null;

  useEffect(() => {
    let form: FormioForm | undefined;
    let cancelled = false;

    // Choix Google Maps de CETTE page, borné à la durée de vie du formulaire : créé au montage,
    // partagé par toutes les cartes du formulaire, remis à zéro au démontage (cleanup ci-dessous).
    const gestionnaireGoogle = creerGestionnaireGoogle();

    const host = document.createElement("div");
    const wizard = isWizardSchema(schema);

    // Préremplissage par l'URL (?cle=valeur) : filtré sur les champs autorisés du schéma publié,
    // hors champs sensibles/fichiers (src/lib/prefill.ts). Le paramètre réservé « draft » porte le
    // jeton de reprise d'un brouillon, ce n'est pas une valeur de champ. Jamais en aperçu.
    const searchParams = preview ? null : new URLSearchParams(window.location.search);
    const draftToken = searchParams?.get("draft") ?? null;
    if (searchParams && draftToken) searchParams.delete("draft");
    const prefill = searchParams ? prefillFromSearchParams(schema as FormioSchema, searchParams) : {};

    // Suivi de visite (tableau de bord) : clé opaque par montage de formulaire, envoi feu-oublié et
    // dédupliqué par position. Jamais en aperçu (preview) : un parcours d'admin ne compte pas.
    let visitorKey: string | null = null;
    let lastVisitSignature = "";
    const trackVisit = (pageIndex: number, pageCount: number) => {
      if (preview) return;
      if (!visitorKey) {
        visitorKey =
          typeof crypto !== "undefined" && "randomUUID" in crypto
            ? crypto.randomUUID()
            : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
      }
      const signature = `${pageIndex}:${pageCount}`;
      if (lastVisitSignature === signature) return;
      lastVisitSignature = signature;
      fetch(`/api/forms/${encodeURIComponent(slug)}/visit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ visitorKey, pageIndex, pageCount }),
        keepalive: true,
      }).catch(() => {});
    };

    // Widget anti-spam créé hors de React. Wizard : inséré dans la dernière étape, devant la
    // navigation, et retiré des autres étapes (Formio redessine l'étape à chaque navigation).
    // Formulaire simple : inséré devant le bouton Envoyer.
    const altcha = document.createElement("altcha-widget") as AltchaWidget;
    altcha.setAttribute("challenge", "/api/altcha");
    altcha.setAttribute("language", "fr-fr");
    altcha.setAttribute("name", "altcha");
    altcha.className = "tf-altcha";
    altcha.addEventListener("verified", (event) => {
      altchaPayload.current = (event as CustomEvent<{ payload: string }>).detail.payload;
      if (altcha.classList.contains("tf-altcha-missing")) showAltchaMissing(false);
    });
    altcha.addEventListener("statechange", (event) => {
      const state = (event as CustomEvent<{ state: string }>).detail.state;
      if (state !== "verified") altchaPayload.current = null;
    });

    // Bloc « Vos données » (A4) + phrase anti-spam (A3), placés près du bouton d'envoi.
    const block = document.createElement("div");
    block.className = "tf-submit-block";
    // La ligne de confirmation e-mail (art. 13) vaut à elle seule l'affichage du dépliant « Vos
    // données », même quand l'espace n'a posé aucune mention d'information.
    const hasNotice = Boolean(controllerName || privacyNotice || privacyPolicyUrl || confirmationEmail);
    if (hasNotice) {
      const details = document.createElement("details");
      details.className = "tf-data-fold";
      const summary = document.createElement("summary");
      summary.textContent = "Vos données";
      details.appendChild(summary);
      const body = document.createElement("div");
      body.className = "tf-data-fold-body";
      if (controllerName) {
        const p = document.createElement("p");
        p.textContent = `Responsable du traitement : ${controllerName}`;
        body.appendChild(p);
      }
      if (privacyNotice) {
        const p = document.createElement("p");
        p.className = "tf-data-fold-notice";
        p.textContent = privacyNotice;
        body.appendChild(p);
      }
      if (privacyPolicyUrl) {
        const p = document.createElement("p");
        const a = document.createElement("a");
        a.href = privacyPolicyUrl;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.textContent = "Politique de confidentialité";
        p.appendChild(a);
        body.appendChild(p);
      }
      if (confirmationEmail) {
        // Art. 13 RGPD : le répondant doit savoir que ses réponses partent aussi par e-mail vers
        // l'adresse qu'il a saisie. Texte brut uniquement (textContent, jamais de HTML).
        const p = document.createElement("p");
        p.className = "tf-data-fold-notice";
        p.textContent = `Un e-mail de confirmation reprenant vos réponses vous sera envoyé à l'adresse saisie dans le champ « ${confirmationEmail} ».`;
        body.appendChild(p);
      }
      details.appendChild(body);
      block.appendChild(details);
    }
    const antispam = document.createElement("p");
    antispam.className = "tf-antispam-note";
    antispam.textContent = "Cette vérification protège le formulaire contre les robots. Elle ne dépose aucun traceur.";
    if (!preview) {
      block.appendChild(antispam);
      block.appendChild(altcha);
    }

    // Retiré ou déplacé, le widget repart de zéro : une vérification antérieure ne compte plus.
    const detachAltcha = () => {
      block.remove();
      altchaPayload.current = null;
    };

    const sync = () => {
      if (!form || cancelled) return;
      const currentStep = stepOf(form, wizard);
      setStep(currentStep);
      setStepLabel(currentStep ? pageStepName(form.pages, form.page ?? 0) : null);
      trackVisit(currentStep ? currentStep.current - 1 : 0, currentStep ? currentStep.total : 1);
      const anchor = altchaAnchor<Element>(form, wizard);
      if (anchor?.parentElement) {
        if (block.nextElementSibling !== anchor || !block.isConnected) {
          detachAltcha();
          anchor.parentElement.insertBefore(block, anchor);
          if (!preview) altcha.reset?.();
        }
      } else if (block.parentNode) {
        detachAltcha();
      }
    };

    // Erreur « ALTCHA manquant » portée par les erreurs personnalisées de Formio : un simple
    // setAlert serait effacé par le cycle de validation qui suit l'envoi.
    const showAltchaMissing = (missing: boolean) => {
      altcha.classList.toggle("tf-altcha-missing", missing);
      if (!form) return;
      // Une question par écran : le message est porté par le widget, sous le bouton d'envoi du
      // mode ; la liste d'erreurs Formio (en tête du formulaire) n'a rien à y ajouter.
      if (mono) {
        if (missing) focusAltcha();
        return;
      }
      form.customErrors = missing ? [{ message: ALTCHA_MISSING }] : [];
      if (missing || form.submitted) form.showErrors([], false);
      if (missing) focusAltcha();
    };

    const focusAltcha = () => {
      altcha.scrollIntoView({ behavior: "smooth", block: "center" });
      const checkbox = (altcha.shadowRoot ?? altcha).querySelector<HTMLElement>('input[type="checkbox"]');
      checkbox?.focus({ preventScroll: true });
    };

    // Le lien « Vérification anti-robot manquante » de la liste d'erreurs ne vise aucun champ
    // Formio : il mène à la case ALTCHA. Intercepté en capture, avant le gestionnaire Formio qui
    // ramènerait le wizard à la première étape.
    const onErrorLink = (event: Event) => {
      if (event instanceof KeyboardEvent && event.key !== "Enter") return;
      const link = (event.target as Element | null)?.closest?.('[ref="errorRef"]');
      if (!link?.textContent?.includes(ALTCHA_MISSING)) return;
      event.preventDefault();
      event.stopPropagation();
      focusAltcha();
    };
    host.addEventListener("click", onErrorLink, true);
    host.addEventListener("keydown", onErrorLink, true);

    const onSubmit = async (submission: unknown) => {
      if (preview) {
        form?.emit("submitError", "L’aperçu n’envoie aucune réponse.");
        form?.setAlert("info", "Aperçu seulement : aucune réponse n’a été envoyée.");
        return;
      }
      const data = (submission as { data: Record<string, unknown> }).data;
      try {
        if (!altchaPayload.current) {
          // Formio vient d'afficher « Envoi effectué » : remplacé par l'erreur.
          form?.emit("submitError", ALTCHA_MISSING);
          showAltchaMissing(true);
          setSending(false);
          return;
        }
        form?.setAlert("info", "Envoi en cours…");
        const position = form ? stepOf(form, wizard) : null;
        const visit = { visitorKey, pageIndex: (position?.current ?? 1) - 1, pageCount: position?.total ?? 1 };
        const response = await fetch(`/api/forms/${encodeURIComponent(slug)}/submissions`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ data, visit, altcha: altchaPayload.current }),
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) {
          // Le défi ALTCHA est à usage unique : un nouvel essai demande une nouvelle vérification.
          altchaPayload.current = null;
          altcha.reset?.();
          throw new Error(result.error ?? "Envoi impossible pour le moment. Réessayez dans un instant.");
        }
        form?.emit("submitDone", submission);
        if (result.redirect) window.location.assign(result.redirect);
        else {
          const submissionData = form?.getValue?.().data ?? form?.submission?.data ?? data ?? {};
          setRecap(summarizeSubmission(schema, submissionData as Record<string, unknown>));
          setDone(true);
        }
      } catch (error) {
        form?.emit("submitError", error);
        const message =
          error instanceof TypeError
            ? "Connexion impossible. Vérifiez votre réseau puis réessayez."
            : error instanceof Error
              ? error.message
              : "Envoi impossible, réessayez.";
        form?.setAlert("danger", message);
        form?.element?.scrollIntoView({ behavior: "smooth", block: "start" });
        setSending(false);
      }
    };

    // --- Mode « une question par écran » (I5) -----------------------------------------------
    // Formio rend tout le formulaire (display « form ») ; une feuille de style masque ce qui
    // n'est pas l'écran courant (question-mode.ts). Validation, conditions, widgets et données
    // restent ceux de Formio : rien n'est réécrit pour ce mode.
    const monoStyle = document.createElement("style");
    let model: ScreenModel = { screens: [], containers: [], extras: [] };
    let currentKey: string | null = null;
    let currentIndex = -1;
    let review = false;

    const formData = () => form?.data ?? form?.submission?.data ?? {};

    const refreshMono = () => {
      if (!form || cancelled) return;
      model = buildScreens(form.components ?? []);
      if (!review) {
        let index = currentKey === null ? -1 : model.screens.findIndex((screen) => screen.key === currentKey);
        if (index < 0 || !isAskable(model.screens[index])) {
          // Première ouverture, ou question courante devenue masquée : la suivante encore posée.
          const from = index >= 0 ? index : currentKey === null ? -1 : Math.min(currentIndex, model.screens.length) - 1;
          const next = nextIndex(model.screens, from);
          if (next === null) review = true;
          else index = next;
        }
        if (!review) {
          currentIndex = index;
          currentKey = model.screens[index].key;
        }
      }
      const screen = review ? null : model.screens[currentIndex];
      monoStyle.textContent = screenStyle(model, screen ? currentIndex : "review");
      const { position, total } = positionOf(model.screens, screen ? currentIndex : "review");
      const view: MonoView = {
        review: !screen,
        position,
        total,
        progress: screen ? progressText(position, total, screen.group) : REVIEW_PROGRESS,
        title: screen ? screenTitle(screen).text : REVIEW_TITLE,
        recap: screen ? [] : summarizeSubmission(schema, formData(), Infinity),
      };
      setMonoView((previous) => (previous && JSON.stringify(previous) === JSON.stringify(view) ? previous : view));
    };

    // `focusTitle` : le titre du nouvel écran reçoit le focus (comme le prototype) ; faux quand le
    // focus va directement au champ à corriger.
    const goTo = (target: number | "review", focusTitle = true) => {
      review = target === "review";
      if (target !== "review") {
        currentIndex = target;
        currentKey = model.screens[target].key;
      }
      refreshMono();
      if (focusTitle) setMonoFocus((count) => count + 1);
    };

    // Premier composant invalide de l'écran (null : écran valide). `dirty` : erreurs affichées
    // sous les champs ; sinon vérification silencieuse.
    const invalidIn = (screen: Screen, dirty: boolean): FormioInstance | null => {
      let first: FormioInstance | null = null;
      for (const root of screen.roots as FormioInstance[]) {
        if (!isShown(root)) continue;
        if (dirty) root.setPristine?.(false);
        const valid = root.checkValidity?.(null, dirty, null, !dirty) ?? true;
        if (!valid && !first) first = root;
      }
      return first;
    };

    // Envoi refusé par une question (condition changée, champ vidé depuis) : retour à cet écran,
    // erreurs affichées et focus sur le champ à corriger.
    const showFirstInvalid = () => {
      const index = model.screens.findIndex((screen) => isAskable(screen) && invalidIn(screen, false));
      if (index < 0) return false;
      goTo(index, false);
      invalidIn(model.screens[index], true)?.focus?.();
      return true;
    };

    // Réponse finale des widgets de bibliothèque attendue avant de juger l'écran. Faux : une attente est
    // déjà en cours (double appui), ou la page a été quittée. Sans tel widget, rien n'est attendu.
    let collecting = false;
    const collected = async (roots: unknown[]) => {
      const wait = collectWidgetValues(roots);
      if (!wait) return true;
      collecting = true;
      await wait;
      collecting = false;
      return !cancelled;
    };

    const monoNext = async () => {
      if (!form || review || collecting) return;
      const screen = model.screens[currentIndex];
      if (screen && !(await collected(screen.roots))) return;
      const invalid = screen ? invalidIn(screen, true) : null;
      if (invalid) {
        invalid.focus?.();
        return;
      }
      goTo(nextIndex(model.screens, currentIndex) ?? "review");
    };

    const monoBack = () => {
      const target = previousIndex(model.screens, review ? model.screens.length : currentIndex);
      if (target !== null) goTo(target);
    };

    const monoSend = async () => {
      if (!form || !review || collecting) return;
      if (!(await collected([form]))) return;
      refreshMono();
      if (showFirstInvalid()) return;
      if (!altchaPayload.current) {
        showAltchaMissing(true);
        return;
      }
      setSending(true);
      // Validation complète et événement « submit » de Formio (onSubmit ci-dessus), comme le
      // bouton Envoyer du mode classique.
      form.submit?.().catch(() => {
        setSending(false);
        showFirstInvalid();
      });
    };

    (async () => {
      // Formio et le widget ALTCHA manipulent le DOM : chargement côté navigateur uniquement.
      const [{ Formio, Components }] = await Promise.all([
        import("@formio/js"),
        preview ? undefined : import("altcha"),
        preview ? undefined : import("altcha/i18n/fr-fr"),
      ]);
      if (cancelled || !container.current) return;
      // Composants H-Box absents de Formio : les widgets du registre (ADR 0002). Un registre
      // invalide ne prive pas les formulaires sans widget de leur rendu.
      try {
        registerWidgets(Components as unknown as Parameters<typeof registerWidgets>[0], gestionnaireGoogle);
      } catch (error) {
        console.error("Registre de widgets :", error);
      }
      // Un hôte propre à chaque montage : une instance abandonnée (double montage du mode strict)
      // ne peut pas vider le formulaire affiché en se détruisant.
      container.current.appendChild(host);
      // Une question par écran : un wizard est rendu en une seule page, ses étapes deviennent les
      // noms d'étape de la progression ; la feuille de style de l'écran vit hors de l'hôte Formio.
      if (mono) container.current.appendChild(monoStyle);
      const prepared = preview ? schema : withUploadUrls(schema, slug);
      const renderSchema = mono ? { ...prepared, display: "form" } : prepared;
      // Brouillon lu avant de créer le formulaire : un widget de bibliothèque reçoit ainsi sa valeur dès
      // son démarrage, le seul moment que beaucoup de widgets écoutent (« ready » chez Jotform).
      const draft = draftToken ? await loadDraft(slug, draftToken) : { data: {}, expired: false };
      if (cancelled) return;
      const initialData = { ...prefill, ...draft.data };

      form = (await Formio.createForm(host, renderSchema, {
        language: "fr",
        // Pièces jointes : dépôt vers /api/uploads, un défi ALTCHA par fichier.
        ...(preview ? {} : { fileService: createUploadService() }),
        // Valeurs préremplies par l'URL (déjà filtrées) et brouillon repris : données initiales du formulaire.
        ...(Object.keys(initialData).length > 0 ? { submission: { data: initialData } } : {}),
        i18n: { fr: formioFr },
        // Le fil d'Ariane reprend les titres de sauts de page Jotform (« Saut de page ») : remplacé
        // par l'indicateur d'étape. Pas de bouton Annuler : il effaçait tout le formulaire.
        breadcrumbSettings: { clickable: false },
        buttonSettings: { showCancel: false },
      })) as unknown as FormioForm;
      if (cancelled) {
        form.destroy();
        return;
      }
      // Gestionnaire d'envoi branché avant tout appel susceptible d'échouer : sans lui, Formio
      // afficherait « Envoi effectué » sans rien transmettre.
      form.nosubmit = true;
      form.on("submit", onSubmit);
      // Changement d'étape : Formio valide la page avant son crochet `beforePage`. La réponse finale des
      // widgets de bibliothèque est donc demandée avant, ici ; à l'envoi, `beforeSubmit` s'en charge.
      if (wizard && !mono) {
        const instance = form as Required<Pick<FormioForm, "nextPage" | "prevPage">>;
        for (const move of ["nextPage", "prevPage"] as const) {
          const native = instance[move].bind(form);
          instance[move] = async () => {
            await collectWidgetValues([form]);
            return native();
          };
        }
      }
      formRef.current = form;
      setReady(true);

      if (draft.expired) form.setAlert("warning", "Ce brouillon a expiré : le formulaire repart à zéro.");

      if (mono) {
        // Bloc « Vos données » + anti-spam sur l'écran d'envoi, devant le bouton Envoyer du mode.
        if (!preview) submitSlot.current?.appendChild(block);
        monoApi.current = { next: monoNext, back: monoBack, send: monoSend };
        for (const event of ["render", "change"]) form.on(event, refreshMono);
        refreshMono();
        return;
      }

      if (!preview) {
        const events = wizard ? ["render", "wizardPageSelected", "nextPage", "prevPage", "change"] : ["render", "change"];
        for (const event of events) form.on(event, sync);
        sync();
      } else {
        setStep(stepOf(form, wizard));
      }
    })();

    return () => {
      cancelled = true;
      formRef.current = null;
      monoApi.current = null;
      monoStyle.remove();
      detachAltcha();
      form?.destroy();
      host.remove();
      // Navigation App Router /f/A → /f/B (ou démontage) : le choix Google de la page, porté par le
      // gestionnaire de ce montage, ne doit pas fuiter vers le formulaire suivant.
      gestionnaireGoogle.reinitialiser();
    };
  }, [slug, schema, mono, controllerName, privacyNotice, privacyPolicyUrl, confirmationEmail, preview]);

  useEffect(() => {
    if (!done) return;
    window.scrollTo({ top: 0 });
    // Sans `preventScroll` : dans un cadre intégré, c'est le focus qui ramène le titre en vue.
    doneTitle.current?.focus();
  }, [done]);

  // Changement d'écran : la progression revient en vue et le titre de la question reçoit le focus.
  useEffect(() => {
    if (monoFocus === 0) return;
    monoTop.current?.scrollIntoView({ block: "start" });
    monoTitle.current?.focus({ preventScroll: true });
  }, [monoFocus]);

  // « Reprendre plus tard » : enregistre la saisie courante côté serveur (filtrée sur les champs
  // autorisés du schéma) et affiche le lien de reprise. Jamais en aperçu.
  const saveDraft = async () => {
    const form = formRef.current;
    if (!form || savingDraft || preview) return;
    setSavingDraft(true);
    setDraftError(null);
    setDraftCopied(false);
    try {
      await collectWidgetValues([form], true);
      const data = form.getValue?.().data ?? form.submission?.data ?? form.data ?? {};
      const response = await fetch(`/api/forms/${encodeURIComponent(slug)}/drafts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ data }),
      });
      const result = (await response.json().catch(() => ({}))) as { token?: string; expiresAt?: string; error?: string };
      if (!response.ok || !result.token) throw new Error(result.error ?? "Sauvegarde impossible pour le moment.");
      const tokenParam = encodeURIComponent(result.token);
      setDraftInfo({
        url: `${window.location.origin}${window.location.pathname}?draft=${tokenParam}`,
        expiresAt: result.expiresAt ?? "",
      });
      // L'adresse courante devient le lien de reprise : recharger la page reprend le brouillon.
      window.history.replaceState(null, "", `?draft=${tokenParam}`);
    } catch (error) {
      setDraftError(error instanceof Error ? error.message : "Sauvegarde impossible, réessayez.");
    } finally {
      setSavingDraft(false);
    }
  };

  const copyDraftLink = () => {
    if (!draftInfo || !navigator.clipboard?.writeText) return;
    navigator.clipboard.writeText(draftInfo.url).then(
      () => setDraftCopied(true),
      () => setDraftCopied(false),
    );
  };

  const stepText = step ? `Étape ${step.current} sur ${step.total}${stepLabel ? ` · ${stepLabel}` : ""}` : null;

  // Le conteneur Formio reste toujours rendu à la même place : sinon React le recycle pour la
  // page de remerciement et le formulaire (inséré hors de React) resterait affiché dessus.
  return (
    <>
      {done && (
        <ThankYou message={thankYou.message} delay={thankYou.delay} recap={recap} titleRef={doneTitle} />
      )}
      {!done && step && stepText && (
        <div className="tf-steps" aria-live="polite">
          <p className="tf-steps-text">{stepText}</p>
          <div
            className="tf-steps-bar"
            role="progressbar"
            aria-valuemin={1}
            aria-valuemax={step.total}
            aria-valuenow={step.current}
            aria-label={stepText}
          >
            <div style={{ width: `${(step.current / step.total) * 100}%` }} />
          </div>
        </div>
      )}
      {!done && mono && monoView && (
        <div className="tf-steps" ref={monoTop}>
          <p className="tf-steps-text" aria-live="polite">
            {monoView.progress}
          </p>
          <div
            className="tf-steps-bar"
            role="progressbar"
            aria-label="Progression"
            aria-valuemin={1}
            aria-valuemax={monoView.total}
            aria-valuenow={monoView.position}
            aria-valuetext={monoView.progress}
          >
            <div style={{ width: `${(monoView.position / monoView.total) * 100}%` }} />
          </div>
        </div>
      )}
      {!done && mono && monoView && (
        <h1 className="tf-mono-title" ref={monoTitle} tabIndex={-1}>
          {monoView.title}
        </h1>
      )}
      {!done && mono && monoView?.review && (
        <div className="tf-recap tf-mono-recap" aria-labelledby="tf-mono-recap-title">
          <h2 id="tf-mono-recap-title">Récapitulatif</h2>
          {monoView.recap.length > 0 ? (
            <dl className="tf-recap-list">
              {monoView.recap.map((item, index) => (
                <div key={`${item.label}-${index}`} className="tf-recap-row">
                  <dt>{item.label}</dt>
                  <dd>{item.value}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p>Aucune réponse saisie. Vous pouvez revenir en arrière pour compléter le formulaire.</p>
          )}
        </div>
      )}
      {!done && !ready && (
        <p className="tf-loading" role="status">
          Chargement du formulaire…
        </p>
      )}
      <div ref={container} hidden={done} className={mono ? "tf-mono" : undefined} />
      {!done && !preview && (
        <div className="tf-draft-bar">
          <button type="button" className="btn tf-draft-save" onClick={saveDraft} disabled={savingDraft}>
            {savingDraft ? "Sauvegarde en cours…" : "Reprendre plus tard"}
          </button>
          {draftError && (
            <p className="tf-draft-error" role="alert">
              {draftError}
            </p>
          )}
          {draftInfo && (
            <div className="tf-draft-panel" role="status">
              <p>Reprenez ce formulaire plus tard avec ce lien :</p>
              <div className="tf-draft-link-row">
                <input
                  type="text"
                  readOnly
                  value={draftInfo.url}
                  aria-label="Lien de reprise du brouillon"
                  onFocus={(event) => event.currentTarget.select()}
                />
                <button type="button" className="btn btn-primary" onClick={copyDraftLink}>
                  {draftCopied ? "Lien copié" : "Copier le lien"}
                </button>
              </div>
              {draftInfo.expiresAt && (
                <p className="tf-draft-hint">
                  Valable jusqu’au{" "}
                  {new Date(draftInfo.expiresAt).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })}
                  ; il ne donne accès qu’à ce formulaire.
                </p>
              )}
            </div>
          )}
        </div>
      )}
      {/* Écran d'envoi : « Vos données », anti-spam et ALTCHA, insérés hors de React. */}
      {mono && <div ref={submitSlot} className="tf-mono-submit" hidden={done || !monoView?.review} />}
      {!done && mono && monoView && (
        <div className="tf-mono-actions">
          {monoView.position > 1 && (
            <button type="button" className="btn btn-wizard-nav-previous" onClick={() => monoApi.current?.back()}>
              Retour
            </button>
          )}
          {monoView.review ? (
            <button type="button" className="btn btn-primary" onClick={() => monoApi.current?.send()} disabled={sending}>
              {sending ? "Envoi en cours…" : submitLabelOf(schema)}
            </button>
          ) : (
            <button type="button" className="btn btn-primary" onClick={() => monoApi.current?.next()}>
              Continuer
            </button>
          )}
        </div>
      )}
    </>
  );
}
