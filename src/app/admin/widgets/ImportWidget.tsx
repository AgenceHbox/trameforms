"use client";

// Import d'un widget en trois temps : choisir ou déposer un fichier, lire le résumé, installer. Le fichier
// est contrôlé par le serveur, comme des données ; ici on ne montre que du texte. L'installation n'active
// rien.

import Link from "next/link";
import { useEffect, useId, useRef, useState, useTransition, type DragEvent } from "react";
import { WidgetIcon } from "@/components/widget-icon";
import type { WidgetFileSummary } from "@/lib/widgets/library-exchange";
import { WIDGET_CATEGORY_LABELS } from "@/lib/widgets/library-messages";
import { MAX_WIDGET_FILE_BYTES, WIDGET_FILE_MESSAGES } from "@/lib/widgets/widget-file-messages";
import AccessibleDialog from "../AccessibleDialog";
import { importWidgetAction, inspectWidgetFileAction } from "./library-actions";
import { ACCESS_TEXTS, ACTION_TEXTS, CARD_TEXTS, IMPORT_TEXTS, LIBRARY_TEXTS } from "./library-texts";
import { widgetCategory } from "./library-view";
import WidgetAccessList from "./WidgetAccessList";
import WidgetShowcase from "./WidgetShowcase";

type Step = { name: "choose" } | { name: "review"; file: File; summary: WidgetFileSummary } | { name: "done"; summary: WidgetFileSummary };

export default function ImportWidget({ workspaceSlug, home }: { workspaceSlug?: string; home: string }) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<Step>({ name: "choose" });
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const [busy, startTransition] = useTransition();
  const stepRef = useRef<HTMLDivElement>(null);
  const id = useId();

  // Chaque étape remplace la précédente : le focus la suit, sinon il sort du dialogue.
  useEffect(() => {
    if (step.name !== "choose") stepRef.current?.focus();
  }, [step]);

  const restart = () => {
    setStep({ name: "choose" });
    setError("");
  };
  const close = () => {
    setOpen(false);
    restart();
  };

  const check = (file: File | undefined) => {
    if (!file) return;
    setError("");
    if (file.size > MAX_WIDGET_FILE_BYTES) {
      setError(WIDGET_FILE_MESSAGES.too_large);
      return;
    }
    startTransition(async () => {
      const data = new FormData();
      data.set("file", file);
      try {
        const result = await inspectWidgetFileAction(workspaceSlug, data);
        if (result.ok) setStep({ name: "review", file, summary: result.file });
        else setError(result.error);
      } catch {
        setError(ACTION_TEXTS.failed);
      }
    });
  };

  const install = ({ file, summary }: Extract<Step, { name: "review" }>) => {
    setError("");
    startTransition(async () => {
      const data = new FormData();
      data.set("file", file);
      data.set("checksum", summary.checksum);
      try {
        const result = await importWidgetAction(workspaceSlug, data);
        if (result.ok) setStep({ name: "done", summary });
        else setError(result.error);
      } catch {
        setError(ACTION_TEXTS.failed);
      }
    });
  };

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    if (busy) return;
    const { files } = event.dataTransfer;
    if (files.length > 1) setError(IMPORT_TEXTS.one);
    else check(files[0]);
  };

  return (
    <>
      <button type="button" className="tf-btn tf-btn-secondary" onClick={() => setOpen(true)}>
        {LIBRARY_TEXTS.import}
      </button>
      <AccessibleDialog
        open={open}
        onClose={close}
        labelledBy={`${id}-title`}
        describedBy={`${id}-body`}
        title={step.name === "review" ? IMPORT_TEXTS.summary : IMPORT_TEXTS.title}
        actions={
          step.name === "review" ? (
            <>
              <button type="button" className="tf-btn tf-btn-secondary" disabled={busy} onClick={restart}>
                {IMPORT_TEXTS.other}
              </button>
              <button type="button" className="tf-btn" disabled={busy} onClick={() => install(step)}>
                {busy ? IMPORT_TEXTS.installing : IMPORT_TEXTS.install}
              </button>
            </>
          ) : (
            <>
              <button type="button" className="tf-btn tf-btn-secondary" onClick={close}>
                {step.name === "done" ? ACTION_TEXTS.close : ACTION_TEXTS.cancel}
              </button>
              {step.name === "done" && (
                <Link className="tf-btn" href={`${home}/fiche/${encodeURIComponent(step.summary.key)}`}>
                  {IMPORT_TEXTS.open}
                </Link>
              )}
            </>
          )
        }
      >
        {error && (
          <p className="tf-alert" role="alert">
            {error}
          </p>
        )}
        {step.name === "choose" && (
          <div
            className="tf-widget-drop"
            data-dragging={dragging}
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
          >
            <label htmlFor={`${id}-file`}>{IMPORT_TEXTS.file}</label>
            {/* Pas d'attribut accept : certains téléphones griseraient cette extension inconnue. */}
            <input
              id={`${id}-file`}
              type="file"
              className="tf-input"
              disabled={busy}
              aria-describedby={`${id}-help`}
              onChange={(event) => {
                check(event.target.files?.[0]);
                // Choisir de nouveau le même fichier, une fois corrigé, doit relancer le contrôle.
                event.target.value = "";
              }}
            />
            <p className="tf-help" id={`${id}-help`}>
              {IMPORT_TEXTS.help}
            </p>
            <p className="tf-help" role="status">
              {busy ? IMPORT_TEXTS.checking : ""}
            </p>
          </div>
        )}
        {step.name === "review" && (
          <div ref={stepRef} tabIndex={-1} className="tf-widget-step">
            <Review summary={step.summary} />
          </div>
        )}
        {step.name === "done" && (
          <div ref={stepRef} tabIndex={-1} className="tf-widget-step">
            <p className="tf-alert tf-alert-ok">
              <bdi>{IMPORT_TEXTS.done(step.summary.name, step.summary.version)}</bdi>
            </p>
          </div>
        )}
      </AccessibleDialog>
    </>
  );
}

function Review({ summary }: { summary: WidgetFileSummary }) {
  const { updates } = summary;
  return (
    <>
      <div className="tf-widget-title">
        <span className="tf-widget-icon">
          <WidgetIcon name={summary.icon} size={22} />
        </span>
        <div>
          <p>
            <strong>
              <bdi>{summary.name}</bdi>
            </strong>
          </p>
          <p>
            <bdi>{summary.summary}</bdi>
          </p>
        </div>
      </div>
      <dl className="tf-deflist">
        <dt>{CARD_TEXTS.author}</dt>
        <dd>
          <bdi>{summary.author}</bdi>
        </dd>
        <dt>{CARD_TEXTS.version}</dt>
        <dd>{summary.version}</dd>
        <dt>{CARD_TEXTS.category}</dt>
        <dd>{WIDGET_CATEGORY_LABELS[widgetCategory(summary.category)]}</dd>
        <dt>{CARD_TEXTS.key}</dt>
        <dd className="tf-mono">{summary.key}</dd>
      </dl>
      <WidgetShowcase name={summary.name} presentation={summary.presentation} />
      {updates && (
        <p>
          <bdi>{IMPORT_TEXTS.updates(updates.name, updates.activeVersion)}</bdi>
        </p>
      )}
      {updates && updates.author !== summary.author && (
        <p className="tf-alert">
          <bdi>{IMPORT_TEXTS.authorChanged(updates.author)}</bdi>
        </p>
      )}
      <h3 className="tf-widget-subtitle">{ACCESS_TEXTS.title}</h3>
      <WidgetAccessList access={summary.access} />
      <p className="tf-widget-warning">{IMPORT_TEXTS.thirdParty}</p>
      <p>{IMPORT_TEXTS.disabledNote}</p>
    </>
  );
}
