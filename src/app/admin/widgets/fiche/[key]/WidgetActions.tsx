"use client";

// Actions de la fiche d'un widget, selon les droits. Activer et supprimer passent par une confirmation :
// la première montre ce que la version demande, la seconde explique un refus au lieu de le découvrir.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import type { WidgetAccess, WidgetFormUse } from "@/lib/widgets/library-exchange";
import AccessibleDialog from "../../../AccessibleDialog";
import { activateWidgetAction, deleteWidgetAction, disableWidgetAction, duplicateWidgetAction, type LibraryResult } from "../../library-actions";
import { ACCESS_TEXTS, ACTION_TEXTS, LIBRARY_TEXTS } from "../../library-texts";
import WidgetAccessList from "../../WidgetAccessList";

// `checksum` : empreinte du contenu dont `access` est tiré, renvoyée à l'activation.
type Activable = { version: string; checksum: string; access: WidgetAccess };
type Asked = { name: "activate"; target: Activable } | { name: "remove" } | null;

export default function WidgetActions({
  workspaceSlug,
  home,
  widgetKey,
  name,
  imported,
  canWrite,
  inService,
  activable,
  uses,
}: {
  workspaceSlug?: string;
  home: string;
  widgetKey: string;
  name: string;
  imported: boolean;
  canWrite: boolean;
  inService: boolean;
  activable: Activable[];
  uses: WidgetFormUse[];
}) {
  const router = useRouter();
  const id = useId();
  const [asked, setAsked] = useState<Asked>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, startTransition] = useTransition();
  const noticeRef = useRef<HTMLParagraphElement>(null);

  // Le bouton qui a déclenché l'action peut avoir disparu : le focus va au message, pas en haut de page.
  useEffect(() => {
    if (notice) noticeRef.current?.focus();
  }, [notice]);

  const sheet = (key: string) => `${home}/fiche/${encodeURIComponent(key)}`;
  const exportLink = (
    <a className="tf-btn tf-btn-secondary" href={`${sheet(widgetKey)}/export`}>
      {ACTION_TEXTS.export}
    </a>
  );
  const run = <T extends object>(action: () => Promise<LibraryResult<T>>, onDone: (result: T) => void) => {
    setNotice(null);
    startTransition(async () => {
      try {
        const result = await action();
        if (result.ok) onDone(result);
        else {
          setNotice({ ok: false, text: result.error });
          // Un refus vient souvent d'un changement fait ailleurs : la fiche se remet à jour sous le message,
          // et la prochaine confirmation montre le contenu actuel.
          router.refresh();
        }
      } catch {
        setNotice({ ok: false, text: ACTION_TEXTS.failed });
      }
      setAsked(null);
    });
  };

  if (!canWrite) {
    return (
      <section className="tf-card-admin" aria-label={ACTION_TEXTS.title}>
        <p>{LIBRARY_TEXTS.readOnly}</p>
        <div className="tf-row-actions">{exportLink}</div>
      </section>
    );
  }

  const blocking = uses.filter((form) => form.published);
  const drafts = uses.filter((form) => form.draft && !form.published);
  const disable = () => run(() => disableWidgetAction(workspaceSlug, widgetKey), () => setNotice({ ok: true, text: ACTION_TEXTS.disabled }));

  return (
    <section className="tf-card-admin" aria-label={ACTION_TEXTS.title}>
      {notice && (
        <p ref={noticeRef} tabIndex={-1} className={notice.ok ? "tf-alert tf-alert-ok" : "tf-alert"} role={notice.ok ? "status" : "alert"}>
          {notice.text}
        </p>
      )}
      <div className="tf-row-actions">
        {activable.map((target, index) => (
          <button key={target.version} type="button" className={index === 0 ? "tf-btn" : "tf-btn tf-btn-secondary"} disabled={busy} onClick={() => setAsked({ name: "activate", target })}>
            {ACTION_TEXTS.activate(target.version)}
          </button>
        ))}
        <Link className="tf-btn tf-btn-secondary" href={`${home}/${encodeURIComponent(widgetKey)}`}>
          {ACTION_TEXTS.edit}
        </Link>
        <button
          type="button"
          className="tf-btn tf-btn-secondary"
          disabled={busy}
          onClick={() => run(() => duplicateWidgetAction(workspaceSlug, widgetKey), (copy: { key: string }) => router.push(sheet(copy.key)))}
        >
          {ACTION_TEXTS.duplicate}
        </button>
        {exportLink}
        {inService && (
          <button type="button" className="tf-btn tf-btn-secondary" disabled={busy} onClick={disable}>
            {ACTION_TEXTS.disable}
          </button>
        )}
        <button type="button" className="tf-btn tf-btn-danger" disabled={busy} onClick={() => setAsked({ name: "remove" })}>
          {ACTION_TEXTS.remove}
        </button>
      </div>

      {asked?.name === "activate" && (
        <AccessibleDialog
          open
          onClose={() => setAsked(null)}
          labelledBy={`${id}-title`}
          describedBy={`${id}-body`}
          title={ACTION_TEXTS.activateTitle(name, asked.target.version)}
          actions={
            <>
              <button type="button" className="tf-btn tf-btn-secondary" onClick={() => setAsked(null)}>
                {ACTION_TEXTS.cancel}
              </button>
              <button
                type="button"
                className="tf-btn"
                disabled={busy}
                onClick={() => run(() => activateWidgetAction(workspaceSlug, widgetKey, asked.target.version, asked.target.checksum), () => setNotice({ ok: true, text: ACTION_TEXTS.activated }))}
              >
                {busy ? ACTION_TEXTS.busy : ACTION_TEXTS.activate(asked.target.version)}
              </button>
            </>
          }
        >
          <p>{ACTION_TEXTS.activateBody}</p>
          {imported && <p className="tf-widget-warning">{ACTION_TEXTS.activateImported}</p>}
          <h3 className="tf-widget-subtitle">{ACCESS_TEXTS.title}</h3>
          <WidgetAccessList access={asked.target.access} />
        </AccessibleDialog>
      )}

      {asked?.name === "remove" && (
        <AccessibleDialog
          open
          onClose={() => setAsked(null)}
          labelledBy={`${id}-title`}
          describedBy={`${id}-body`}
          title={blocking.length > 0 ? ACTION_TEXTS.removeBlockedTitle : ACTION_TEXTS.removeTitle(name)}
          actions={
            <>
              <button type="button" className="tf-btn tf-btn-secondary" onClick={() => setAsked(null)}>
                {blocking.length > 0 ? ACTION_TEXTS.close : ACTION_TEXTS.cancel}
              </button>
              {blocking.length === 0 ? (
                <button type="button" className="tf-btn tf-btn-danger" disabled={busy} onClick={() => run(() => deleteWidgetAction(workspaceSlug, widgetKey), () => router.push(home))}>
                  {busy ? ACTION_TEXTS.busy : ACTION_TEXTS.remove}
                </button>
              ) : (
                inService && (
                  <button type="button" className="tf-btn" disabled={busy} onClick={disable}>
                    {ACTION_TEXTS.disable}
                  </button>
                )
              )}
            </>
          }
        >
          {blocking.length > 0 ? (
            <>
              <p>{ACTION_TEXTS.removeBlockedBody}</p>
              <FormNames forms={blocking} />
              {inService && <p>{ACTION_TEXTS.removeBlockedHint}</p>}
            </>
          ) : (
            <>
              <p>{ACTION_TEXTS.removeBody}</p>
              {drafts.length > 0 && (
                <>
                  <p>{ACTION_TEXTS.removeDrafts}</p>
                  <FormNames forms={drafts} />
                </>
              )}
            </>
          )}
        </AccessibleDialog>
      )}
    </section>
  );
}

function FormNames({ forms }: { forms: WidgetFormUse[] }) {
  return (
    <ul>
      {forms.map((form) => (
        <li key={form.id}>{form.title}</li>
      ))}
    </ul>
  );
}
