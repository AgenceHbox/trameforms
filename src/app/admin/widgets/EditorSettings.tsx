"use client";

// Paramètres d'un widget : ajouter, modifier, supprimer, réordonner. L'ordre se change à la poignée
// (souris, doigt, ou flèches du clavier quand elle a le focus) ou avec les boutons Monter et Descendre.

import { useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { ArrowDown, ArrowUp, GripVertical, Plus } from "lucide-react";
import type { WidgetSettingType } from "@/lib/widgets/manifest";
import { CheckField, Field, SelectField, TextArea, TextField, useProblem } from "./editor-fields";
import { moveItem, newSetting, settingKeyFromLabel, type Problem, type SettingForm } from "./editor-model";
import { SETTING_TYPE_LABELS, T } from "./messages";
import SettingInput from "./SettingInput";

const TYPES = Object.entries(SETTING_TYPE_LABELS).map(([value, label]) => ({ value, label }));
const FIRST_DEFAULT: Partial<Record<WidgetSettingType, string>> = { boolean: "false", color: "#000000" };
const optionsOf = (setting: SettingForm) => setting.options.split("\n").map((line) => line.trim()).filter(Boolean);

const focusSoon = (id: string) => requestAnimationFrame(() => document.getElementById(id)?.focus());
const EDGE = 80;

export default function EditorSettings({
  settings,
  onChange,
  readOnly,
  problems,
}: {
  settings: SettingForm[];
  onChange: (settings: SettingForm[]) => void;
  readOnly: boolean;
  problems: Problem[];
}) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [announce, setAnnounce] = useState("");
  // Glisser en cours : ligne tenue et place où elle tomberait.
  const [drag, setDrag] = useState<{ uid: string; to: number } | null>(null);
  const list = useRef<HTMLUListElement>(null);

  const toggle = (uid: string, shown: boolean) =>
    setOpen((current) => {
      const next = new Set(current);
      if (shown) next.add(uid);
      else next.delete(uid);
      return next;
    });

  const update = (uid: string, patch: Partial<SettingForm>) => {
    const before = settings.find((setting) => setting.uid === uid);
    onChange(
      settings.map((setting) => {
        if (setting.uid === uid) return { ...setting, ...patch };
        // Un paramètre renommé garde les conditions qui le visent.
        return patch.key !== undefined && before?.key && setting.conditionKey === before.key ? { ...setting, conditionKey: patch.key } : setting;
      }),
    );
  };

  const move = (from: number, to: number, focus: string) => {
    const next = moveItem(settings, from, to);
    if (next === settings) return;
    onChange(next);
    setAnnounce(T.settingMoved(T.settingName(settings[from]), to + 1, settings.length));
    focusSoon(focus);
  };

  const remove = (index: number) => {
    const name = T.settingName(settings[index]);
    onChange(settings.filter((_, position) => position !== index));
    setAnnounce(T.settingRemoved(name));
    focusSoon("add-setting");
  };

  // Place visée par le pointeur : nombre d'autres lignes dont le milieu est au-dessus de lui.
  const targetAt = (y: number, from: number) => {
    const rows = [...(list.current?.children ?? [])];
    return rows.filter((row, index) => {
      const box = row.getBoundingClientRect();
      return index !== from && box.top + box.height / 2 < y;
    }).length;
  };

  const startDrag = (event: ReactPointerEvent, index: number) => {
    if (event.button !== 0 || settings.length < 2) return;
    const { uid } = settings[index];
    const { pointerId } = event;
    let to = index;
    setDrag({ uid, to });
    const onMove = (moved: PointerEvent) => {
      if (moved.pointerId !== pointerId) return;
      if (moved.clientY < EDGE) window.scrollBy(0, -12);
      else if (moved.clientY > window.innerHeight - EDGE) window.scrollBy(0, 12);
      to = targetAt(moved.clientY, index);
      setDrag({ uid, to });
    };
    const stop = (ended: Event) => {
      if (ended instanceof PointerEvent && ended.pointerId !== pointerId) return;
      if (ended instanceof globalThis.KeyboardEvent && ended.key !== "Escape") return;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
      window.removeEventListener("keydown", stop);
      setDrag(null);
      if (ended.type === "pointerup") move(index, to, `setting-${uid}-handle`);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    // Échap annule le déplacement.
    window.addEventListener("keydown", stop);
  };

  const onHandleKey = (event: KeyboardEvent, index: number) => {
    const step = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
    if (step === 0) return;
    event.preventDefault();
    move(index, index + step, `setting-${settings[index].uid}-handle`);
  };

  const dragFrom = drag ? settings.findIndex(({ uid }) => uid === drag.uid) : -1;
  // Trait d'insertion, du côté de la ligne d'arrivée où tomberait celle que l'on tient.
  const dropMark = (index: number) => (drag && index === drag.to && index !== dragFrom ? (index > dragFrom ? "after" : "before") : undefined);

  return (
    <section className="tf-card-admin tf-we-section" aria-labelledby="section-settings">
      <h2 id="section-settings">{T.settings}</h2>
      {!readOnly && <p className="tf-help">{T.settingsHelp}</p>}
      {settings.length === 0 && <p className="tf-muted">{T.settingsEmpty}</p>}
      <ul className="tf-we-list" ref={list}>
        {settings.map((setting, index) => {
          const name = T.settingName(setting);
          const id = `setting-${setting.uid}`;
          const shown = open.has(setting.uid) || problems.some(({ field }) => field.startsWith(`${id}-`));
          const openText = readOnly ? T.settingView : T.settingEdit;
          return (
            <li key={setting.uid} className="tf-we-setting" data-dragging={drag?.uid === setting.uid || undefined} data-drop={dropMark(index)}>
              <div className="tf-we-setting-head">
                {!readOnly && (
                  <button
                    id={`${id}-handle`}
                    className="tf-we-handle"
                    type="button"
                    aria-label={T.settingHandle(name, index + 1, settings.length)}
                    onPointerDown={(event) => startDrag(event, index)}
                    onKeyDown={(event) => onHandleKey(event, index)}
                  >
                    <GripVertical size={20} aria-hidden="true" />
                  </button>
                )}
                <span className="tf-we-setting-name">
                  <strong>{name}</strong>
                  <span className="tf-muted">{SETTING_TYPE_LABELS[setting.type]}</span>
                  {setting.disabled && <span className="tf-badge">{T.hiddenBadge}</span>}
                </span>
                <span className="tf-we-setting-actions">
                  {!readOnly && (
                    <>
                      <button id={`${id}-up`} className="tf-btn tf-btn-secondary tf-we-icon-btn" type="button" aria-label={T.settingUp(name)} aria-disabled={index === 0} onClick={() => move(index, index - 1, `${id}-up`)}>
                        <ArrowUp size={18} aria-hidden="true" />
                      </button>
                      <button
                        id={`${id}-down`}
                        className="tf-btn tf-btn-secondary tf-we-icon-btn"
                        type="button"
                        aria-label={T.settingDown(name)}
                        aria-disabled={index === settings.length - 1}
                        onClick={() => move(index, index + 1, `${id}-down`)}
                      >
                        <ArrowDown size={18} aria-hidden="true" />
                      </button>
                    </>
                  )}
                  <button className="tf-btn tf-btn-secondary" type="button" aria-expanded={shown} aria-controls={`${id}-body`} aria-label={`${shown ? T.settingClose : openText} ${name}`} onClick={() => toggle(setting.uid, !shown)}>
                    {shown ? T.settingClose : openText}
                  </button>
                </span>
              </div>
              {shown && (
                <fieldset id={`${id}-body`} className="tf-we-setting-body" disabled={readOnly} aria-label={name}>
                  <SettingBody setting={setting} earlier={settings.slice(0, index)} update={(patch) => update(setting.uid, patch)} />
                  {!readOnly && (
                    <button className="tf-btn tf-btn-danger" type="button" aria-label={`${T.settingRemove} ${name}`} onClick={() => remove(index)}>
                      {T.settingRemove}
                    </button>
                  )}
                </fieldset>
              )}
            </li>
          );
        })}
      </ul>
      {!readOnly && (
        <button
          id="add-setting"
          className="tf-btn tf-btn-secondary"
          type="button"
          onClick={() => {
            const setting = newSetting();
            onChange([...settings, setting]);
            toggle(setting.uid, true);
            focusSoon(`setting-${setting.uid}-label`);
          }}
        >
          <Plus size={16} aria-hidden="true" /> {T.addSetting}
        </button>
      )}
      <p className="tf-sr-only" role="status">
        {announce}
      </p>
    </section>
  );
}

function SettingBody({ setting, earlier, update }: { setting: SettingForm; earlier: SettingForm[]; update: (patch: Partial<SettingForm>) => void }) {
  const id = `setting-${setting.uid}`;
  const candidates = earlier.filter(({ key }) => key.trim() !== "");
  const target = candidates.find(({ key }) => key === setting.conditionKey);
  // Condition devenue impossible (paramètre supprimé ou placé plus bas) : visible, avec son erreur.
  const lost = setting.conditionKey !== "" && !target;
  const conditionError = useProblem(`${id}-condition`);

  return (
    <>
      <div className="tf-we-pair">
        <TextField
          id={`${id}-label`}
          label={T.settingLabel}
          value={setting.label}
          maxLength={120}
          onChange={(label) => update(setting.keyEdited ? { label } : { label, key: settingKeyFromLabel(label) })}
        />
        <TextField
          id={`${id}-key`}
          label={T.settingKey}
          help={T.settingKeyHelp(setting.key)}
          code
          value={setting.key}
          maxLength={60}
          onChange={(key) => update({ key: key.trim(), keyEdited: true })}
        />
      </div>
      <TextField id={`${id}-help-text`} label={T.settingHelpText} help={T.settingHelpHelp} value={setting.help} maxLength={300} onChange={(help) => update({ help })} />
      <div className="tf-we-pair">
        <SelectField
          id={`${id}-type`}
          label={T.settingType}
          value={setting.type}
          options={TYPES}
          onChange={(type) => update({ type: type as WidgetSettingType, default: FIRST_DEFAULT[type as WidgetSettingType] ?? "" })}
        />
        <Field id={`${id}-default`} label={T.settingDefault}>
          {(control) => <SettingInput control={control} type={setting.type} options={optionsOf(setting)} value={setting.default} onChange={(value) => update({ default: value })} />}
        </Field>
      </div>
      {setting.type === "select" && <TextArea id={`${id}-options`} label={T.choices} rows={4} value={setting.options} onChange={(options) => update({ options })} />}
      {(candidates.length > 0 || lost) && (
        <div className="tf-we-pair">
          <SelectField
            id={`${id}-condition`}
            label={T.settingCondition}
            value={setting.conditionKey}
            options={[
              { value: "", label: T.settingAlways },
              ...(lost ? [{ value: setting.conditionKey, label: conditionError ? T.settingConditionLost : T.settingWhen(setting.conditionKey) }] : []),
              ...candidates.map((other) => ({ value: other.key, label: T.settingWhen(T.settingName(other)) })),
            ]}
            onChange={(conditionKey) => {
              const next = candidates.find(({ key }) => key === conditionKey);
              update({ conditionKey, conditionValue: next?.type === "boolean" ? "true" : (FIRST_DEFAULT[next?.type ?? "string"] ?? "") });
            }}
          />
          {target && (
            <Field id={`${id}-conditionValue`} label={T.settingConditionValue}>
              {(control) => (
                <SettingInput control={control} type={target.type} options={optionsOf(target)} value={setting.conditionValue} onChange={(conditionValue) => update({ conditionValue })} needed />
              )}
            </Field>
          )}
        </div>
      )}
      <CheckField id={`${id}-hideLabel`} label={T.settingHideLabel} checked={setting.hideLabel} onChange={(hideLabel) => update({ hideLabel })} />
      <CheckField id={`${id}-disabled`} label={T.settingDisabled} help={T.settingDisabledHelp} checked={setting.disabled} onChange={(disabled) => update({ disabled })} />
    </>
  );
}
