import React from 'react';
import { confirmAction, formatDateTime, onAccountChange } from '@timon/ui';
import { callApi, failureOf, formPath, t } from '../i18n.js';
import { createField } from '../model/fields.js';
import { isRecord } from '../model/schema.js';
import { EditorView, publicUrl } from './EditorView.jsx';
import { Icon } from './icons.jsx';
import { Notice } from './Notice.jsx';

/** @typedef {import('@timon-ai/sdk').ClientContext} ClientContext */

const STATUS_LABELS = { draft: 'page.statusDraft', published: 'page.statusPublished', archived: 'page.statusArchived' };

/** Title only: Trameforms derives the link from it, and the editor takes over. */
function CreateForm({ ctx, onCreated }) {
  const id = React.useId();
  const [title, setTitle] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [failure, setFailure] = React.useState('');

  const create = async (event) => {
    event.preventDefault();
    const trimmed = title.trim();
    if (trimmed.length < 2 || trimmed.length > 120) {
      setFailure(t('page.createTooShort'));
      return;
    }
    setBusy(true);
    setFailure('');
    const result = await callApi(ctx, 'forms', 'POST', {
      title: trimmed,
      schema: { display: 'form', components: [createField('submit', t)] },
    });
    setBusy(false);
    if (result.failure) setFailure(result.failure.message);
    else onCreated(result.data.slug);
  };

  return (
    <form className="tfx-create" onSubmit={(event) => void create(event)}>
      <h2>{t('page.createTitle')}</h2>
      <div className="tfx-field">
        <label htmlFor={id}>{t('page.createLabel')}</label>
        <div className="tfx-create-row">
          <input
            id={id}
            className="tfx-input"
            autoComplete="off"
            placeholder={t('page.createPlaceholder')}
            value={title}
            aria-invalid={failure !== ''}
            aria-describedby={failure ? `${id}-error` : undefined}
            onChange={(event) => setTitle(event.target.value)}
          />
          <button type="submit" className="tfx-btn tfx-btn-main" disabled={busy || title.trim() === ''}>
            {t(busy ? 'page.creating' : 'page.createButton')}
          </button>
        </div>
        {failure ? <p id={`${id}-error`} role="alert" className="tfx-required">{failure}</p> : null}
      </div>
    </form>
  );
}

function FormRow({ form, instanceUrl, onOpen, onResponses, onUnpublish }) {
  const url = publicUrl(instanceUrl, form.publicPath);
  const status = STATUS_LABELS[form.status];
  return (
    <li className="tfx-row">
      <div className="tfx-row-main">
        <strong>{form.title}</strong>
        <p className="tfx-muted tfx-small">
          {status ? <><span className="tfx-status" data-status={form.status}>{t(status)}</span>{' · '}</> : null}
          {t('page.updated', { date: formatDateTime(form.updatedAt) })}
        </p>
      </div>
      <div className="tfx-actions">
        {url ? <a className="tfx-btn" href={url} target="_blank" rel="noopener noreferrer">{t('page.openPublicPage')}</a> : null}
        {form.status === 'published' ? <button type="button" className="tfx-btn" onClick={onUnpublish}>{t('page.unpublish')}</button> : null}
        <button type="button" className="tfx-btn" onClick={onResponses}>{t('page.responses')}</button>
        <button type="button" className="tfx-btn" onClick={onOpen}>{t('page.edit')}</button>
      </div>
    </li>
  );
}

const MAX_ANSWER = 400;

/** An answer as text: a ticked list, a yes/no, or the value itself. */
function answerText(value) {
  if (value === null || value === undefined || value === '') return t('page.emptyValue');
  if (typeof value === 'boolean') return t(value ? 'page.yes' : 'page.no');
  if (Array.isArray(value)) return value.length === 0 ? t('page.emptyValue') : value.map(answerText).join(', ');
  if (isRecord(value)) {
    const entries = Object.entries(value);
    if (entries.length > 0 && entries.every(([, item]) => typeof item === 'boolean')) {
      return entries.filter(([, item]) => item).map(([key]) => key).join(', ') || t('page.emptyValue');
    }
    return entries.map(([key, item]) => `${key}: ${answerText(item)}`).join('\n');
  }
  const text = String(value);
  return text.length > MAX_ANSWER ? `${text.slice(0, MAX_ANSWER)}…` : text;
}

function ResponsesView({ ctx, form, onBack }) {
  const [responses, setResponses] = React.useState(/** @type {any[] | null} */ (null));
  const [failure, setFailure] = React.useState('');
  React.useEffect(() => {
    let active = true;
    void callApi(ctx, formPath(form.slug, '/submissions')).then((result) => {
      if (!active) return;
      if (result.failure) setFailure(result.failure.message);
      else setResponses(Array.isArray(result.data) ? result.data : []);
    });
    return () => {
      active = false;
    };
  }, [ctx, form.slug]);
  return (
    <div className="tfx-wrap">
      <div><button type="button" className="tfx-btn" onClick={onBack}><Icon name="back" />{t('page.backToForms')}</button></div>
      <h1>{form.title}</h1>
      {failure ? <Notice kind="error" text={failure} /> : null}
      {!responses && !failure ? <p role="status">{t('page.loading')}</p> : null}
      {responses?.length === 0 ? <p className="tfx-muted">{t('page.noSubmissions')}</p> : null}
      {responses?.map((response) => (
        <article key={response.id} className="tfx-create">
          <h2>{t('page.submissionDate', { date: formatDateTime(response.createdAt) })}</h2>
          <dl className="tfx-answers">
            {Object.entries(response.data ?? {}).filter(([key]) => key !== 'submit').map(([key, value]) => (
              <React.Fragment key={key}><dt>{key}</dt><dd>{answerText(value)}</dd></React.Fragment>
            ))}
          </dl>
        </article>
      ))}
    </div>
  );
}

/** @param {{ ctx: ClientContext }} props */
export function FormsPage({ ctx }) {
  const [status, setStatus] = React.useState(/** @type {any} */ (null));
  const [forms, setForms] = React.useState(/** @type {any[] | null} */ (null));
  const [readOnly, setReadOnly] = React.useState(false);
  const [failure, setFailure] = React.useState('');
  const [notice, setNotice] = React.useState('');
  const [view, setView] = React.useState(/** @type {{ name: 'list' | 'editor' | 'responses', form?: any }} */ ({ name: 'list' }));

  const loadForms = React.useCallback(async () => {
    setFailure('');
    let result = await callApi(ctx, 'forms?status=all');
    // Without forms:write, the key still lists what is published.
    const limited = result.failure?.code === 'http_403';
    if (limited) result = await callApi(ctx, 'forms');
    setReadOnly(limited);
    if (result.failure) setFailure(result.failure.message);
    else setForms(Array.isArray(result.data) ? result.data : []);
  }, [ctx]);

  const loadStatus = React.useCallback(async () => {
    setFailure('');
    const result = await callApi(ctx, 'status');
    if (result.failure) {
      setFailure(result.failure.message);
      return;
    }
    setStatus(result.data);
    if (result.data.configured) await loadForms();
  }, [ctx, loadForms]);

  React.useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  // Another account signs in: what the previous one saw (forms, connection)
  // must not stay on screen. The host re-reads the connection on each request.
  React.useEffect(
    () =>
      onAccountChange(() => {
        setStatus(null);
        setForms(null);
        setFailure('');
        setNotice('');
        setView({ name: 'list' });
        void loadStatus();
      }),
    [loadStatus],
  );

  const backToList = () => {
    setView({ name: 'list' });
    setNotice('');
    void loadForms();
  };

  const unpublish = async (form) => {
    const yes = await confirmAction({
      title: t('page.unpublishTitle', { title: form.title }),
      description: t('page.unpublishHint'),
      confirmLabel: t('page.unpublish'),
      destructive: true,
    });
    if (!yes) return;
    setNotice('');
    const result = await callApi(ctx, formPath(form.slug, '/unpublish'), 'POST');
    if (result.failure) {
      setFailure(result.failure.message);
      return;
    }
    await loadForms();
    setNotice(t('page.unpublished', { title: form.title }));
  };

  if (view.name === 'editor') {
    return <EditorView key={view.form.slug} ctx={ctx} slug={view.form.slug} instanceUrl={status.instanceUrl} onClose={backToList} />;
  }
  if (view.name === 'responses') return <ResponsesView ctx={ctx} form={view.form} onBack={backToList} />;

  const configured = status?.configured === true;
  return (
    <div className="tfx-wrap">
      <header>
        <h1>{t('page.title')}</h1>
        <p className="tfx-muted">{t('page.subtitle')}</p>
      </header>
      {failure ? (
        <Notice kind="error" text={failure}>
          <button type="button" className="tfx-btn" onClick={() => void (configured ? loadForms() : loadStatus())}>{t('page.retry')}</button>
        </Notice>
      ) : null}
      {notice ? <Notice kind="done" text={notice} /> : null}
      {!status && !failure ? <p role="status">{t('page.loading')}</p> : null}
      {status && !configured ? (
        <Notice stacked text={t('page.notConfigured')}>
          <p className="tfx-muted">
            {status.code ? failureOf({ code: status.code }, 400).message : t('page.notConfiguredHint')}
          </p>
          {status.legacy ? <p className="tfx-muted">{t('page.legacyHint')}</p> : null}
          {typeof status.connectUrl === 'string' ? (
            <p>
              <a className="tfx-btn" href={status.connectUrl}>
                {t('page.openConnectionSettings')}
              </a>
            </p>
          ) : null}
        </Notice>
      ) : null}
      {configured && !readOnly ? <CreateForm ctx={ctx} onCreated={(slug) => setView({ name: 'editor', form: { slug } })} /> : null}
      {configured && readOnly ? <Notice text={t('page.publishedOnly')} /> : null}
      {configured && forms ? (
        <section className="tfx-stack">
          <h2>{t('page.forms')}</h2>
          {forms.length === 0 ? (
            <div className="tfx-empty">
              <strong>{t('page.noForms')}</strong>
              <span className="tfx-muted">{t('page.noFormsHint')}</span>
            </div>
          ) : (
            <ul className="tfx-rows">
              {forms.map((form) => (
                <FormRow
                  key={form.slug}
                  form={form}
                  instanceUrl={status.instanceUrl}
                  onOpen={() => setView({ name: 'editor', form })}
                  onResponses={() => setView({ name: 'responses', form })}
                  onUnpublish={() => void unpublish(form)}
                />
              ))}
            </ul>
          )}
        </section>
      ) : null}
    </div>
  );
}
