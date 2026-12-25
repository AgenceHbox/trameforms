"use client";

// Champs communs aux panneaux de l'éditeur de widgets : étiquette, aide et erreur reliées au champ.

import { createContext, useContext, type ReactNode } from "react";
import type { Problem } from "./editor-model";

// Erreurs à montrer, par identifiant de champ. Vide tant que l'auteur n'a pas essayé d'enregistrer.
const ProblemsContext = createContext<Problem[]>([]);
export const ProblemsProvider = ProblemsContext.Provider;

export function useProblem(field: string): string | undefined {
  return useContext(ProblemsContext).find((problem) => problem.field === field)?.message;
}

export type ControlProps = { id: string; "aria-describedby"?: string; "aria-invalid"?: true };

export function Field({ id, label, help, children }: { id: string; label: ReactNode; help?: ReactNode; children: (props: ControlProps) => ReactNode }) {
  const error = useProblem(id);
  const describedBy = [help ? `${id}-help` : "", error ? `${id}-error` : ""].filter(Boolean).join(" ");
  return (
    <div className="tf-field">
      <label htmlFor={id}>{label}</label>
      {children({ id, "aria-describedby": describedBy || undefined, "aria-invalid": error ? true : undefined })}
      {error && (
        <p className="tf-field-error" id={`${id}-error`}>
          {error}
        </p>
      )}
      {help && (
        <p className="tf-help" id={`${id}-help`}>
          {help}
        </p>
      )}
    </div>
  );
}

type TextProps = {
  id: string;
  label: ReactNode;
  help?: ReactNode;
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  maxLength?: number;
  inputMode?: "numeric" | "decimal" | "url";
  placeholder?: string;
  code?: boolean;
  readOnly?: boolean;
};

export function TextField({ id, label, help, value, onChange, code, ...rest }: TextProps) {
  return (
    <Field id={id} label={label} help={help}>
      {(control) => (
        <input
          {...control}
          {...rest}
          className={code ? "tf-input tf-we-code" : "tf-input"}
          type="text"
          autoComplete="off"
          spellCheck={code ? false : undefined}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </Field>
  );
}

export function TextArea({ id, label, help, value, onChange, code, rows, readOnly }: Omit<TextProps, "maxLength" | "inputMode" | "onBlur"> & { rows: number }) {
  return (
    <Field id={id} label={label} help={help}>
      {(control) => (
        <textarea
          {...control}
          className={code ? "tf-input tf-we-code" : "tf-input"}
          rows={rows}
          readOnly={readOnly}
          autoCapitalize={code ? "off" : undefined}
          spellCheck={code ? false : undefined}
          wrap={code ? "off" : undefined}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </Field>
  );
}

export function SelectField({
  id,
  label,
  help,
  value,
  onChange,
  options,
}: Pick<TextProps, "id" | "label" | "help" | "value" | "onChange"> & { options: { value: string; label: string }[] }) {
  return (
    <Field id={id} label={label} help={help}>
      {(control) => (
        <select {...control} className="tf-input" value={value} onChange={(event) => onChange(event.target.value)}>
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

export function CheckField({ id, label, help, checked, onChange }: { id: string; label: string; help?: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <div className="tf-we-check">
      <input id={id} type="checkbox" checked={checked} aria-describedby={help ? `${id}-help` : undefined} onChange={(event) => onChange(event.target.checked)} />
      <label htmlFor={id}>{label}</label>
      {help && (
        <p className="tf-help" id={`${id}-help`}>
          {help}
        </p>
      )}
    </div>
  );
}

// Choix exclusif présenté en cartes : de vrais boutons radio, donc les flèches du clavier.
export function RadioCards<Value extends string>({
  legend,
  name,
  value,
  onChange,
  options,
}: {
  legend: string;
  name: string;
  value: Value;
  onChange: (value: Value) => void;
  options: { value: Value; label: string; help?: string }[];
}) {
  return (
    <fieldset className="tf-we-group">
      <legend>{legend}</legend>
      <div className="tf-we-cards">
        {options.map((option) => (
          <label key={option.value} className="tf-we-card">
            <input type="radio" name={name} value={option.value} checked={value === option.value} onChange={() => onChange(option.value)} />
            <span>
              <strong>{option.label}</strong>
              {option.help && <span className="tf-help">{option.help}</span>}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
