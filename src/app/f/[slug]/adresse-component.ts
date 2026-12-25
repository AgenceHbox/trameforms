// Composant Formio « Adresse » (widget hbox.adresse, contrat ADR 0002) : saisie d'une adresse
// postale française, manuelle par défaut, avec autocomplétion optionnelle via la Base Adresse
// Nationale. La valeur { adresse, codePostal, ville, lat?, lng? } part dans la
// soumission.
//
// Deux modes exclusifs, le plus sobre d'abord (avis h-box.rgpd du 2026-12-07,
// docs/rgpd/widget-adresse-destinataires.md) :
//   - manuel (état INITIAL) : saisie de l'adresse, du code postal et de la ville, AUCUNE requête
//     tierce ;
//   - autocomplet : recherche d'adresse interrogeant le seul hôte autorisé
//     (SERVICES_ADRESSE, selon la version du widget), chargée seulement par le bouton d'activation, qui suit une
//     information visible nommant le destinataire. Choisir une suggestion remplit l'adresse, le
//     code postal et la ville (et les coordonnées si le réglage le demande).
// Aucun stockage (ni cookie ni stockage local), aucune géolocalisation du navigateur, jamais de
// script tiers. La logique sans DOM (réglages, formats, URLs, textes d'information) est dans
// src/lib/adresse.ts.
//
// Chargé côté navigateur uniquement, avec Formio.
//
// Note de style : ce composant réutilise les classes génériques de champs du widget carte
// (tf-carte-*) et de liste de résultats (tf-etab-list / tf-etab-item) déjà présentes
// dans form.css, plutôt que d'ajouter un bloc CSS dédié : le périmètre de la tâche n'inclut pas
// form.css (fichier partagé), et ces classes sont des styles de formulaire génériques.

import {
  ADRESSE_ACTIVATION_BOUTON,
  ADRESSE_AUCUN_RESULTAT,
  ADRESSE_POLITIQUE_LIBELLE,
  ADRESSE_RETOUR_MANUEL,
  ADRESSE_SERVICE_INDISPONIBLE,
  ADRESSE_TYPE,
  adresseInformation,
  adresseSettings,
  fromApiAdresse,
  parseAdresseValue,
  rechercheAdresseUrl,
  requeteAdresse,
  SERVICE_ADRESSE,
  serializeAdresseValue,
  type AdresseMode,
  type AdresseSettings,
  type AdresseValue,
  type ServiceAdresse,
  type SuggestionAdresse,
} from "@/lib/adresse";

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

// `type` : type Formio d'une version précise du widget (pinning.ts, ex. adresse__1_0_0) ; `service` : celui
// que cette version annonce au répondant.
export function registerAdresseComponent(Components: FormioComponents, type: string = ADRESSE_TYPE, service: ServiceAdresse = SERVICE_ADRESSE) {
  if (Components.components[type]) return;
  const Field = Components.components.field as FieldClass;

  class AdresseComponent extends Field {
    static schema(...extend: object[]) {
      return Field.schema({ type: ADRESSE_TYPE, label: "Adresse", key: "adresse", input: true }, ...extend);
    }

    get defaultSchema() {
      return AdresseComponent.schema();
    }

    get emptyValue() {
      return null;
    }

    // État d'affichage, recréé à chaque rendu (Formio redessine l'étape à chaque navigation).
    // `declare` : aucun initialiseur émis, Formio appelle déjà des méthodes dans son constructeur.
    declare private ui: ReturnType<AdresseComponent["buildUi"]> | undefined;
    declare private settings: AdresseSettings;
    declare private mode: AdresseMode;
    declare private searchTimer: ReturnType<typeof setTimeout> | undefined;
    declare private searchRequest: AbortController | undefined;

    render() {
      return super.render(`<div ref="tfAdresse" class="tf-carte"></div>`);
    }

    attach(element: HTMLElement) {
      this.loadRefs(element, { tfAdresse: "single" });
      const host = this.refs.tfAdresse as HTMLElement | undefined;
      if (host) {
        this.settings = adresseSettings(this.component);
        this.mode = "manuel";
        this.ui = this.buildUi(host);
        this.showValue();
      }
      return super.attach(element);
    }

    detach() {
      clearTimeout(this.searchTimer);
      this.searchRequest?.abort();
      this.searchRequest = undefined;
      this.ui = undefined;
      return super.detach();
    }

    setValue(value: unknown, flags: Flags = {}) {
      const changed = super.setValue(value, flags);
      this.showValue();
      return changed;
    }

    // Point d'arrivée du focus demandé par Formio (lien d'erreur) : la recherche si l'autocomplétion
    // est active, sinon le champ adresse.
    focus() {
      const ui = this.ui;
      if (!ui) return;
      (this.mode === "autocomplet" ? ui.recherche : ui.adresse).focus();
    }

    private buildUi(host: HTMLElement) {
      host.replaceChildren();

      // Saisie manuelle : trois champs, aucune requête tierce.
      const manuel = el("div", "tf-carte-adresse-ligne");
      const adresse = el("input", "tf-carte-input");
      adresse.type = "text";
      adresse.maxLength = 500;
      adresse.autocomplete = "off";
      const codePostal = el("input", "tf-carte-input");
      codePostal.type = "text";
      codePostal.inputMode = "numeric";
      codePostal.maxLength = 10;
      codePostal.autocomplete = "off";
      const ville = el("input", "tf-carte-input");
      ville.type = "text";
      ville.maxLength = 200;
      ville.autocomplete = "off";
      manuel.append(this.champ("Adresse", adresse), this.champ("Code postal", codePostal), this.champ("Ville", ville));

      // Activation : l'information PRÉCÈDE le bouton et est visible avant tout appel.
      const activation = el("div", "tf-carte-activation");
      const activationText = el("p", "tf-carte-information", service.activation);
      const activer = bouton("tf-carte-choix", ADRESSE_ACTIVATION_BOUTON);
      activation.append(activationText, this.lienPolitique(), activer);

      // Autocomplétion : recherche vers le seul hôte autorisé, résultats, retour au manuel.
      const autocomplet = el("div", "tf-carte");
      const recherche = el("input", "tf-carte-input");
      recherche.type = "search";
      recherche.autocomplete = "off";
      recherche.placeholder = "Rechercher une adresse (ex : 8 bd du Port Amiens)…";
      const status = el("p", "tf-carte-status");
      status.setAttribute("role", "status");
      status.setAttribute("aria-live", "polite");
      const resultats = el("ul", "tf-etab-list");
      resultats.setAttribute("aria-label", "Adresses trouvées");
      const retour = bouton("tf-carte-retirer", ADRESSE_RETOUR_MANUEL);
      autocomplet.append(this.champ("Recherche d'adresse", recherche), status, resultats, retour);
      autocomplet.hidden = true;

      const information = el("p", "tf-carte-information", adresseInformation("manuel"));

      host.append(manuel, activation, autocomplet, information);

      this.addEventListener(activer, "click", () => this.setMode("autocomplet"));
      this.addEventListener(retour, "click", () => this.setMode("manuel"));
      this.addEventListener(recherche, "input", () => {
        clearTimeout(this.searchTimer);
        this.searchTimer = setTimeout(() => this.rechercher(), 300);
      });

      this.addEventListener(adresse, "input", () => this.onManuel());
      this.addEventListener(codePostal, "input", () => this.onManuel());
      this.addEventListener(ville, "input", () => this.onManuel());

      return {
        manuel,
        adresse,
        codePostal,
        ville,
        activation,
        activer,
        autocomplet,
        recherche,
        status,
        resultats,
        retour,
        information,
      };
    }

    // Champ et son libellé (le libellé enveloppe le champ : nom accessible sans identifiant).
    private champ(label: string, input: HTMLInputElement) {
      const enveloppe = el("label", "tf-carte-champ");
      enveloppe.append(el("span", "tf-carte-champ-label", label), input);
      return enveloppe;
    }

    // Lien vers la politique de confidentialité du site qui publie le formulaire (s'il est renseigné).
    private lienPolitique() {
      const lien = el("a", "tf-carte-politique", ADRESSE_POLITIQUE_LIBELLE);
      lien.href = this.settings.politiqueConfidentialiteUrl;
      lien.target = "_blank";
      lien.rel = "noopener noreferrer";
      lien.hidden = !this.settings.politiqueConfidentialiteUrl;
      return lien;
    }

    // Bascule de mode. Retour au manuel = plus aucune requête vers le service : recherche en
    // cours annulée, suggestions retirées. La valeur déjà choisie n'est pas perdue.
    private setMode(mode: AdresseMode) {
      const ui = this.ui;
      if (!ui) return;
      this.mode = mode;
      const actif = mode === "autocomplet";
      ui.activation.hidden = actif;
      ui.autocomplet.hidden = !actif;
      ui.information.textContent = adresseInformation(mode, service);
      this.setStatus("");
      if (!actif) {
        this.searchRequest?.abort();
        this.searchRequest = undefined;
        ui.resultats.replaceChildren();
      }
      this.syncDisabled();
    }

    // Valeur courante → champs (sauf celui en cours de frappe) ; verrouillage.
    private showValue() {
      const ui = this.ui;
      if (!ui) return;
      const value = parseAdresseValue(this.dataValue);
      if (document.activeElement !== ui.adresse) ui.adresse.value = value?.adresse ?? "";
      if (document.activeElement !== ui.codePostal) ui.codePostal.value = value?.codePostal ?? "";
      if (document.activeElement !== ui.ville) ui.ville.value = value?.ville ?? "";
      this.syncDisabled();
    }

    private syncDisabled() {
      const ui = this.ui!;
      ui.adresse.disabled = this.disabled;
      ui.codePostal.disabled = this.disabled;
      ui.ville.disabled = this.disabled;
      ui.recherche.disabled = this.disabled;
      ui.activer.disabled = this.disabled;
      ui.retour.disabled = this.disabled;
    }

    // Saisie manuelle : la valeur est posée dès qu'un champ est rempli, retirée quand tout est vide.
    // Les coordonnées ne sont jamais posées par la saisie manuelle (elles viennent de l'autocomplétion).
    private onManuel() {
      const ui = this.ui!;
      const adresse = ui.adresse.value.trim();
      const codePostal = ui.codePostal.value.trim();
      const ville = ui.ville.value.trim();
      if (adresse === "" && codePostal === "" && ville === "") {
        this.poser(null);
        return;
      }
      this.poser(serializeAdresseValue({ adresse, codePostal, ville }, false));
    }

    // Recherche d'adresse : une requête à la fois, vers le seul hôte autorisé, espacée d'un debounce
    // (300 ms). La réponse d'une requête périmée (retour au manuel ou recherche plus récente) est ignorée.
    private rechercher() {
      const ui = this.ui!;
      if (this.mode !== "autocomplet") return;
      this.searchRequest?.abort();
      const query = requeteAdresse(ui.recherche.value);
      if (query === "") {
        ui.resultats.replaceChildren();
        this.setStatus("");
        return;
      }
      const request = (this.searchRequest = new AbortController());
      this.setStatus("Recherche en cours…");
      fetch(rechercheAdresseUrl(query, service), { signal: request.signal, referrerPolicy: "origin" })
        .then((response) => {
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          return response.json() as Promise<{ features?: Record<string, unknown>[] }>;
        })
        .then((data) => {
          if (this.searchRequest !== request || this.mode !== "autocomplet") return;
          const suggestions = (data.features ?? [])
            .map(fromApiAdresse)
            .filter((suggestion): suggestion is SuggestionAdresse => suggestion !== null);
          ui.resultats.replaceChildren(...suggestions.map((suggestion) => this.resultItem(suggestion)));
          this.setStatus(suggestions.length === 0 ? ADRESSE_AUCUN_RESULTAT : "");
        })
        .catch(() => {
          if (this.searchRequest !== request || this.mode !== "autocomplet") return;
          if (request.signal.aborted) return;
          ui.resultats.replaceChildren();
          this.setStatus(ADRESSE_SERVICE_INDISPONIBLE, true);
        });
    }

    private resultItem(suggestion: SuggestionAdresse) {
      const item = el("li");
      const button = el("button", "tf-etab-item");
      button.type = "button";
      button.append(el("span", "tf-etab-item-name", suggestion.label));
      this.addEventListener(button, "click", () => this.choisir(suggestion));
      item.append(button);
      return item;
    }

    // Choix d'une suggestion : remplit adresse, code postal, ville (et coordonnées selon le réglage),
    // puis ramène le focus sur la recherche (vidée), prête pour une nouvelle saisie.
    private choisir(suggestion: SuggestionAdresse) {
      const ui = this.ui!;
      const value: AdresseValue = {
        adresse: suggestion.adresse,
        codePostal: suggestion.codePostal,
        ville: suggestion.ville,
      };
      if (this.settings.inclureCoordonnees && typeof suggestion.lat === "number" && typeof suggestion.lng === "number") {
        value.lat = suggestion.lat;
        value.lng = suggestion.lng;
      }
      this.updateValue(serializeAdresseValue(value, this.settings.inclureCoordonnees), { modified: true });
      this.showValue();
      ui.resultats.replaceChildren();
      ui.recherche.value = "";
      this.setStatus("Adresse sélectionnée.");
      this.focus();
    }

    private poser(value: AdresseValue | null) {
      this.updateValue(value, { modified: true });
      this.showValue();
    }

    private setStatus(message: string, erreur = false) {
      const ui = this.ui;
      if (!ui) return;
      ui.status.textContent = message;
      ui.status.classList.toggle("tf-carte-error", erreur);
    }
  }

  Components.addComponent(type, AdresseComponent);
}
