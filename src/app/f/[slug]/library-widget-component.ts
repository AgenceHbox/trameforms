// Composant Formio commun à tous les widgets de bibliothèque (ADR 0003) : il affiche le cadre isolé
// décrit par le serveur (`trameformsFrame`, posé par schemaForRender) et échange avec lui par
// `postMessage` (src/lib/widgets/frame-protocol.ts). Le code du widget ne s'exécute jamais ici.
//
// Dans l'éditeur de l'administration, le schéma ne porte pas de cadre : l'éditeur le fournit par l'option
// Formio `trameformsWidgetFrame` (FormBuilder.tsx). Sur le canevas, le cadre n'est qu'une image du widget :
// ni clic, ni focus, ni valeur.
//
// Ce que le cadre envoie n'est jamais cru : émetteur vérifié par `event.source`, forme et taille
// contrôlées, valeur comparée au schéma déclaré pour prévenir le répondant. Le serveur refait seul
// foi à la réception (src/lib/validate.ts).
//
// Chargé côté navigateur uniquement, avec Formio.

import { parseWidgetMessage, type HostMessage } from "@/lib/widgets/frame-protocol";
import { isFrameSrcAllowed, LIBRARY_WIDGET_TYPE, WIDGET_FRAME_KEY, WIDGET_SANDBOX, type WidgetFrameProps } from "@/lib/widgets/library";
import { WIDGET_FIELD_MESSAGES } from "@/lib/widgets/library-messages";
import { checkWidgetValue } from "@/lib/widgets/value-schema";

type Flags = Record<string, unknown>;

// Surface de la classe Field de Formio utilisée ici (Formio ne publie pas de types précis).
type FieldInstance = {
  component: { key: string; label?: string; validate?: { required?: boolean } } & Record<string, unknown>;
  dataValue: unknown;
  disabled: boolean;
  options: Record<string, unknown>;
  builderMode: boolean;
  refs: Record<string, unknown>;
  loadRefs: (element: HTMLElement, refs: Record<string, string>) => void;
  addEventListener: (target: EventTarget, type: string, handler: (event: Event) => void) => void;
  updateValue: (value: unknown, flags?: Flags) => boolean;
  render(content?: string): string;
  attach(element: HTMLElement): unknown;
  detach(): unknown;
  setValue(value: unknown, flags?: Flags): boolean;
};
type FieldClass = (new (...args: unknown[]) => FieldInstance) & {
  schema: (...extend: object[]) => object;
};
type FormioComponents = {
  components: Record<string, unknown>;
  addComponent: (name: string, component: unknown) => void;
};

// Délai laissé au widget pour rendre sa valeur finale ; au-delà, la dernière valeur reçue est gardée.
export const SUBMIT_REPLY_TIMEOUT_MS = 2_500;
const SLOW_LOADING_MS = 15_000;

const isEmpty = (value: unknown) => value === null || value === undefined || value === "";
const fingerprint = (value: unknown) => JSON.stringify(value ?? null);

// Widgets hébergés ailleurs que le répondant a demandé à voir : gardé le temps de la page seulement, pour
// qu'un retour en arrière (Formio redessine l'étape) n'oblige pas à redemander.
const acceptedHosted = new Set<string>();

// Option Formio par laquelle l'éditeur décrit le cadre d'un composant du brouillon.
export const EDITOR_FRAME_OPTION = "trameformsWidgetFrame";
export type EditorFrameOption = (component: Record<string, unknown>) => WidgetFrameProps | null;

function frameProps(component: Record<string, unknown>, options: Record<string, unknown>): WidgetFrameProps | null {
  const fromEditor = options[EDITOR_FRAME_OPTION] as EditorFrameOption | undefined;
  const props = fromEditor ? fromEditor(component) : (component[WIDGET_FRAME_KEY] as WidgetFrameProps | undefined);
  return props && isFrameSrcAllowed(props.src) ? props : null;
}

const paragraph = (className: string, text = "") => {
  const node = document.createElement("p");
  node.className = className;
  node.textContent = text;
  return node;
};

export function registerLibraryWidgetComponent(Components: FormioComponents, type: string = LIBRARY_WIDGET_TYPE) {
  if (Components.components[type]) return;
  const Field = Components.components.field as FieldClass;

  class LibraryWidgetComponent extends Field {
    static schema(...extend: object[]) {
      return Field.schema({ type: LIBRARY_WIDGET_TYPE, label: "Widget", key: "widget", input: true }, ...extend);
    }

    get defaultSchema() {
      return LibraryWidgetComponent.schema();
    }

    get emptyValue() {
      return null;
    }

    // État d'affichage, recréé à chaque rendu (Formio redessine l'étape à chaque navigation) : le cadre
    // est rechargé et reçoit de nouveau la valeur courante.
    declare private frame: { iframe: HTMLIFrameElement; props: WidgetFrameProps; status: HTMLElement; started: boolean; known: string } | undefined;
    declare private pending: { promise: Promise<void>; draft: boolean; resolve: () => void } | undefined;
    declare private slowTimer: ReturnType<typeof setTimeout> | undefined;
    declare private offered: { panel: HTMLElement; button: HTMLButtonElement; props: WidgetFrameProps } | undefined;

    render() {
      return super.render(`<div ref="tfWidget" class="tf-widget"></div>`);
    }

    attach(element: HTMLElement) {
      this.loadRefs(element, { tfWidget: "single" });
      const host = this.refs.tfWidget as HTMLElement | undefined;
      if (host) this.mount(host);
      return super.attach(element);
    }

    detach() {
      clearTimeout(this.slowTimer);
      this.frame = undefined;
      this.offered = undefined;
      this.settle();
      return super.detach();
    }

    setValue(value: unknown, flags: Flags = {}) {
      const changed = super.setValue(value, flags);
      this.describeOffer();
      // Valeur posée par le formulaire (brouillon repris, préremplissage) : le widget en est informé,
      // sans lui renvoyer celle qu'il vient d'envoyer.
      if (this.frame?.started && fingerprint(this.dataValue) !== this.frame.known) {
        this.frame.known = fingerprint(this.dataValue);
        this.showStatus();
        this.post({ trameforms: 1, type: "update", value: this.dataValue ?? null, readOnly: this.disabled });
      }
      return changed;
    }

    focus() {
      (this.frame?.iframe ?? this.offered?.button)?.focus();
    }

    // Demande au widget sa valeur finale. Null : rien à attendre (cadre absent, pas démarré ou statique).
    // `draft` : enregistrement d'un brouillon, une réponse encore incomplète est gardée.
    requestValue(draft = false): Promise<void> | null {
      if (!this.frame?.started || this.frame.props.valueSchema === null || this.disabled) return null;
      if (!this.pending) {
        let resolve = () => {};
        const promise = new Promise<void>((done) => {
          resolve = done;
        });
        const timer = setTimeout(() => this.settle(), SUBMIT_REPLY_TIMEOUT_MS);
        this.pending = {
          promise,
          draft,
          resolve: () => {
            clearTimeout(timer);
            resolve();
          },
        };
        this.post({ trameforms: 1, type: "submit" });
      }
      return this.pending.promise;
    }

    // Appelé par Formio avant la validation de l'envoi.
    beforeSubmit() {
      return this.requestValue() ?? Promise.resolve();
    }

    private settle() {
      this.pending?.resolve();
      this.pending = undefined;
    }

    private mount(host: HTMLElement) {
      const props = frameProps(this.component, this.options);
      if (!props) {
        host.replaceChildren(paragraph("tf-widget-status", WIDGET_FIELD_MESSAGES.unavailable));
        return;
      }
      // Page hébergée ailleurs : l'ouvrir donne déjà l'adresse IP du répondant à l'hébergeur. L'éditeur,
      // qui n'en montre qu'une image, ne la contacte jamais.
      const hosted = !props.src.startsWith("/");
      if (hosted && (this.builderMode || !acceptedHosted.has(this.hostedId(props)))) this.offer(host, props);
      else this.open(host, props);
    }

    private hostedId(props: WidgetFrameProps) {
      return `${this.component.key} ${props.src}`;
    }

    // Information et bouton, à la place du cadre. Une réponse déjà donnée (brouillon repris) est gardée.
    private offer(host: HTMLElement, props: WidgetFrameProps) {
      const panel = document.createElement("div");
      panel.className = "tf-widget-offer";
      const button = document.createElement("button");
      button.type = "button";
      button.className = "btn btn-secondary";
      button.textContent = WIDGET_FIELD_MESSAGES.hostedLoad;
      button.inert = this.builderMode;
      this.addEventListener(button, "click", () => {
        acceptedHosted.add(this.hostedId(props));
        this.offered = undefined;
        this.open(host, props);
        this.focus();
      });
      this.offered = { panel, button, props };
      this.describeOffer();
      host.replaceChildren(panel);
    }

    private describeOffer() {
      if (!this.offered) return;
      const { panel, button, props } = this.offered;
      panel.replaceChildren(
        paragraph("", WIDGET_FIELD_MESSAGES.hostedNotice),
        ...(props.hosts.length > 0 ? [paragraph("tf-widget-note", WIDGET_FIELD_MESSAGES.hosted(props.hosts))] : []),
        ...(isEmpty(this.dataValue) ? [] : [paragraph("", WIDGET_FIELD_MESSAGES.hostedAnswered)]),
        button,
      );
    }

    private open(host: HTMLElement, props: WidgetFrameProps) {
      const iframe = document.createElement("iframe");
      iframe.className = "tf-widget-frame";
      iframe.title = this.component.label || "Widget";
      // Avant `src` : le cadre ne se charge jamais sans son bac à sable.
      iframe.setAttribute("sandbox", WIDGET_SANDBOX);
      iframe.referrerPolicy = "no-referrer";
      iframe.style.height = `${props.height}px`;
      iframe.inert = this.builderMode;
      const status = paragraph("tf-widget-status");
      status.setAttribute("role", "status");
      this.frame = { iframe, props, status, started: false, known: fingerprint(this.dataValue) };
      // Écoute avant le chargement : le premier message ne peut pas être manqué.
      this.addEventListener(window, "message", (event) => this.receive(event as MessageEvent));
      iframe.src = props.src;
      host.replaceChildren(iframe, ...(props.hosts.length > 0 ? [paragraph("tf-widget-note", WIDGET_FIELD_MESSAGES.hosted(props.hosts))] : []), status);
      this.showStatus();
      // Une page statique hébergée ailleurs peut ne jamais se signaler : pas d'alerte dans ce cas.
      if (props.valueSchema !== null || props.src.startsWith("/")) {
        this.slowTimer = setTimeout(() => {
          if (this.frame && !this.frame.started) this.frame.status.textContent = WIDGET_FIELD_MESSAGES.slow;
        }, SLOW_LOADING_MS);
      }
    }

    // Origine « * » : celle d'un cadre isolé est opaque et ne peut pas être nommée. Le destinataire est
    // la fenêtre du cadre lui-même, et le message ne porte que ce que ce widget a le droit de lire.
    private post(message: HostMessage) {
      this.frame?.iframe.contentWindow?.postMessage(message, "*");
    }

    private receive(event: MessageEvent) {
      const frame = this.frame;
      if (!frame || !event.source || event.source !== frame.iframe.contentWindow) return;
      const message = parseWidgetMessage(event.data);
      if (!message) return;
      switch (message.type) {
        case "ready":
          frame.started = true;
          clearTimeout(this.slowTimer);
          this.showStatus();
          this.post({
            trameforms: 1,
            type: "init",
            settings: frame.props.settings,
            value: this.dataValue ?? null,
            label: this.component.label ?? "",
            readOnly: this.disabled,
            required: this.component.validate?.required === true,
            locale: "fr",
          });
          return;
        case "height":
          frame.iframe.style.height = `${message.height}px`;
          return;
        case "value":
          this.accept(message.value);
          return;
        case "submit":
          // Le widget juge sa réponse incomplète : un champ obligatoire est alors traité comme vide, et
          // la règle « obligatoire » de Formio affiche son message habituel.
          this.accept(!message.valid && this.component.validate?.required && !this.pending?.draft ? null : message.value);
          this.settle();
      }
    }

    private accept(value: unknown) {
      const frame = this.frame;
      if (!frame || frame.props.valueSchema === null || this.disabled || this.builderMode) return;
      frame.known = fingerprint(isEmpty(value) ? null : value);
      // `resetValue` : sans lui, Formio remplace null par la valeur courante.
      if (isEmpty(value)) this.updateValue(null, { modified: true, resetValue: true });
      else this.updateValue(value, { modified: true });
      this.showStatus();
    }

    // Prévient d'une valeur que le serveur refusera ; elle n'est pas corrigée en silence.
    private showStatus() {
      const frame = this.frame;
      if (!frame) return;
      const { valueSchema } = frame.props;
      const invalid = valueSchema !== null && !isEmpty(this.dataValue) && checkWidgetValue(valueSchema, this.dataValue).errors.length > 0;
      const text = invalid ? WIDGET_FIELD_MESSAGES.invalid : "";
      if (frame.status.textContent !== text) frame.status.textContent = text;
    }
  }

  Components.addComponent(type, LibraryWidgetComponent);
}

type MaybeWidget = { requestValue?: (draft?: boolean) => Promise<void> | null };
type Root = MaybeWidget & { everyComponent?: (visit: (component: MaybeWidget) => void) => void };

// Valeur finale des widgets affichés sous ces composants, à demander avant de valider une étape ou
// d'enregistrer un brouillon. Null s'il n'y a rien à attendre : l'appelant reste alors synchrone.
export function collectWidgetValues(roots: unknown[], draft = false): Promise<unknown> | null {
  const waits: Promise<void>[] = [];
  const visit = (component: MaybeWidget) => {
    const wait = component.requestValue?.(draft);
    if (wait) waits.push(wait);
  };
  for (const root of roots as Root[]) {
    visit(root);
    root.everyComponent?.(visit);
  }
  return waits.length > 0 ? Promise.all(waits) : null;
}
