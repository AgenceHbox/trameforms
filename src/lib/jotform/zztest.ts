// Réponses fictives ZZTEST pour recetter un formulaire repris de Jotform : une valeur valide pour
// chaque champ porteur d'une clé Jotform. Sert aux tests et aux recettes locales, jamais à l'app.

import { serializeListeClassable, listeClassableOptions, LISTE_CLASSABLE_TYPE } from "../liste-classable";
import { jotformComponents, type FormioComponent, type FormioSchema } from "./import";

type Option = { label: string; value: string };

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

const optionsOf = (component: FormioComponent): Option[] =>
  ((component.values ?? (component.data as { values?: unknown } | undefined)?.values) as Option[] | undefined) ?? [];

export function zztestValue(component: FormioComponent): unknown {
  const props = (component.properties ?? {}) as { intlPhone?: string };
  if (props.intlPhone) return "+33600000000";
  switch (component.type) {
    case "email":
      return "zztest@example.org";
    case "url":
      return "https://example.org/zztest-video";
    case "number":
      return 12;
    case "phoneNumber":
      return "06 00 00 00 00";
    case "day":
      return "15/03/2010";
    case "checkbox":
      return true;
    case "select":
    case "radio":
      return optionsOf(component)[0]?.value ?? "";
    case "selectboxes":
      return Object.fromEntries(optionsOf(component).map((option, index) => [option.value, index === 0]));
    case "survey":
      return Object.fromEntries(
        (component.questions as Option[]).map((question) => [question.value, (component.values as Option[])[0].value]),
      );
    case "container":
      return Object.fromEntries((component.components ?? []).map((child) => [child.key, `Zztest ${child.key}`]));
    case "datagrid":
      return [Object.fromEntries((component.components ?? []).map((child) => [child.key, zztestValue(child)]))];
    case "file":
      return [{ storage: "url", name: "zztest.pdf", originalName: "zztest.pdf", size: 10, type: "application/pdf", url: "https://example.org/zztest.pdf" }];
    case "signature":
      return PNG;
    case LISTE_CLASSABLE_TYPE:
      return serializeListeClassable([...listeClassableOptions(component)].reverse());
    default:
      return `ZZTEST ${component.key}`;
  }
}

export function zztestAnswers(schema: FormioSchema): Record<string, unknown> {
  return Object.fromEntries(jotformComponents(schema).map((component) => [component.key, zztestValue(component)]));
}
