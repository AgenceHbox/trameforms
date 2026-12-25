"use client";

// Éditeur d'un widget de bibliothèque : créer, modifier, essayer, enregistrer en brouillon, activer. Le
// code collé ici ne s'exécute que dans l'aperçu isolé (WidgetPreview.tsx). Les droits et les contrôles
// qui font foi sont ceux du serveur (actions.ts).

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { adminPath } from "@/lib/admin-path";
import AccessibleDialog from "../AccessibleDialog";
import { activateWidget, createWidgetDraft, deactivateWidget, saveWidget, startWidgetVersion, type WidgetActionResult } from "./actions";
import { ProblemsProvider } from "./editor-fields";
import { addHost, editorProblems, previewWidget, widgetInput, type EditorState } from "./editor-model";
import type { WidgetView } from "./editor-view";
import { BehaviourSection, HostsSection, PresentationSection, SourceSection, ValueSection } from "./EditorSections";
import EditorSettings from "./EditorSettings";
import { ACTION_TEXTS } from "./library-texts";
import { T } from "./messages";
import { useLeaveGuard } from "./useLeaveGuard";
import WidgetPreview from "./WidgetPreview";
import "./editor.css";

type Status = { error: boolean; text: string } | null;

export default function WidgetEditor({
  workspaceSlug,
  initial,
  view: initialView,
  canWrite,
}: {
  workspaceSlug?: string;
  initial: EditorState;
  // Absent à la création.
  view?: WidgetView;
  canWrite: boolean;
}) {
  const router = useRouter();
  const [state, setState] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [view, setView] = useState(initialView);
  const [status, setStatus] = useState<Status>(null);
  const [showProblems, setShowProblems] = useState(false);
  const [dialog, setDialog] = useState<"activate" | "disable" | null>(null);
  const [pending, startTransition] = useTransition();
  const summary = useRef<HTMLDivElement>(null);
  const statusLine = useRef<HTMLParagraphElement>(null);
  const [refusals, setRefusals] = useState(0);

  // Les boutons restent sous la main en bas de page, les messages sont en haut : un refus les ramène en vue.
  // Après l'affichage, car l'élément n'existe pas encore au moment du clic.
  useEffect(() => {
    if (refusals > 0) summary.current?.focus();
  }, [refusals]);
  useEffect(() => {
    if (status?.error) statusLine.current?.scrollIntoView({ block: "nearest" });
  }, [status]);

  const shown = view?.shown ?? null;
  const readOnly = !canWrite || (view !== undefined && !shown?.isDraft);
  const dirty = state !== saved;
  const guard = useLeaveGuard(dirty);
  const problems = useMemo(() => (showProblems ? editorProblems(state) : []), [showProblems, state]);
  // Adresse hébergée ailleurs : l'aperçu ne la contacte qu'une fois le champ quitté, pas à chaque lettre.
  const [visitedUrl, setVisitedUrl] = useState(initial.url);
  const preview = useMemo(() => previewWidget({ ...state, url: visitedUrl }), [state, visitedUrl]);

  const change = useCallback((patch: Partial<EditorState>) => {
    setState((current) => ({ ...current, ...patch }));
    setStatus(null);
  }, []);

  // Le contenu affiché reste celui que l'auteur vient d'écrire : seule la fiche de référence est relue.
  const apply = (result: WidgetActionResult, message: (view: WidgetView) => string, reload = false): WidgetView | null => {
    if (!result.ok) {
      setStatus({ error: true, text: result.error });
      return null;
    }
    setView(result.view);
    if (reload && result.view.state) {
      setState(result.view.state);
      setSaved(result.view.state);
      setVisitedUrl(result.view.state.url);
    }
    setStatus({ error: false, text: message(result.view) });
    return result.view;
  };

  const perform = (action: () => Promise<void>) =>
    startTransition(async () => {
      setStatus(null);
      try {
        await action();
      } catch {
        // Réseau coupé ou serveur en erreur : la saisie reste à l'écran.
        setStatus({ error: true, text: T.failure });
      }
    });

  // Rend la fiche enregistrée, ou null si rien n'a été enregistré.
  const persist = async (): Promise<WidgetView | null> => {
    if (editorProblems(state).length > 0) {
      setShowProblems(true);
      setRefusals((count) => count + 1);
      return null;
    }
    const written = state;
    const input = widgetInput(written);
    const result = view ? await saveWidget(workspaceSlug, written.key, input, view.revision) : await createWidgetDraft(workspaceSlug, written.key, input);
    const next = apply(result, () => T.state.saved);
    if (next) {
      setSaved(written);
      setShowProblems(false);
    }
    return next;
  };

  const save = () =>
    perform(async () => {
      const next = await persist();
      if (next && !view) router.replace(adminPath(workspaceSlug, `/widgets/${next.key}`));
    });

  // Activer porte toujours sur ce que montre l'écran : les changements en cours sont enregistrés d'abord.
  const askActivation = () =>
    perform(async () => {
      if (dirty && !(await persist())) return;
      setDialog("activate");
    });

  const activate = () => {
    setDialog(null);
    if (!view || !shown) return;
    perform(async () => {
      apply(await activateWidget(workspaceSlug, view.key, shown.version, shown.checksum), () => T.state.activated(shown.version));
    });
  };
  const disable = () => {
    setDialog(null);
    if (!view) return;
    perform(async () => {
      apply(await deactivateWidget(workspaceSlug, view.key), () => T.state.disabled);
    });
  };
  const newVersion = () => {
    if (!view) return;
    perform(async () => {
      apply(await startWidgetVersion(workspaceSlug, view.key), (next) => T.state.versionReady(next.shown?.version ?? ""), true);
    });
  };

  const stateText = dirty ? T.state.dirty : view ? T.state.clean : T.state.fresh;

  return (
    <ProblemsProvider value={problems}>
      <div className="tf-we">
        <div className="tf-page-head">
          <Link className="tf-btn tf-btn-secondary" href={adminPath(workspaceSlug, "/widgets")} aria-label={T.backLabel}>
            {T.back}
          </Link>
          <div>
            <h1>{view ? view.name : T.newTitle}</h1>
            {!view && <p className="tf-page-sub">{T.intro}</p>}
          </div>
          {view && (
            <p className="tf-we-badges">
              <span className={view.status === "ACTIVE" ? "tf-badge tf-badge-published" : "tf-badge tf-badge-archived"}>{T.status[view.status]}</span>
              {shown && <span className="tf-badge tf-badge-draft">{shown.isDraft ? T.draftBadge(shown.version) : T.versionBadge(shown.version)}</span>}
            </p>
          )}
        </div>
        <Notice view={view} canWrite={canWrite} />

        <div className={canWrite ? "tf-we-bar" : "tf-we-bar tf-we-bar-reader"}>
          <div className="tf-we-bar-state">
            {!readOnly && <p role="status">{pending ? T.working : stateText}</p>}
            <a href="#section-preview" className="tf-we-jump">
              {T.toPreview}
            </a>
          </div>
          {canWrite && (
            <div className="tf-row-actions">
              {view?.status === "ACTIVE" && (
                <button className="tf-btn tf-btn-danger" type="button" disabled={pending} onClick={() => setDialog("disable")}>
                  {T.disable}
                </button>
              )}
              {readOnly ? (
                <>
                  {view?.status === "DISABLED" && shown && (
                    <button className="tf-btn tf-btn-secondary" type="button" disabled={pending} onClick={askActivation}>
                      {T.reactivate}
                    </button>
                  )}
                  <button className="tf-btn" type="button" disabled={pending} onClick={newVersion}>
                    {T.newVersion}
                  </button>
                </>
              ) : (
                <>
                  <button className={view ? "tf-btn tf-btn-secondary" : "tf-btn"} type="button" disabled={pending || (view !== undefined && !dirty)} onClick={save}>
                    {view ? T.save : T.create}
                  </button>
                  {view && (
                    <button className="tf-btn" type="button" disabled={pending} onClick={askActivation}>
                      {T.activate}
                    </button>
                  )}
                </>
              )}
            </div>
          )}
        </div>
        {status && (
          <p ref={statusLine} className={status.error ? "tf-alert" : "tf-alert tf-alert-ok"} role={status.error ? "alert" : "status"}>
            {status.text}
          </p>
        )}
        {problems.length > 0 && (
          <div className="tf-alert tf-we-problems" ref={summary} tabIndex={-1} role="group" aria-labelledby="problems-title">
            <p id="problems-title">
              <strong>{T.problemsTitle(problems.length)}</strong>
            </p>
            <ul>
              {problems.map(({ field, message }, index) => (
                <li key={`${field}-${index}`}>
                  <a
                    href={`#${field}`}
                    onClick={(event) => {
                      event.preventDefault();
                      document.getElementById(field)?.focus();
                    }}
                  >
                    {message}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="tf-we-grid">
          <div>
            <PresentationSection state={state} change={change} readOnly={readOnly} isNew={!view} />
            <SourceSection state={state} change={change} readOnly={readOnly} onUrlLeft={() => setVisitedUrl(state.url)} />
            <ValueSection state={state} change={change} readOnly={readOnly} />
            <EditorSettings settings={state.settings} onChange={(settings) => change({ settings })} readOnly={readOnly} problems={problems} />
            <HostsSection state={state} change={change} readOnly={readOnly} />
            <BehaviourSection state={state} change={change} readOnly={readOnly} />
          </div>
          <WidgetPreview
            widget={preview}
            requiredByDefault={state.required}
            hideLabel={state.hideLabel}
            onDeclareHost={readOnly ? undefined : (host) => change({ hosts: addHost(state.hosts, host) })}
          />
        </div>
      </div>

      <AccessibleDialog
        open={dialog === "activate"}
        onClose={() => setDialog(null)}
        labelledBy="activate-title"
        describedBy="activate-text"
        title={T.activateTitle(view?.name ?? "", shown?.version ?? "")}
        actions={
          <>
            <button className="tf-btn tf-btn-secondary" type="button" onClick={() => setDialog(null)}>
              {T.cancel}
            </button>
            <button className="tf-btn" type="button" onClick={activate}>
              {shown?.isDraft ? T.activate : T.reactivate}
            </button>
          </>
        }
      >
        <p>{T.activateEffect}</p>
        {view?.imported && <p className="tf-we-warning">{ACTION_TEXTS.activateImported}</p>}
        {shown && shown.hosts.length > 0 ? (
          <>
            <p>{T.hostsSome}</p>
            <ul>
              {shown.hosts.map((host) => (
                <li key={host}>
                  <strong className="tf-mono">{host}</strong>
                </li>
              ))}
            </ul>
            <p>{T.hostsRisk}</p>
          </>
        ) : (
          <p>{T.hostsNone}</p>
        )}
        {shown?.hosted && <p className="tf-we-warning">{T.hostedRisk}</p>}
        <p>{T.activateUsage(view?.publishedForms.length ?? 0)}</p>
      </AccessibleDialog>
      <AccessibleDialog
        open={dialog === "disable"}
        onClose={() => setDialog(null)}
        labelledBy="disable-title"
        describedBy="disable-text"
        title={T.disableTitle(view?.name ?? "")}
        actions={
          <>
            <button className="tf-btn tf-btn-secondary" type="button" onClick={() => setDialog(null)}>
              {T.cancel}
            </button>
            <button className="tf-btn tf-btn-danger" type="button" onClick={disable}>
              {T.disable}
            </button>
          </>
        }
      >
        <p>{T.disableEffect}</p>
      </AccessibleDialog>
      <AccessibleDialog
        open={guard.leaving}
        onClose={guard.stay}
        labelledBy="leave-title"
        describedBy="leave-text"
        title={T.leaveTitle}
        actions={
          <>
            <button className="tf-btn" type="button" onClick={guard.stay}>
              {T.leaveStay}
            </button>
            <button className="tf-btn tf-btn-danger" type="button" onClick={guard.leave}>
              {T.leaveGo}
            </button>
          </>
        }
      >
        <p>{T.leaveText}</p>
      </AccessibleDialog>
    </ProblemsProvider>
  );
}

// Où en est le widget, en une phrase.
function Notice({ view, canWrite }: { view?: WidgetView; canWrite: boolean }) {
  if (!canWrite) return <p className="tf-we-notice">{T.readOnly}</p>;
  if (!view?.shown) return null;
  const { status, activeVersion, shown } = view;
  let text: string = T.neverActivated;
  if (!shown.isDraft) text = status === "DISABLED" ? `${T.frozenDisabled} ${T.frozen}` : T.frozen;
  else if (status === "DISABLED") text = T.draftOverDisabled;
  else if (activeVersion) text = T.draftOver(activeVersion);
  return <p className="tf-we-notice">{text}</p>;
}
