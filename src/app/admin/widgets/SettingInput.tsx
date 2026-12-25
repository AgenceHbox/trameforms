"use client";

// Champ de saisie d'un paramètre de widget, selon son type. La valeur est gardée en texte ; `settingValue`
// (editor-model.ts) la convertit.

import type { WidgetSettingType } from "@/lib/widgets/manifest";
import type { ControlProps } from "./editor-fields";
import { T } from "./messages";

export default function SettingInput({
  control,
  type,
  options,
  value,
  onChange,
  needed = false,
}: {
  control: ControlProps & { "aria-label"?: string };
  type: WidgetSettingType;
  options: string[];
  value: string;
  onChange: (value: string) => void;
  // Une valeur est attendue : « Aucune » n'est pas proposé, sauf si c'est ce qui est enregistré.
  needed?: boolean;
}) {
  if (type === "boolean" || type === "select") {
    const choices = type === "boolean" ? [["true", T.yes], ["false", T.no]] : options.map((option) => [option, option]);
    // Valeur absente de la liste : montrée comme telle, jamais remplacée en silence par le premier choix.
    const known = choices.some(([choice]) => choice === value);
    return (
      <select {...control} className="tf-input" value={value} onChange={(event) => onChange(event.target.value)}>
        {(!needed || value === "") && <option value="">{T.settingNoDefault}</option>}
        {!known && value !== "" && <option value={value}>{value}</option>}
        {choices.map(([choice, label]) => (
          <option key={choice} value={choice}>
            {label}
          </option>
        ))}
      </select>
    );
  }
  if (type === "text") return <textarea {...control} className="tf-input" rows={3} value={value} onChange={(event) => onChange(event.target.value)} />;
  return (
    <input
      {...control}
      className={type === "color" ? "tf-input tf-we-color" : "tf-input"}
      type={type === "color" ? "color" : "text"}
      inputMode={type === "number" ? "decimal" : undefined}
      autoComplete="off"
      value={type === "color" ? value || "#000000" : value}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}
