// Composant Formio « Signature » (widget hbox.signature, contrat ADR 0002) : signature au doigt
// ou à la souris sur un canvas (événements pointer), bouton Effacer, libellé et description
// accessibles. La valeur soumise est une image PNG en data URL (« data:image/png;base64,… »),
// vide si rien n'est signé.
//
// Aucun stockage (ni cookie ni stockage local), aucune requête tierce : l'image reste dans la
// soumission. La logique sans DOM (préfixe PNG, lecture de la valeur) est dans src/lib/signature-dessin.ts.
//
// Chargé côté navigateur uniquement, avec Formio.
//
// Note de style : ce composant réutilise les classes génériques de champs du widget carte
// (tf-carte-*), déjà présentes dans form.css, plutôt que d'ajouter un bloc CSS dédié : le
// périmètre de la tâche n'inclut pas form.css (fichier partagé).

import {
  SIGNATURE_EFFACER,
  SIGNATURE_INFORMATION,
  SIGNATURE_TYPE,
  SIGNATURE_ZONE_LABEL,
  parseSignatureValue,
} from "@/lib/signature-dessin";

type Flags = Record<string, unknown>;

// Surface de la classe Field de Formio utilisée ici (Formio ne publie pas de types précis).
type FieldInstance = {
  component: { key: string; label?: string } & Record<string, unknown>;
  id: string;
  dataValue: unknown;
  disabled: boolean;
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

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

const bouton = (className: string, text: string) => {
  const node = el("button", className, text);
  node.type = "button";
  return node;
};

// Événement pointeur allégé (ce que le composant lit).
type EvenementPointeur = { pointerId?: number; clientX: number; clientY: number };

// `type` : type Formio d'une version précise du widget (pinning.ts, ex. signatureDessin__1_0_0).
export function registerSignatureComponent(Components: FormioComponents, type: string = SIGNATURE_TYPE) {
  if (Components.components[type]) return;
  const Field = Components.components.field as FieldClass;

  class SignatureComponent extends Field {
    static schema(...extend: object[]) {
      return Field.schema({ type: SIGNATURE_TYPE, label: "Signature", key: "signature", input: true }, ...extend);
    }

    get defaultSchema() {
      return SignatureComponent.schema();
    }

    get emptyValue() {
      return "";
    }

    // État d'affichage, recréé à chaque rendu (Formio redessine l'étape à chaque navigation).
    declare private ui: ReturnType<SignatureComponent["buildUi"]> | undefined;

    render() {
      return super.render(`<div ref="tfSignature" class="tf-carte"></div>`);
    }

    attach(element: HTMLElement) {
      this.loadRefs(element, { tfSignature: "single" });
      const host = this.refs.tfSignature as HTMLElement | undefined;
      if (host) {
        this.ui = this.buildUi(host);
        this.redimensionner();
        this.showValue();
      }
      return super.attach(element);
    }

    detach() {
      this.ui = undefined;
      return super.detach();
    }

    setValue(value: unknown, flags: Flags = {}) {
      const changed = super.setValue(value, flags);
      this.showValue();
      return changed;
    }

    focus() {
      this.ui?.canevas.focus();
    }

    private buildUi(host: HTMLElement) {
      host.replaceChildren();

      // Zone de dessin : le canvas reprend la bordure, le fond et le « touch-action: none » du
      // viewport de carte (tf-carte-viewport), indispensable pour dessiner au doigt sans défilement.
      const canevas = el("canvas", "tf-carte-viewport");
      canevas.setAttribute("style", "display:block;width:100%;height:12rem;");
      canevas.setAttribute("aria-label", SIGNATURE_ZONE_LABEL);
      canevas.setAttribute("tabindex", "0");
      const effacer = bouton("tf-carte-choix", SIGNATURE_EFFACER);
      const information = el("p", "tf-carte-information", SIGNATURE_INFORMATION);
      host.append(canevas, effacer, information);

      this.addEventListener(canevas, "pointerdown", (event) => this.commencer(event as unknown as EvenementPointeur));
      this.addEventListener(canevas, "pointermove", (event) => this.dessiner(event as unknown as EvenementPointeur));
      this.addEventListener(canevas, "pointerup", () => this.terminer());
      this.addEventListener(canevas, "pointercancel", () => this.terminer());
      this.addEventListener(canevas, "pointerleave", () => this.terminer());
      this.addEventListener(effacer, "click", () => this.effacer());

      return { canevas, effacer, information, largeur: 0, hauteur: 0, dessine: false, trace: false };
    }

    // Dimensionne le canvas à sa taille affichée (1:1, sans mise à l'échelle) et pose le fond blanc.
    private redimensionner() {
      const ui = this.ui;
      if (!ui) return;
      const largeur = ui.canevas.clientWidth || 640;
      const hauteur = ui.canevas.clientHeight || 192;
      ui.canevas.width = largeur;
      ui.canevas.height = hauteur;
      ui.largeur = largeur;
      ui.hauteur = hauteur;
      this.nettoyer();
    }

    // Fond blanc : l'image exportée est un PNG sur fond blanc (une signature, pas un calque).
    private nettoyer() {
      const ui = this.ui;
      if (!ui) return;
      const contexte = this.contexte();
      if (!contexte) return;
      contexte.fillStyle = "#ffffff";
      contexte.fillRect(0, 0, ui.largeur, ui.hauteur);
    }

    private contexte(): CanvasRenderingContext2D | null {
      const ui = this.ui;
      if (!ui) return null;
      const contexte = ui.canevas.getContext("2d");
      if (!contexte) return null;
      contexte.lineWidth = 2.5;
      contexte.lineCap = "round";
      contexte.lineJoin = "round";
      contexte.strokeStyle = "#1a1a1a";
      return contexte;
    }

    private commencer(event: EvenementPointeur) {
      const ui = this.ui;
      if (!ui || this.disabled) return;
      // Zone dimensionnée pendant qu'elle était masquée (écran non courant du mode une question par
      // écran) : on la remet à sa taille affichée avant le premier trait.
      if (!ui.trace && ui.canevas.clientWidth > 0 && ui.canevas.clientWidth !== ui.largeur) this.redimensionner();
      const contexte = this.contexte();
      if (!contexte) return;
      const point = this.point(event);
      if (!point) return;
      ui.dessine = true;
      ui.canevas.setPointerCapture?.(event.pointerId ?? 0);
      contexte.beginPath();
      contexte.moveTo(point.x, point.y);
    }

    private dessiner(event: EvenementPointeur) {
      const ui = this.ui;
      if (!ui || !ui.dessine) return;
      const contexte = this.contexte();
      if (!contexte) return;
      const point = this.point(event);
      if (!point) return;
      contexte.lineTo(point.x, point.y);
      contexte.stroke();
      ui.trace = true;
    }

    // Fin du trait : la signature devient la valeur soumise (data URL PNG). Un simple appui sans
    // mouvement ne trace rien : la valeur reste alors vide.
    private terminer() {
      const ui = this.ui;
      if (!ui || !ui.dessine) return;
      ui.dessine = false;
      if (!ui.trace && !this.dataValue) return;
      this.updateValue(this.versPng(), { modified: true });
    }

    private versPng(): string {
      return this.ui!.canevas.toDataURL("image/png");
    }

    private point(event: EvenementPointeur): { x: number; y: number } | null {
      const ui = this.ui;
      if (!ui) return null;
      const rect = ui.canevas.getBoundingClientRect();
      // Coordonnées ramenées à la taille interne du canvas (identique à l'affichage, sauf signature
      // reprise sur une zone dimensionnée hors écran).
      const echelleX = rect.width ? ui.canevas.width / rect.width : 1;
      const echelleY = rect.height ? ui.canevas.height / rect.height : 1;
      return { x: (event.clientX - rect.left) * echelleX, y: (event.clientY - rect.top) * echelleY };
    }

    private effacer() {
      const ui = this.ui;
      if (!ui) return;
      this.nettoyer();
      ui.trace = false;
      this.updateValue("", { modified: true });
    }

    // Redessine une signature déjà présente (brouillon repris) ; ne touche pas au tracé en cours.
    private showValue() {
      const ui = this.ui;
      if (!ui) return;
      ui.effacer.disabled = this.disabled;
      const valeur = parseSignatureValue(this.dataValue);
      if (!valeur || ui.dessine || ui.trace) return;
      const image = new Image();
      image.onload = () => {
        if (this.ui !== ui || ui.trace) return;
        this.contexte()?.drawImage(image, 0, 0, ui.largeur, ui.hauteur);
        ui.trace = true;
      };
      image.src = valeur;
    }
  }

  Components.addComponent(type, SignatureComponent);
}
