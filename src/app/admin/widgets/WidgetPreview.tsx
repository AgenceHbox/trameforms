"use client";

// Aperçu en direct d'un widget (ADR 0003). Le code s'exécute dans le même cadre isolé que sur un
// formulaire : iframe `sandbox="allow-scripts"`, jamais `allow-same-origin`, même politique de sécurité.
// Il n'est ni enregistré ni envoyé au serveur pour être essayé. Ce que le cadre envoie est contrôlé comme
// sur la page publique (frame-protocol.ts), puis affiché comme du texte.

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { PREVIEW_READY, widgetPreviewDocument, widgetPreviewUrl } from "@/lib/widgets/frame";
import { MAX_DIAGNOSTICS, parseWidgetDiagnostic, type WidgetDiagnostic } from "@/lib/widgets/frame-diagnostics";
import { parseWidgetMessage, type HostMessage } from "@/lib/widgets/frame-protocol";
import { clampWidgetHeight, DEFAULT_WIDGET_HEIGHT, resolveWidgetSettings, WIDGET_SANDBOX, widgetHosts } from "@/lib/widgets/library";
import { WIDGET_FIELD_MESSAGES } from "@/lib/widgets/library-messages";
import { checkWidgetValue } from "@/lib/widgets/value-schema";
import { CheckField } from "./editor-fields";
import { explainBlocked, settingValue, visibleSettings, type PreviewWidget } from "./editor-model";
import { BLOCKED, RECEIVED_TYPES, T } from "./messages";
import SettingInput from "./SettingInput";

const TYPING_PAUSE_MS = 700;
const SILENCE_MS = 8_000;
const SUBMIT_REPLY_MS = 2_500;

type Run = { id: number; widget: PreviewWidget; settings: Record<string, unknown>; required: boolean; readOnly: boolean };

export default function WidgetPreview({
  widget,
  requiredByDefault,
  hideLabel,
  onDeclareHost,
}: {
  widget: PreviewWidget;
  requiredByDefault: boolean;
  hideLabel: boolean;
  // Absent quand l'écran est en lecture seule.
  onDeclareHost?: (host: string) => void;
}) {
  const [auto, setAuto] = useState(true);
  const [readOnly, setReadOnly] = useState(false);
  // Null : suit le réglage du widget.
  const [requiredTried, setRequiredTried] = useState<boolean | null>(null);
  // Valeurs essayées, en texte, par nom de paramètre.
  const [tried, setTried] = useState<Record<string, string>>({});
  const [run, setRun] = useState<Run | null>(null);
  const [signature, setSignature] = useState("");

  const required = widget.valueSchema !== null && (requiredTried ?? requiredByDefault);
  const typed = Object.fromEntries(widget.settings.flatMap((setting) => (setting.key in tried ? [[setting.key, settingValue(setting.type, tried[setting.key])]] : [])));
  const settings = resolveWidgetSettings(widget, typed);
  const wanted = JSON.stringify({ widget, settings, required, readOnly });
  const stale = wanted !== signature;

  const start = () => {
    setSignature(wanted);
    setRun((last) => ({ id: (last?.id ?? 0) + 1, widget, settings, required, readOnly }));
  };
  const startRef = useRef(start);
  useEffect(() => {
    startRef.current = start;
  });
  // Premier affichage tout de suite, puis après une pause dans la saisie. Jamais au rendu du serveur : le
  // cadre se signalerait avant que la page l'écoute.
  useEffect(() => {
    if (!stale || (!auto && signature !== "")) return;
    const timer = setTimeout(() => startRef.current(), signature === "" ? 0 : TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [wanted, stale, auto, signature]);

  const shown = visibleSettings(widget.settings, settings);

  return (
    <section className="tf-card-admin tf-we-section tf-we-preview" aria-labelledby="section-preview">
      <h2 id="section-preview" tabIndex={-1}>
        {T.preview}
      </h2>
      <p className="tf-help">{T.previewHelp}</p>
      <div className="tf-we-row">
        <CheckField id="preview-auto" label={T.previewAuto} checked={auto} onChange={setAuto} />
        <button className="tf-btn tf-btn-secondary" type="button" onClick={start}>
          {T.previewReload}
        </button>
      </div>
      {run?.widget.source ? <PreviewFrame key={run.id} run={run} hideLabel={hideLabel} onDeclareHost={onDeclareHost} /> : <p className="tf-we-stage tf-muted">{run === null && widget.source ? T.previewLoading : T.previewWaiting}</p>}
      <fieldset className="tf-we-group">
        <legend>{T.previewSettings}</legend>
        {shown.map((setting) => {
          const id = `try-${setting.key}`;
          const value = tried[setting.key] ?? (setting.default === undefined ? "" : String(setting.default));
          return (
            <div className="tf-field" key={setting.key}>
              <label htmlFor={id} className={setting.hideLabel ? "tf-sr-only" : undefined}>
                {setting.label}
              </label>
              <SettingInput
                control={{ id, "aria-describedby": setting.help ? `${id}-help` : undefined }}
                type={setting.type}
                options={setting.options ?? []}
                value={value}
                onChange={(next) => setTried({ ...tried, [setting.key]: next })}
              />
              {setting.help && (
                <p className="tf-help" id={`${id}-help`}>
                  {setting.help}
                </p>
              )}
            </div>
          );
        })}
        {widget.valueSchema !== null && <CheckField id="preview-required" label={T.previewRequired} checked={required} onChange={setRequiredTried} />}
        <CheckField id="preview-readonly" label={T.previewReadOnly} checked={readOnly} onChange={setReadOnly} />
        {Object.keys(tried).length > 0 && (
          <button className="tf-btn tf-btn-secondary" type="button" onClick={() => setTried({})}>
            {T.previewSettingsReset}
          </button>
        )}
      </fieldset>
    </section>
  );
}

const isEmpty = (value: unknown) => value === null || value === undefined || value === "";

function PreviewFrame({ run, hideLabel, onDeclareHost }: { run: Run; hideLabel: boolean; onDeclareHost?: (host: string) => void }) {
  const { widget, settings, required, readOnly } = run;
  const { source, valueSchema } = widget;
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(clampWidgetHeight(widget.height ?? DEFAULT_WIDGET_HEIGHT));
  const [phase, setPhase] = useState<"loading" | "ready" | "silent">("loading");
  const [value, setValue] = useState<unknown>(null);
  // Résultat du dernier « Essayer l'envoi ».
  const [submitted, setSubmitted] = useState<"waiting" | "timeout" | { valid: boolean } | null>(null);
  const [diagnostics, setDiagnostics] = useState<WidgetDiagnostic[]>([]);
  const code = useMemo(() => (source?.type === "inline" ? widgetPreviewDocument(widget.label, source, widget) : undefined), [source, widget]);
  const declaredHosts = widgetHosts(widget, null);
  const hosts = widgetHosts(widget, source?.type === "hosted" ? source.url : null);

  const post = (message: HostMessage) => frame.current?.contentWindow?.postMessage(message, "*");

  // Avant la fin du rendu, donc avant que le cadre ait pu envoyer son premier message. `run` ne change
  // jamais pour un cadre donné : un nouvel essai remonte ce composant.
  useLayoutEffect(() => {
    const receive = (event: MessageEvent) => {
      if (!event.source || event.source !== frame.current?.contentWindow) return;
      if (code !== undefined && event.data?.type === PREVIEW_READY) {
        frame.current?.contentWindow?.postMessage({ previewDocument: code }, "*");
        return;
      }
      const diagnostic = parseWidgetDiagnostic(event.data);
      if (diagnostic) {
        setDiagnostics((list) =>
          list.length >= MAX_DIAGNOSTICS || list.some((other) => JSON.stringify(other) === JSON.stringify(diagnostic)) ? list : [...list, diagnostic],
        );
        return;
      }
      const message = parseWidgetMessage(event.data);
      if (!message) return;
      if (message.type === "ready") {
        setPhase("ready");
        frame.current?.contentWindow?.postMessage(
          { trameforms: 1, type: "init", settings, value: null, label: widget.label, readOnly, required, locale: "fr" } satisfies HostMessage,
          "*",
        );
      } else if (message.type === "height") setHeight(message.height);
      else if (valueSchema !== null && !readOnly) {
        setValue(message.value);
        setSubmitted(message.type === "submit" ? { valid: message.valid } : null);
      }
    };
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [settings, widget.label, readOnly, required, valueSchema, code]);

  useEffect(() => {
    if (phase !== "loading") return;
    const timer = setTimeout(() => setPhase("silent"), SILENCE_MS);
    return () => clearTimeout(timer);
  }, [phase]);

  useEffect(() => {
    if (submitted !== "waiting") return;
    const timer = setTimeout(() => setSubmitted("timeout"), SUBMIT_REPLY_MS);
    return () => clearTimeout(timer);
  }, [submitted]);

  const checked = valueSchema !== null && !isEmpty(value) ? checkWidgetValue(valueSchema, value) : null;
  const refused = checked !== null && checked.errors.length > 0;

  return (
    <>
      <div className="tf-we-stage">
        <p className={hideLabel ? "tf-sr-only" : "tf-we-label"}>
          {widget.label}
          {required && " *"}
        </p>
        <iframe
          ref={frame}
          className="tf-we-frame"
          title={`${T.previewFrame} : ${widget.label}`}
          sandbox={WIDGET_SANDBOX}
          referrerPolicy="no-referrer"
          style={{ height }}
          src={source?.type === "hosted" ? source.url : widgetPreviewUrl(declaredHosts)}
        />
        {hosts.length > 0 && <p className="tf-help">{WIDGET_FIELD_MESSAGES.hosted(hosts)}</p>}
      </div>
      <p className={phase === "silent" ? "tf-we-warning" : "tf-help"} role="status">
        {phase === "loading" ? T.previewLoading : phase === "ready" ? T.previewReady : source?.type === "hosted" ? T.previewSilentHosted : T.previewSilentInline}
      </p>

      <div className="tf-we-received" role="status">
        <h3>{T.received}</h3>
        {valueSchema === null ? (
          <p>{T.receivedStatic}</p>
        ) : isEmpty(value) ? (
          <p>{submitted && submitted !== "waiting" && required ? T.receivedEmptyRequired : T.receivedNothing}</p>
        ) : (
          <>
            <ReceivedValue value={refused ? value : checked?.value} />
            <p className={refused ? "tf-field-error" : "tf-we-ok"}>
              {refused ? T.receivedRefused : T.receivedOk}
              {refused && ` : ${checked.errors.join(" ; ")}`}
            </p>
          </>
        )}
        {submitted === "timeout" && <p>{T.receivedNoReply}</p>}
        {submitted !== null && typeof submitted === "object" && <p>{submitted.valid ? T.receivedFinal : T.receivedInvalid}</p>}
      </div>
      {valueSchema !== null && (
        <button
          className="tf-btn tf-btn-secondary"
          type="button"
          disabled={phase !== "ready" || readOnly}
          onClick={() => {
            setSubmitted("waiting");
            post({ trameforms: 1, type: "submit" });
          }}
        >
          {T.trySubmit}
        </button>
      )}

      <div className="tf-we-messages" role="status">
        <h3>{T.messages}</h3>
        {diagnostics.length === 0 ? (
          <p className="tf-muted">{T.messagesNone}</p>
        ) : (
          <ul>
            {diagnostics.map((diagnostic, index) => (
              <Diagnostic key={index} diagnostic={diagnostic} onDeclareHost={onDeclareHost} />
            ))}
          </ul>
        )}
      </div>
    </>
  );
}

function Diagnostic({ diagnostic, onDeclareHost }: { diagnostic: WidgetDiagnostic; onDeclareHost?: (host: string) => void }) {
  const { kind, text, directive, line } = diagnostic;
  const blocked = kind === "blocked" ? explainBlocked(text, directive, window.location.origin) : null;
  const host = blocked?.host;
  return (
    <li>
      <strong>{T.kinds[kind]}</strong>
      {line > 0 && ` (${T.line(line)})`} : {kind === "navigation" ? BLOCKED.navigation : (blocked?.text ?? text)}
      {host && onDeclareHost && (
        <button className="tf-btn tf-btn-secondary" type="button" onClick={() => onDeclareHost(host)}>
          {T.addHost(host)}
        </button>
      )}
    </li>
  );
}

function ReceivedValue({ value }: { value: unknown }) {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    return (
      <dl className="tf-we-value">
        {Object.entries(value).map(([name, item]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{display(item)}</dd>
          </div>
        ))}
      </dl>
    );
  }
  return (
    <p className="tf-we-value">
      {display(value)} <span className="tf-muted">({RECEIVED_TYPES[typeof value] ?? typeof value})</span>
    </p>
  );
}

const MAX_SHOWN = 1000;
function display(value: unknown): string {
  if (value === "") return T.emptyText;
  if (typeof value === "boolean") return value ? T.yes : T.no;
  if (typeof value === "string") return `« ${value.length > MAX_SHOWN ? `${value.slice(0, MAX_SHOWN)}…` : value} »`;
  if (Array.isArray(value)) return T.listOf(value.length);
  if (value !== null && typeof value === "object") return Object.entries(value).slice(0, 20).map(([name, item]) => `${name} : ${typeof item === "object" && item !== null ? "…" : display(item)}`).join(", ");
  return value === null ? T.receivedNothing : String(value);
}
