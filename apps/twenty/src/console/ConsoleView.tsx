import { useCallback, useEffect, useState } from 'react';

import { FormEditorTab } from 'src/console/FormEditorTab';
import { MappingTab } from 'src/console/MappingTab';
import type { FormDetail, WidgetOffer } from 'src/console/types';
import { Btn, PrefixedStyle, Section, styles, type Translate } from 'src/console/ui';
import { ConsoleError } from 'src/lib/console-error';
import { readLibrary } from 'src/lib/form-editor/library';

// Console Trameforms dans Twenty : lister, créer, renommer, construire le formulaire VISUELLEMENT
// (glisser-déposer, onglet Éditeur), régler les correspondances CRM (onglet Correspondances),
// publier, dépublier, restaurer, voir les soumissions et relancer les transmissions en échec —
// le tout via l'API d'écriture v1, sans JSON brut dans le parcours normal (l'édition avancée
// reste dans l'admin Trameforms). Tous les textes passent par t() (source anglaise, catalogues
// locales/*.json).
//
// La vue est indépendante de l'hôte : le composant front Twenty (src/front-components/
// trameforms-console.tsx) lui injecte le traducteur de l'hôte et l'appel API (src/lib/
// console-client, qui part vers la route authentifiée POST /s/trameforms/api de l'app via
// RestApiClient — la clé API Trameforms ne quitte jamais le serveur). Les tests injectent un
// appel factice en mémoire.

export type ConsoleApi = (action: string, params?: Record<string, unknown>) => Promise<unknown>;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function unwrapData<T>(body: unknown): T {
  if (isObject(body) && 'data' in body) return (body as { data: T }).data;
  throw new ConsoleError('invalid_upstream_response', 0);
}

// Textes d'erreur : codes stables de la route et de l'API v1 traduits ; à défaut, le code brut.
function errorText(t: Translate, code: string): string {
  switch (code) {
    case 'no_host_token':
      return t('Twenty did not provide a session token: reload the page.');
    case 'network_error':
      return t('Network error: the request did not reach Twenty.');
    case 'console_not_configured':
      return t('Console not configured: set the Trameforms instance URL and API key in the app settings.');
    case 'trameforms_unreachable':
      return t('The Trameforms instance is unreachable.');
    case 'invalid_upstream_response':
      return t('The Trameforms instance returned an unreadable response.');
    case 'unknown_action':
      return t('Unknown action.');
    case 'invalid_body':
      return t('Invalid request.');
    case 'invalid_slug':
      return t('Invalid slug: lowercase letters, digits and dashes only (80 characters max).');
    case 'invalid_title':
      return t('Invalid title: 2 to 120 characters.');
    case 'invalid_schema':
      return t('Invalid schema: expected a JSON object.');
    case 'invalid_draft_id':
      return t('Invalid draft identifier.');
    case 'invalid_mapping':
      return t('Invalid mapping: expected a JSON object, or null to remove it.');
    case 'invalid_delivery_id':
      return t('Invalid delivery identifier.');
    case 'invalid_id':
      return t('Invalid identifier.');
    case 'params_too_large':
      return t('Request too large (1 MB max).');
    case 'slug_taken':
      return t('This slug is already taken.');
    case 'draft_id_required':
      return t('A draft is already open: reload it before saving.');
    case 'stale_draft':
      return t('This draft is stale: reload it before saving.');
    case 'no_draft':
      return t('No draft is open.');
    case 'not_published':
      return t('This form has never been published.');
    case 'empty_form':
      return t('The draft is empty: add at least one field.');
    case 'widget_not_reviewed':
      return t('The form widget has not been reviewed.');
    case 'widget_not_available':
      return t(
        'A library widget prevents publishing: it is disabled or deleted, is there twice when only one is allowed, or sits in a data table. Fix it or remove it, then publish again.',
      );
    case 'code_not_allowed':
      return t('Executable code is refused by the API.');
    case 'not_failed':
      return t('This delivery is not failed: nothing to retry.');
    case 'rate_limited':
      return t('Too many writes: wait a minute before retrying.');
    case 'quota_exceeded':
      return t('The plan quota is reached.');
    default:
      return code;
  }
}

function statusText(t: Translate, status: string | undefined): string {
  switch (status) {
    case 'draft':
      return t('Draft');
    case 'published':
      return t('Published');
    case 'archived':
      return t('Archived');
    default:
      return status ?? '—';
  }
}

type FormRow = { slug: string; title: string; status?: string; publicPath?: string | null; updatedAt?: string };
type SubmissionRow = { id: string; createdAt: string; data: Record<string, unknown> };
type DeliveryRow = { id: string; form: string; status: string; attempts: number; responseCode: number | null; createdAt: string };
type Tab = 'editor' | 'mapping' | 'submissions' | 'deliveries';

export function ConsoleView({ t, callApi }: { t: Translate; callApi: ConsoleApi }) {
  const [forms, setForms] = useState<FormRow[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<FormDetail | null>(null);
  const [mappingData, setMappingData] = useState<{ mapping: unknown; revision: number } | null>(null);
  const [titleText, setTitleText] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newSlug, setNewSlug] = useState('');
  const [submissions, setSubmissions] = useState<SubmissionRow[] | null>(null);
  const [deliveries, setDeliveries] = useState<DeliveryRow[] | null>(null);
  const [tab, setTab] = useState<Tab>('editor');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Rechargement demandé aux onglets (après publication, dépublication, restauration) : un
  // simple enregistrement ne recharge jamais, l'accusé `saved` suffit.
  const [reloadToken, setReloadToken] = useState(0);
  // Travail non enregistré remonté par les onglets (montés en permanence) : toute action qui
  // le jetterait demande confirmation en nommant la perte.
  const [editorDirty, setEditorDirty] = useState(false);
  const [mappingDirty, setMappingDirty] = useState(false);
  // Modules extra de l'instance et widgets de sa bibliothèque. Une version plus ancienne de
  // Trameforms n'a pas cette liste, ou l'a sans bibliothèque : aucun n'est alors proposé, sans
  // message d'erreur.
  const [widgetOffer, setWidgetOffer] = useState<WidgetOffer | null>(null);
  useEffect(() => {
    callApi('widgets.list')
      .then((body) => {
        const list = unwrapData<unknown>(body);
        if (!Array.isArray(list)) return;
        setWidgetOffer({ types: list.map((widget) => widget?.type), library: readLibrary(list) });
      })
      .catch(() => undefined);
  }, [callApi]);
  const [pendingDiscard, setPendingDiscard] = useState<{ run: () => void } | null>(null);

  const fail = useCallback(
    (caught: unknown) => {
      setNotice(null);
      if (caught instanceof ConsoleError) setError(errorText(t, caught.code));
      else setError(t('Unexpected error.'));
    },
    [t],
  );

  const run = useCallback(
    async (action: () => Promise<void>, success?: string) => {
      setBusy(true);
      setError(null);
      setNotice(null);
      try {
        await action();
        if (success) setNotice(success);
      } catch (caught) {
        fail(caught);
      } finally {
        setBusy(false);
      }
    },
    [fail],
  );

  // Exécute l'action directement s'il n'y a rien à perdre, sinon demande confirmation en
  // nommant ce qui serait perdu.
  const guardDiscard = (action: () => void) => {
    if (!editorDirty && !mappingDirty) {
      action();
      return;
    }
    setPendingDiscard({ run: action });
  };

  const loadForms = useCallback(async () => {
    const body = await callApi('forms.list');
    const data = unwrapData<FormRow[]>(body);
    setForms(Array.isArray(data) ? data : []);
  }, [callApi]);

  // Recharge le formulaire ouvert sans changer d'onglet ni toucher à l'état des onglets.
  const loadDetail = useCallback(
    async (slug: string) => {
      const [draftBody, mappingBody, submissionsBody, deliveriesBody] = await Promise.all([
        callApi('draft.get', { slug }),
        callApi('mapping.get', { slug }),
        callApi('submissions.list', { slug }),
        callApi('deliveries.list', { form: slug }),
      ]);
      const detailData = unwrapData<FormDetail>(draftBody);
      const mappingResult = unwrapData<{ mapping: unknown; revision: number }>(mappingBody);
      const submissionsData = unwrapData<SubmissionRow[]>(submissionsBody);
      const deliveriesData = unwrapData<DeliveryRow[]>(deliveriesBody);
      setDetail(detailData);
      setMappingData(mappingResult);
      setTitleText(detailData.title);
      setSubmissions(Array.isArray(submissionsData) ? submissionsData : []);
      setDeliveries(Array.isArray(deliveriesData) ? deliveriesData : []);
    },
    [callApi],
  );

  const openForm = useCallback(
    async (slug: string) => {
      await loadDetail(slug);
      setSelected(slug);
      setTab('editor');
      setEditorDirty(false);
      setMappingDirty(false);
      setPendingDiscard(null);
    },
    [loadDetail],
  );

  const backToForms = () => {
    setSelected(null);
    setDetail(null);
    setEditorDirty(false);
    setMappingDirty(false);
    setPendingDiscard(null);
    void run(async () => loadForms());
  };

  useEffect(() => {
    void run(async () => loadForms());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const createForm = () =>
    run(async () => {
      const body = await callApi('forms.create', {
        title: newTitle,
        ...(newSlug.trim() ? { slug: newSlug.trim() } : {}),
      });
      const created = unwrapData<{ slug: string }>(body);
      setNewTitle('');
      setNewSlug('');
      await loadForms();
      await openForm(created.slug);
    }, t('Form created.'));

  // Renommer ne recharge pas le formulaire : ni perte de changements, ni retour forcé à
  // l'onglet Éditeur.
  const renameForm = () =>
    run(async () => {
      if (!selected) return;
      await callApi('forms.rename', { slug: selected, title: titleText });
      setDetail((current) => (current ? { ...current, title: titleText } : current));
      await loadForms();
    }, t('Title saved.'));

  // Enregistrement du brouillon depuis l'éditeur visuel (le schéma vient de l'état de
  // l'éditeur). Rend le brouillon stocké (id + schéma relu) en cas de succès, null en cas
  // d'échec : l'éditeur accuse réception lui-même (`saved`) sans recharger, pour ne pas
  // écraser ce qui a été tapé pendant l'appel.
  const saveDraftSchema = async (schema: unknown): Promise<{ id: string; schema: unknown } | null> => {
    if (!selected || !detail) return null;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const body = await callApi('draft.save', {
        slug: selected,
        schema,
        ...(detail.draft ? { draftId: detail.draft.id } : {}),
      });
      const saved = unwrapData<{ draft: { id: string; version: number; schema: unknown } }>(body);
      setDetail((current) => (current ? { ...current, draft: saved.draft } : current));
      setNotice(t('Draft saved.'));
      return { id: saved.draft.id, schema: saved.draft.schema };
    } catch (caught) {
      fail(caught);
      return null;
    } finally {
      setBusy(false);
    }
  };

  // Publie le brouillon DÉSIGNÉ (celui que l'éditeur vient d'enregistrer s'il avait des
  // changements), puis recharge le formulaire et demande à l'éditeur de se recharger.
  const publishForm = async (draftId: string): Promise<void> => {
    if (!selected) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await callApi('forms.publish', { slug: selected, draftId });
      await loadForms();
      await loadDetail(selected);
      setReloadToken((n) => n + 1);
      setNotice(t('Form published.'));
    } catch (caught) {
      fail(caught);
    } finally {
      setBusy(false);
    }
  };

  const unpublishForm = () =>
    guardDiscard(() => {
      void run(async () => {
        if (!selected) return;
        await callApi('forms.unpublish', { slug: selected });
        await loadForms();
        await loadDetail(selected);
        setReloadToken((n) => n + 1);
      }, t('Form unpublished.'));
    });

  const restoreForm = () =>
    guardDiscard(() => {
      void run(async () => {
        if (!selected) return;
        await callApi('forms.restore', { slug: selected });
        await loadForms();
        await loadDetail(selected);
        setReloadToken((n) => n + 1);
      }, t('Form restored.'));
    });

  // Enregistrement des correspondances depuis l'onglet dédié. Rend true en cas de succès :
  // l'onglet fait avancer sa référence sans recharger (ce qui a changé pendant l'appel
  // reste « non enregistré »).
  const saveMapping = async (mapping: unknown | null): Promise<boolean> => {
    if (!selected) return false;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const body = await callApi('mapping.set', { slug: selected, mapping });
      const saved = unwrapData<{ mapping: unknown; revision: number }>(body);
      setMappingData({ mapping: saved.mapping, revision: saved.revision });
      setNotice(t('Mapping saved.'));
      return true;
    } catch (caught) {
      fail(caught);
      return false;
    } finally {
      setBusy(false);
    }
  };

  // Relancer une transmission ne recharge que les transmissions : ni perte, ni changement
  // d'onglet.
  const retryDelivery = (id: string) =>
    run(async () => {
      await callApi('deliveries.retry', { id });
      if (!selected) return;
      const body = await callApi('deliveries.list', { form: selected });
      const data = unwrapData<DeliveryRow[]>(body);
      setDeliveries(Array.isArray(data) ? data : []);
    }, t('Delivery queued for retry.'));

  const tabs: { id: Tab; label: string }[] = [
    { id: 'editor', label: t('Editor') },
    { id: 'mapping', label: t('CRM mapping') },
    { id: 'submissions', label: t('Submissions') },
    { id: 'deliveries', label: t('Deliveries') },
  ];

  return (
    <div style={styles.page}>
      <PrefixedStyle />
      <div style={styles.row}>
        <h2 style={styles.title}>{t('Trameforms console')}</h2>
        <Btn disabled={busy} onClick={() => void run(async () => loadForms())}>
          {t('Refresh')}
        </Btn>
      </div>
      {error ? <div style={styles.error} role="alert">{error}</div> : null}
      {notice ? <div style={styles.notice} role="status">{notice}</div> : null}

      {selected && detail ? (
        <div style={styles.section}>
          <div style={styles.row}>
            <Btn onClick={() => guardDiscard(backToForms)}>{t('Back to forms')}</Btn>
            <strong>{detail.title}</strong>
            <span style={styles.muted}>
              {detail.slug} · {statusText(t, detail.status)}
              {detail.publicPath ? ` · ${detail.publicPath}` : ''}
            </span>
          </div>

          {pendingDiscard ? (
            <div style={{ ...styles.section, borderColor: '#b42318' }} role="alert">
              <div style={styles.error}>{t('Discard unsaved changes?')}</div>
              <div style={styles.muted}>
                {editorDirty && mappingDirty
                  ? t('The unsaved changes in the form editor and in the CRM mapping will be lost.')
                  : editorDirty
                    ? t('The unsaved changes in the form editor will be lost.')
                    : t('The unsaved changes in the CRM mapping will be lost.')}
              </div>
              <div style={styles.row}>
                <Btn
                  primary
                  onClick={() => {
                    const action = pendingDiscard.run;
                    setPendingDiscard(null);
                    action();
                  }}
                >
                  {t('Discard changes')}
                </Btn>
                <Btn onClick={() => setPendingDiscard(null)}>{t('Keep editing')}</Btn>
              </div>
            </div>
          ) : null}

          <div style={styles.row}>
            <input style={styles.input} value={titleText} onChange={(event) => setTitleText(event.target.value)} placeholder={t('Title')} aria-label={t('Title')} />
            <Btn disabled={busy} onClick={() => void renameForm()}>
              {t('Save title')}
            </Btn>
            <Btn disabled={busy || detail.status !== 'published'} onClick={() => void unpublishForm()}>
              {t('Unpublish')}
            </Btn>
            <Btn disabled={busy || detail.status !== 'archived'} onClick={() => void restoreForm()}>
              {t('Restore')}
            </Btn>
          </div>

          <div style={styles.row} role="tablist" aria-label={t('Form sections')}>
            {tabs.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={tab === item.id}
                className="trameforms-btn"
                style={{
                  ...styles.button,
                  ...(tab === item.id ? { borderColor: '#1f2933', fontWeight: 600, background: '#f2f4f7' } : {}),
                }}
                onClick={() => setTab(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>

          {/* Onglets ÉDITEUR et CORRESPONDANCES montés en permanence (masqués, pas démontés) :
              leur état survive aux changements d'onglet. */}
          <div hidden={tab !== 'editor'}>
            <FormEditorTab
              key={detail.slug}
              t={t}
              detail={detail}
              busy={busy}
              reloadToken={reloadToken}
              onSaveDraft={saveDraftSchema}
              onPublish={publishForm}
              onDirtyChange={setEditorDirty}
              widgetOffer={widgetOffer}
            />
          </div>
          <div hidden={tab !== 'mapping'}>
            {mappingData ? (
              <MappingTab
                key={detail.slug}
                t={t}
                detail={detail}
                mapping={mappingData.mapping}
                revision={mappingData.revision}
                busy={busy}
                onSave={saveMapping}
                onDirtyChange={setMappingDirty}
              />
            ) : null}
          </div>
          {tab === 'submissions' ? (
            <Section labelledBy="trameforms-submissions-title">
              <h3 id="trameforms-submissions-title" style={styles.subtitle}>
                {t('Submissions')}
              </h3>
              {submissions && submissions.length > 0 ? (
                <table style={styles.table}>
                  <tbody>
                    {submissions.slice(0, 20).map((submission) => (
                      <tr key={submission.id}>
                        <td style={styles.cell}>{submission.createdAt}</td>
                        <td style={styles.cell}>{submission.id}</td>
                        <td style={{ ...styles.cell, ...styles.muted }}>{JSON.stringify(submission.data).slice(0, 120)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div style={styles.muted}>{t('No submission.')}</div>
              )}
            </Section>
          ) : null}
          {tab === 'deliveries' ? (
            <Section labelledBy="trameforms-deliveries-title">
              <h3 id="trameforms-deliveries-title" style={styles.subtitle}>
                {t('Failed deliveries')}
              </h3>
              {deliveries && deliveries.length > 0 ? (
                <table style={styles.table}>
                  <tbody>
                    {deliveries.slice(0, 20).map((delivery) => (
                      <tr key={delivery.id}>
                        <td style={styles.cell}>{delivery.createdAt}</td>
                        <td style={styles.cell}>{delivery.id}</td>
                        <td style={styles.cell}>
                          {t('attempts')} {delivery.attempts}
                          {delivery.responseCode ? ` · HTTP ${delivery.responseCode}` : ''}
                        </td>
                        <td style={styles.cell}>
                          <Btn disabled={busy} onClick={() => void retryDelivery(delivery.id)}>
                            {t('Retry')}
                          </Btn>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div style={styles.muted}>{t('No failed delivery.')}</div>
              )}
            </Section>
          ) : null}
        </div>
      ) : (
        <>
          <Section labelledBy="trameforms-new-title">
            <h3 id="trameforms-new-title" style={styles.subtitle}>
              {t('New form')}
            </h3>
            <div style={styles.row}>
              <input style={styles.input} value={newTitle} onChange={(event) => setNewTitle(event.target.value)} placeholder={t('Title')} aria-label={t('Title')} />
              <input style={styles.input} value={newSlug} onChange={(event) => setNewSlug(event.target.value)} placeholder={t('Slug (optional)')} aria-label={t('Slug (optional)')} />
              <Btn primary disabled={busy || newTitle.trim().length < 2} onClick={() => void createForm()}>
                {t('Create')}
              </Btn>
            </div>
          </Section>

          <Section labelledBy="trameforms-forms-title">
            <h3 id="trameforms-forms-title" style={styles.subtitle}>
              {t('Forms')}
            </h3>
            {forms === null ? (
              <div style={styles.muted}>{t('Loading…')}</div>
            ) : forms.length === 0 ? (
              <div style={styles.muted}>{t('No form yet.')}</div>
            ) : (
              <table style={styles.table}>
                <tbody>
                  {forms.map((form) => (
                    <tr key={form.slug}>
                      <td style={styles.cell}>{form.title}</td>
                      <td style={styles.cell}>{form.slug}</td>
                      <td style={styles.cell}>{statusText(t, form.status)}</td>
                      <td style={styles.cell}>
                        <Btn disabled={busy} onClick={() => guardDiscard(() => void run(async () => openForm(form.slug)))}>
                          {t('Open')}
                        </Btn>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Section>
        </>
      )}
    </div>
  );
}
