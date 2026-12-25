// Paquet d'exemple « exemple.note » (docs/widgets/importer-un-paquet.md) : note de 1 à 5 en
// boutons. Le HTML du widget est construit en DOM (createElement, textContent), jamais injecté
// depuis une chaîne fournie à l'exécution ; aucune requête, aucun stockage.

type Flags = Record<string, unknown>;

type FieldInstance = {
  component: { key: string; label?: string } & Record<string, unknown>;
  dataValue: unknown;
  disabled: boolean;
  refs: Record<string, unknown>;
  loadRefs: (element: HTMLElement, refs: Record<string, string>) => void;
  addEventListener: (target: EventTarget, type: string, handler: (event: Event) => void) => void;
  updateValue: (value: unknown, flags?: Flags) => boolean;
  render(content?: string): string;
  attach(element: HTMLElement): unknown;
  setValue(value: unknown, flags?: Flags): boolean;
};
type FieldClass = (new (...args: unknown[]) => FieldInstance) & { schema: (...extend: object[]) => object };
type FormioComponents = { components: Record<string, unknown>; addComponent: (name: string, component: unknown) => void };

const NOTES = ["1", "2", "3", "4", "5"];

export function registerNoteComponent(Components: FormioComponents, type: string = "note") {
  if (Components.components[type]) return;
  const Field = Components.components.field as FieldClass;

  class NoteComponent extends Field {
    static schema(...extend: object[]) {
      return Field.schema({ type: "note", label: "Note", key: "note", input: true }, ...extend);
    }

    get defaultSchema() {
      return NoteComponent.schema();
    }

    get emptyValue() {
      return "";
    }

    declare private boutons: HTMLButtonElement[] | undefined;

    render() {
      return super.render(`<div ref="tfNote" role="group"></div>`);
    }

    attach(element: HTMLElement) {
      this.loadRefs(element, { tfNote: "single" });
      const host = this.refs.tfNote as HTMLElement | undefined;
      if (host) {
        host.replaceChildren();
        host.setAttribute("aria-label", this.component.label ?? "Note");
        this.boutons = NOTES.map((note) => {
          const bouton = document.createElement("button");
          bouton.type = "button";
          bouton.className = "btn btn-outline-secondary me-1";
          bouton.textContent = note;
          this.addEventListener(bouton, "click", () => {
            this.updateValue(note, { modified: true });
            this.afficher();
          });
          return bouton;
        });
        const max = document.createElement("span");
        max.className = "ms-2";
        max.textContent = typeof this.component.libelleMax === "string" ? `5 = ${this.component.libelleMax}` : "";
        host.append(...this.boutons, max);
        this.afficher();
      }
      return super.attach(element);
    }

    setValue(value: unknown, flags: Flags = {}) {
      const changed = super.setValue(value, flags);
      this.afficher();
      return changed;
    }

    private afficher() {
      for (const bouton of this.boutons ?? []) {
        bouton.setAttribute("aria-pressed", String(bouton.textContent === this.dataValue));
        bouton.disabled = this.disabled;
      }
    }
  }

  Components.addComponent(type, NoteComponent);
}
