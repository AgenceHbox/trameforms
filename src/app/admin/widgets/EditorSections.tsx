"use client";

// Panneaux de l'éditeur de widgets : présentation, contenu, réponse, comportement dans le formulaire et
// sites contactés. Les paramètres ont le leur (EditorSettings.tsx).

import { useRef, useState, useSyncExternalStore } from "react";
import { Plus, Trash2 } from "lucide-react";
import { WidgetIcon } from "@/components/widget-icon";
import { WIDGET_ICONS } from "@/lib/widgets/icons";
import { hostedWidgetUrl, WIDGET_CATEGORIES } from "@/lib/widgets/library";
import { WIDGET_CATEGORY_LABELS } from "@/lib/widgets/library-messages";
import { CheckField, Field, RadioCards, SelectField, TextArea, TextField, useProblem } from "./editor-fields";
import { MAX_SOURCE_BYTES, newField, sourceBytes, widgetKeyFromName, type EditorState, type FieldForm, type FieldKind, type ValueForm, type ValueKind } from "./editor-model";
import { FIELD_KIND_LABELS, ICON_LABELS, T, VALUE_KIND_LABELS } from "./messages";
import { screenshotFrom } from "./screenshot";

export type Change = (patch: Partial<EditorState>) => void;
type SectionProps = { state: EditorState; change: Change; readOnly: boolean };

export function PresentationSection({ state, change, readOnly, isNew }: SectionProps & { isNew: boolean }) {
  // L'identifiant suit le nom tant qu'il n'a pas été écrit à la main.
  const [keyEdited, setKeyEdited] = useState(!isNew);
  const [imageError, setImageError] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const moreProblem = [useProblem("description"), useProblem("demoUrl"), useProblem("videoUrl")].some(Boolean);

  return (
    <fieldset className="tf-card-admin tf-we-section" disabled={readOnly} aria-labelledby="section-presentation">
      <h2 id="section-presentation">{T.presentation}</h2>
      <TextField
        id="name"
        label={T.name}
        value={state.name}
        maxLength={80}
        onChange={(name) => change(keyEdited ? { name } : { name, key: widgetKeyFromName(name) })}
      />
      <TextField
        id="key"
        label={T.key}
        code
        help={isNew ? T.keyHelp : T.keyFixed}
        value={state.key}
        maxLength={81}
        readOnly={!isNew}
        onChange={(key) => {
          setKeyEdited(true);
          change({ key });
        }}
      />
      <TextField
        id="summary"
        label={T.summary}
        help={`${T.summaryHelp} ${T.counter(state.summary.length, 160)}`}
        value={state.summary}
        maxLength={160}
        onChange={(summary) => change({ summary })}
      />
      <div className="tf-we-pair">
        <SelectField
          id="category"
          label={T.category}
          value={state.category}
          onChange={(category) => change({ category })}
          options={WIDGET_CATEGORIES.map((category) => ({ value: category, label: WIDGET_CATEGORY_LABELS[category] }))}
        />
        <TextField id="author" label={T.author} value={state.author} maxLength={120} onChange={(author) => change({ author })} />
      </div>
      <fieldset className="tf-we-group">
        <legend>{T.icon}</legend>
        <div className="tf-we-icons">
          {WIDGET_ICONS.map((icon) => (
            <label key={icon} title={ICON_LABELS[icon]}>
              <input type="radio" name="icon" value={icon} aria-label={ICON_LABELS[icon]} checked={state.icon === icon} onChange={() => change({ icon })} />
              <WidgetIcon name={icon} size={20} />
            </label>
          ))}
        </div>
      </fieldset>
      <details className="tf-we-more" open={moreProblem || undefined}>
        <summary>{T.more}</summary>
        <TextArea id="description" label={T.description} help={T.counter(state.description.length, 4000)} rows={4} value={state.description} onChange={(description) => change({ description })} />
        {(["demoUrl", "videoUrl"] as const).map((name) => {
          const link = hostedWidgetUrl(state[name]);
          return (
            <TextField
              key={name}
              id={name}
              label={T[name]}
              inputMode="url"
              placeholder="https://"
              value={state[name]}
              help={
                <>
                  {T.linkHelp}{" "}
                  {link && (
                    <a href={link} target="_blank" rel="noopener noreferrer">
                      {T.openLink}
                    </a>
                  )}
                </>
              }
              onChange={(value) => change({ [name]: value })}
            />
          );
        })}
        <Field id="screenshot" label={T.screenshot} help={T.screenshotHelp}>
          {(control) => (
            <input
              {...control}
              ref={file}
              className="tf-input"
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={async (event) => {
                const image = event.target.files?.[0];
                if (!image) return;
                const screenshot = await screenshotFrom(image);
                setImageError(screenshot === null);
                if (screenshot) change({ screenshot });
              }}
            />
          )}
        </Field>
        {imageError && (
          <p className="tf-field-error" role="alert">
            {T.screenshotError}
          </p>
        )}
        {state.screenshot && (
          <div className="tf-we-screenshot">
            {/* Adresse « data: » : aucune requête, et rien à optimiser par next/image. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={state.screenshot} alt={T.screenshotAlt(state.name)} />
            <button
              className="tf-btn tf-btn-secondary"
              type="button"
              onClick={() => {
                if (file.current) file.current.value = "";
                change({ screenshot: "" });
              }}
            >
              {T.screenshotRemove}
            </button>
          </div>
        )}
        <CheckField id="accessible" label={T.accessible} help={T.accessibleHelp} checked={state.accessible} onChange={(accessible) => change({ accessible })} />
      </details>
    </fieldset>
  );
}

const CODE_REMINDER = [
  ['JFCustomWidget.subscribe("ready", f)', T.codeReady],
  ["JFCustomWidget.sendData({ value })", T.codeSend],
  ['JFCustomWidget.getWidgetSetting("nom")', T.codeSetting],
  ['JFCustomWidget.subscribe("submit", f)', T.codeSubmit],
];

// Adresse de l'instance, lue dans le navigateur ; vide pendant le rendu du serveur (voir EmbedSnippet.tsx).
const subscribeToNothing = () => () => {};
const browserOrigin = () => window.location.origin;

export function SourceSection({ state, change, readOnly, onUrlLeft }: SectionProps & { onUrlLeft: () => void }) {
  const instanceOrigin = useSyncExternalStore(subscribeToNothing, browserOrigin, () => "");
  const hosted = hostedWidgetUrl(state.url);
  const kilobytes = Math.ceil(sourceBytes(state) / 1024);
  return (
    <section className="tf-card-admin tf-we-section" aria-labelledby="section-source">
      <h2 id="section-source">{T.source}</h2>
      <fieldset className="tf-we-plain" disabled={readOnly}>
        <RadioCards
          legend={T.sourceChoice}
          name="source"
          value={state.sourceType}
          onChange={(sourceType) => change({ sourceType })}
          options={[
            { value: "inline", label: T.sourceInline },
            { value: "hosted", label: T.sourceHosted },
          ]}
        />
      </fieldset>
      {/* Code en lecture seule plutôt que désactivé : il reste lisible, défilable et copiable au clavier. */}
      {state.sourceType === "inline" ? (
        <>
          {!readOnly && <p className="tf-help">{T.sourceHelp}</p>}
          <TextArea id="html" label={T.html} code rows={8} readOnly={readOnly} value={state.html} onChange={(html) => change({ html })} />
          <TextArea id="css" label={T.css} code rows={6} readOnly={readOnly} value={state.css} onChange={(css) => change({ css })} />
          <TextArea id="js" label={T.js} code rows={14} readOnly={readOnly} value={state.js} onChange={(js) => change({ js })} />
          <p className={sourceBytes(state) > MAX_SOURCE_BYTES ? "tf-field-error" : "tf-help"}>{T.sourceSize(kilobytes)}</p>
          <details className="tf-we-more">
            <summary>{T.codeReminder}</summary>
            <dl className="tf-we-reminder">
              {CODE_REMINDER.map(([code, text]) => (
                <div key={code}>
                  <dt>
                    <code>{code}</code>
                  </dt>
                  <dd>{text}</dd>
                </div>
              ))}
            </dl>
          </details>
        </>
      ) : (
        <>
          <TextField id="url" label={T.url} help={T.urlHelp} inputMode="url" placeholder="https://" readOnly={readOnly} value={state.url} onChange={(url) => change({ url })} onBlur={onUrlLeft} />
          <p className="tf-we-warning">{T.hostedWarning(hosted ? new URL(hosted).host : "")}</p>
          <p className="tf-help">{T.hostedLibrary}</p>
          <pre className="tf-we-snippet" tabIndex={0}>
            <code>{`<script src="${instanceOrigin}/widget-lib.js"></script>`}</code>
          </pre>
        </>
      )}
    </section>
  );
}

const VALUE_KINDS: ValueKind[] = ["text", "number", "boolean", "choice", "fields", "none"];
const FIELD_KINDS = Object.entries(FIELD_KIND_LABELS).map(([value, label]) => ({ value, label }));

export function ValueSection({ state, change, readOnly }: SectionProps) {
  const { value } = state;
  const set = (patch: Partial<ValueForm>) => change({ value: { ...value, ...patch } });
  const setField = (uid: string, patch: Partial<FieldForm>) => set({ fields: value.fields.map((field) => (field.uid === uid ? { ...field, ...patch } : field)) });
  const fieldsError = useProblem("value-add-field");
  const kinds = value.custom ? [...VALUE_KINDS, "custom" as const] : VALUE_KINDS;

  return (
    <fieldset className="tf-card-admin tf-we-section" disabled={readOnly} aria-labelledby="section-value">
      <h2 id="section-value">{T.value}</h2>
      <RadioCards legend={T.valueChoice} name="value-kind" value={value.kind} onChange={(kind) => set({ kind })} options={kinds.map((kind) => ({ value: kind, ...VALUE_KIND_LABELS[kind] }))} />
      {value.kind === "text" && (
        <>
          <div className="tf-we-pair">
            <TextField id="value-minLength" label={T.minLength} inputMode="numeric" value={value.minLength} onChange={(minLength) => set({ minLength })} />
            <TextField id="value-maxLength" label={T.maxLength} inputMode="numeric" value={value.maxLength} onChange={(maxLength) => set({ maxLength })} />
          </div>
          <TextField id="value-pattern" label={T.pattern} help={T.patternHelp} code value={value.pattern} onChange={(pattern) => set({ pattern })} />
        </>
      )}
      {value.kind === "number" && (
        <>
          <div className="tf-we-pair">
            <TextField id="value-min" label={T.min} inputMode="decimal" value={value.min} onChange={(min) => set({ min })} />
            <TextField id="value-max" label={T.max} inputMode="decimal" value={value.max} onChange={(max) => set({ max })} />
          </div>
          <CheckField id="value-integer" label={T.integer} checked={value.integer} onChange={(integer) => set({ integer })} />
        </>
      )}
      {value.kind === "choice" && <TextArea id="value-choices" label={T.choices} help={T.choicesHelp} rows={5} value={value.choices} onChange={(choices) => set({ choices })} />}
      {value.kind === "fields" && (
        <>
          <h3>{T.informations}</h3>
          <ul className="tf-we-list">
            {value.fields.map((field, index) => (
              <li key={field.uid}>
                <fieldset className="tf-we-group">
                  <legend>{T.fieldNumber(index + 1)}</legend>
                  <div className="tf-we-pair">
                    <TextField id={`field-${field.uid}-name`} label={T.fieldName} code value={field.name} onChange={(name) => setField(field.uid, { name })} />
                    <SelectField id={`field-${field.uid}-kind`} label={T.fieldKind} value={field.kind} onChange={(kind) => setField(field.uid, { kind: kind as FieldKind })} options={FIELD_KINDS} />
                  </div>
                  {field.kind === "choice" && (
                    <TextArea id={`field-${field.uid}-choices`} label={T.choices} help={T.choicesHelp} rows={3} value={field.choices} onChange={(choices) => setField(field.uid, { choices })} />
                  )}
                  <div className="tf-we-row">
                    <CheckField id={`field-${field.uid}-required`} label={T.fieldRequired} checked={field.required} onChange={(required) => setField(field.uid, { required })} />
                    <button
                      className="tf-btn tf-btn-danger tf-we-icon-btn"
                      type="button"
                      aria-label={T.removeField(field.name)}
                      onClick={() => {
                        set({ fields: value.fields.filter(({ uid }) => uid !== field.uid) });
                        document.getElementById("value-add-field")?.focus();
                      }}
                    >
                      <Trash2 size={18} aria-hidden="true" />
                    </button>
                  </div>
                </fieldset>
              </li>
            ))}
          </ul>
          <button
            id="value-add-field"
            className="tf-btn tf-btn-secondary"
            type="button"
            aria-describedby={fieldsError ? "value-add-field-error" : undefined}
            onClick={() => {
              const field = newField();
              set({ fields: [...value.fields, field] });
              requestAnimationFrame(() => document.getElementById(`field-${field.uid}-name`)?.focus());
            }}
          >
            <Plus size={16} aria-hidden="true" /> {T.addField}
          </button>
          {fieldsError && (
            <p className="tf-field-error" id="value-add-field-error">
              {fieldsError}
            </p>
          )}
        </>
      )}
      {value.kind !== "none" && <p className="tf-help">{T.valueHelp}</p>}
    </fieldset>
  );
}

export function BehaviourSection({ state, change, readOnly }: SectionProps) {
  return (
    <fieldset className="tf-card-admin tf-we-section" disabled={readOnly} aria-labelledby="section-behaviour">
      <h2 id="section-behaviour">{T.behaviour}</h2>
      <TextField id="defaultLabel" label={T.defaultLabel} help={T.defaultLabelHelp} value={state.defaultLabel} maxLength={200} onChange={(defaultLabel) => change({ defaultLabel })} />
      <CheckField id="showLabel" label={T.showLabel} checked={!state.hideLabel} onChange={(shown) => change({ hideLabel: !shown })} />
      {state.value.kind !== "none" && <CheckField id="required" label={T.required} help={T.requiredHelp} checked={state.required} onChange={(required) => change({ required })} />}
      <CheckField id="multiple" label={T.multiple} checked={state.multiple} onChange={(multiple) => change({ multiple })} />
      <TextField id="height" label={T.height} help={T.heightHelp} inputMode="numeric" value={state.height} onChange={(height) => change({ height })} />
    </fieldset>
  );
}

export function HostsSection({ state, change, readOnly }: SectionProps) {
  return (
    <fieldset className="tf-card-admin tf-we-section" disabled={readOnly} aria-labelledby="section-hosts">
      <h2 id="section-hosts">{T.hosts}</h2>
      <TextArea id="hosts" label={T.hostsLabel} help={state.sourceType === "hosted" ? T.hostsHostedHelp : T.hostsHelp} code rows={3} value={state.hosts} onChange={(hosts) => change({ hosts })} />
      {state.hosts.trim() !== "" && (
        <TextField id="hostsReason" label={T.hostsReason} help={T.hostsReasonHelp} value={state.hostsReason} maxLength={300} onChange={(hostsReason) => change({ hostsReason })} />
      )}
    </fieldset>
  );
}
