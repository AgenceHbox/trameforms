// Composant Formio « Liste classable » (widget hbox.liste-classable, contrat ADR 0002) : le
// répondant ordonne une liste d'options (réglage déclaratif « options », une par ligne) avec des
// boutons Monter / Descendre accessibles au clavier. La valeur soumise est { ordre } où ordre
// joint les options par une barre verticale. L'ordre initial est celui des réglages.
//
// La logique sans DOM (lecture des options, sérialisation, vérification de permutation) est dans
// src/lib/liste-classable.ts, partagée avec la validation serveur (src/lib/validate.ts).
//
// Chargé côté navigateur uniquement, avec Formio.
//
// Note de style : ce composant réutilise le conteneur de liste de résultats
// (tf-etab-list) et les boutons du widget carte (tf-carte-choix) déjà présents dans form.css,
// plutôt que d'ajouter un bloc CSS dédié : le périmètre de la tâche n'inclut pas form.css.

import {
  LISTE_CLASSABLE_DESCENDRE,
  LISTE_CLASSABLE_INFORMATION,
  LISTE_CLASSABLE_MONTER,
  LISTE_CLASSABLE_TYPE,
  estPermutation,
  listeClassableOptions,
  parseListeClassableOrdre,
  serializeListeClassable,
} from "@/lib/liste-classable";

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

// `type` : type Formio d'une version précise du widget (pinning.ts, ex. listeClassable__1_0_0).
export function registerListeClassableComponent(Components: FormioComponents, type: string = LISTE_CLASSABLE_TYPE) {
  if (Components.components[type]) return;
  const Field = Components.components.field as FieldClass;

  class ListeClassableComponent extends Field {
    static schema(...extend: object[]) {
      return Field.schema({ type: LISTE_CLASSABLE_TYPE, label: "Liste classable", key: "listeClassable", input: true }, ...extend);
    }

    get defaultSchema() {
      return ListeClassableComponent.schema();
    }

    get emptyValue() {
      return null;
    }

    // État d'affichage, recréé à chaque rendu (Formio redessine l'étape à chaque navigation).
    declare private ui: ReturnType<ListeClassableComponent["buildUi"]> | undefined;
    // Ordre courant affiché (source de vérité pendant le tri).
    declare private ordre: string[];

    render() {
      return super.render(`<div ref="tfListeClassable" class="tf-carte"></div>`);
    }

    attach(element: HTMLElement) {
      this.loadRefs(element, { tfListeClassable: "single" });
      const host = this.refs.tfListeClassable as HTMLElement | undefined;
      if (host) {
        this.ui = this.buildUi(host);
        // Ordre initial = réglages, posé comme valeur si rien n'est déjà saisi (l'ordre compte,
        // même sans intervention du répondant).
        const options = listeClassableOptions(this.component);
        if (options.length > 0 && !parseListeClassableOrdre(this.dataValue)) {
          this.updateValue(serializeListeClassable(options), { modified: true });
        } else {
          this.showValue();
        }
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
      const ui = this.ui;
      if (!ui) return;
      (ui.liste.firstElementChild as HTMLElement | null)?.focus();
    }

    private buildUi(host: HTMLElement) {
      host.replaceChildren();
      const liste = el("ol", "tf-etab-list");
      liste.setAttribute("aria-label", "Options à classer");
      const information = el("p", "tf-carte-information", LISTE_CLASSABLE_INFORMATION);
      host.append(liste, information);
      this.ordre = listeClassableOptions(this.component);
      this.afficher();
      return { liste, information };
    }

    // Reconstruit la liste à partir de l'ordre courant ; le compteur de position de chaque ligne
    // est relu par les lecteurs d'écran, donc tenu à jour à chaque déplacement.
    private afficher() {
      const ui = this.ui;
      if (!ui) return;
      ui.liste.replaceChildren(...this.ordre.map((option, index) => this.item(option, index)));
    }

    private item(option: string, index: number) {
      const li = el("li", "tf-lc-item");
      li.setAttribute("style", "display:flex;align-items:center;gap:0.5rem;padding:0.5rem 0.75rem;");
      const position = el("span", "tf-carte-status", `Position ${index + 1} sur ${this.ordre.length}`);
      position.setAttribute("style", "flex:0 0 auto;");
      const nom = el("span", undefined, option);
      nom.setAttribute("style", "flex:1;min-width:0;overflow-wrap:anywhere;");
      const monter = bouton("tf-carte-choix", LISTE_CLASSABLE_MONTER);
      monter.setAttribute("aria-label", `Monter « ${option} »`);
      monter.setAttribute("style", "flex:0 0 auto;");
      monter.disabled = this.disabled || index === 0;
      const descendre = bouton("tf-carte-choix", LISTE_CLASSABLE_DESCENDRE);
      descendre.setAttribute("aria-label", `Descendre « ${option} »`);
      descendre.setAttribute("style", "flex:0 0 auto;");
      descendre.disabled = this.disabled || index === this.ordre.length - 1;
      this.addEventListener(monter, "click", () => this.deplacer(index, -1));
      this.addEventListener(descendre, "click", () => this.deplacer(index, 1));
      li.append(position, nom, monter, descendre);
      return li;
    }

    // Échange deux lignes adjacentes, puis pose la nouvelle valeur jointe.
    private deplacer(index: number, direction: -1 | 1) {
      const cible = index + direction;
      if (cible < 0 || cible >= this.ordre.length) return;
      [this.ordre[index], this.ordre[cible]] = [this.ordre[cible], this.ordre[index]];
      this.updateValue(serializeListeClassable(this.ordre), { modified: true });
      // La liste est reconstruite : redonner le focus au bouton déplacé (navigation clavier).
      const bouton = this.ui?.liste.children[cible]?.querySelectorAll("button")[direction === -1 ? 0 : 1];
      (bouton as HTMLElement | undefined)?.focus();
    }

    // Valeur courante → ordre affiché ; une valeur invalide retombe sur l'ordre des réglages.
    private showValue() {
      const ui = this.ui;
      if (!ui) return;
      const options = listeClassableOptions(this.component);
      const ordre = parseListeClassableOrdre(this.dataValue);
      this.ordre = ordre && estPermutation(ordre, options) ? ordre : options;
      this.afficher();
    }
  }

  Components.addComponent(type, ListeClassableComponent);
}
