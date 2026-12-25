"use client";

// Écran « Relier les réponses au CRM » : fine couche d'affichage. Toute la logique (catalogue,
// propositions, contrôles et messages, aperçu ZZTEST, JSON produit) vient du module pur partagé
// avec l'app Twenty (`@/lib/twenty-mapping` → `apps/twenty/src/lib/mapping-editor.ts`).

import { useActionState, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { loadTwentyCatalog, saveCrmMapping, type FormState } from "../../actions";
import {
  buildMapping,
  catalogFor,
  editorIssues,
  ENTITIES,
  entityLabel,
  humanizeMappingErrors,
  mappingToJson,
  overwriteChoices,
  parseMapping,
  previewMapping,
  RECOMMENDED_MATCH,
  sampleSubmission,
  selectedPaths,
  stateFromMapping,
  targetLabel,
  targetName,
  targetOptionsFromDescribe,
  tMappingFr,
  type EditorState,
  type Entity,
  type FormField,
  type OverwritePolicy,
  type TargetOption,
} from "@/lib/twenty-mapping";

type Props = {
  workspaceSlug?: string;
  formId: string;
  fields: FormField[];
  initialMapping: unknown;
  revision: number;
  configured: boolean;
  connectionsHref: string | null;
};

type CatalogLoad = { status: "loading" } | { status: "ready" } | { status: "error"; reason: string; message: string };

export default function MappingEditor({ workspaceSlug, formId, fields, initialMapping, revision, configured, connectionsHref }: Props) {
  const initial = useMemo(() => parseMapping(initialMapping).mapping, [initialMapping]);
  const [catalog, setCatalog] = useState<TargetOption[]>(() => catalogFor(initial));
  // Catalogue chargé depuis l'app Twenty (crm.describe) : base des destinations proposées. Vide tant
  // qu'il n'est pas chargé — l'éditeur n'est rendu qu'à l'état « ready », jamais sur une liste en dur.
  const [baseCatalog, setBaseCatalog] = useState<TargetOption[]>([]);
  const [catalogLoad, setCatalogLoad] = useState<CatalogLoad>(() => (configured ? { status: "loading" } : { status: "ready" }));
  const [state, setState] = useState<EditorState>(() => stateFromMapping(initial, fields));
  const [jsonOverride, setJsonOverride] = useState<string | null>(null);
  const [showProblems, setShowProblems] = useState(false);
  const problemsRef = useRef<HTMLDivElement>(null);
  const [result, action, pending] = useActionState<FormState, FormData>(saveCrmMapping.bind(null, workspaceSlug, formId), undefined);

  // Catalogue chargé depuis l'app Twenty (crm.describe) : la base des destinations proposées est le
  // résultat de la requête, complété des champs personnalisés du mapping déjà enregistré.
  const fetchCatalog = () => {
    setCatalogLoad({ status: "loading" });
    void (async () => {
      const result = await loadTwentyCatalog(workspaceSlug);
      if (result.ok) {
        const base = targetOptionsFromDescribe(result.catalog);
        setBaseCatalog(base);
        setCatalog(catalogFor(initial, base));
        setCatalogLoad({ status: "ready" });
      } else {
        setCatalogLoad({ status: "error", reason: result.reason, message: result.message });
      }
    })();
  };

  useEffect(() => {
    if (!configured) return;
    let cancelled = false;
    (async () => {
      const result = await loadTwentyCatalog(workspaceSlug);
      if (cancelled) return;
      if (result.ok) {
        const base = targetOptionsFromDescribe(result.catalog);
        setBaseCatalog(base);
        setCatalog(catalogFor(initial, base));
        setCatalogLoad({ status: "ready" });
      } else {
        setCatalogLoad({ status: "error", reason: result.reason, message: result.message });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [configured, workspaceSlug, initial]);

  const built = buildMapping(state, catalog);
  const json = jsonOverride ?? mappingToJson(built);
  const validation = parseMapping(json);
  const issues = jsonOverride === null ? editorIssues(tMappingFr, state, catalog, fields) : [];
  const errors = [
    ...issues.filter((issue) => issue.level === "error").map((issue) => issue.message),
    // Les erreurs du format ne doublent pas un contrôle déjà expliqué par l'éditeur.
    ...(issues.some((issue) => issue.level === "error") ? [] : humanizeMappingErrors(tMappingFr, validation.errors, catalog)),
  ];
  const warnings = issues.filter((issue) => issue.level === "warning").map((issue) => issue.message);
  const sample = useMemo(() => sampleSubmission(fields), [fields]);
  const preview = previewMapping(tMappingFr, jsonOverride === null ? built : validation.mapping, fields, sample, catalog);

  if (!configured) {
    return (
      <p className="tf-alert" role="status">
        Le connecteur Twenty n’est pas encore configuré : les correspondances ne peuvent pas être réglées.{" "}
        {connectionsHref ? <a href={connectionsHref}>Configurer la connexion à Twenty</a> : "Demandez à l’administrateur de configurer la connexion."}
      </p>
    );
  }
  if (fields.length === 0) {
    return <p className="tf-help">Ajoutez des questions au formulaire pour pouvoir les relier au CRM.</p>;
  }
  if (catalogLoad.status === "loading") {
    return (
      <p className="tf-help" role="status">
        Chargement des champs du CRM…
      </p>
    );
  }
  if (catalogLoad.status === "error") {
    return (
      <div className="tf-alert" role="alert">
        <p>{catalogLoad.message}</p>
        {catalogLoad.reason !== "update_required" && (
          <button type="button" className="tf-btn-secondary" onClick={fetchCatalog}>
            Réessayer
          </button>
        )}
      </div>
    );
  }

  const edit = (update: (current: EditorState) => EditorState) => {
    setJsonOverride(null);
    setState(update);
  };
  const setRow = (key: string, patch: { target?: string; overwrite?: OverwritePolicy }) =>
    edit((current) => {
      const row = { ...current.rows[key], ...patch };
      // Nouvelle destination : la transformation suit le champ choisi (minuscules pour l'e-mail…).
      if (patch.target !== undefined) delete row.transform;
      return { ...current, rows: { ...current.rows, [key]: row } };
    });

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    if (errors.length === 0) return;
    event.preventDefault();
    setShowProblems(true);
    requestAnimationFrame(() => problemsRef.current?.focus());
  };

  const applyJsonToTable = () => {
    if (!validation.mapping) return;
    setCatalog(catalogFor(validation.mapping, baseCatalog));
    setState(stateFromMapping(validation.mapping, fields));
    setJsonOverride(null);
  };

  return (
    <form action={action} onSubmit={onSubmit} className="tf-mapping-editor" noValidate>
      <input type="hidden" name="mapping" value={json} />
      <p className="tf-help">
        Pour chaque question, choisissez le champ de Twenty qu’elle remplit. Les propositions automatiques peuvent être
        corrigées. Révision enregistrée : {revision}.
      </p>

      {showProblems && errors.length > 0 && (
        <div className="tf-alert" role="alert" tabIndex={-1} ref={problemsRef}>
          <p>Corrigez ces points avant d’enregistrer :</p>
          <ul>{errors.map((message) => <li key={message}>{message}</li>)}</ul>
        </div>
      )}
      {result?.error && <p className="tf-alert" role="alert">{result.error}</p>}
      <p className={result?.message ? "tf-alert tf-alert-ok" : "tf-sr-only"} role="status">{result?.message ?? ""}</p>

      <div className="tf-table-wrap">
        <table>
          <caption className="tf-sr-only">Correspondance entre les questions du formulaire et les champs de Twenty</caption>
          <thead>
            <tr>
              <th scope="col">Question du formulaire</th>
              <th scope="col">Remplir dans le CRM</th>
              <th scope="col">Si la fiche existe déjà</th>
            </tr>
          </thead>
          <tbody>
            {fields.map((field) => {
              const row = state.rows[field.key];
              const hasTarget = Boolean(row?.target);
              return (
                <tr key={field.key}>
                  <th scope="row">
                    {field.label}
                    <small>{field.type || "texte"}</small>
                  </th>
                  <td>
                    <label className="tf-sr-only" htmlFor={`crm-target-${field.key}`}>Champ du CRM rempli par « {field.label} »</label>
                    <select
                      className="tf-input"
                      id={`crm-target-${field.key}`}
                      value={row?.target ?? ""}
                      onChange={(event) => setRow(field.key, { target: event.target.value })}
                    >
                      <option value="">Ne pas copier</option>
                      {ENTITIES.map((entity) => (
                        <optgroup key={entity} label={entityLabel(tMappingFr, entity)}>
                          {catalog.filter((option) => option.entity === entity).map((option) => (
                            <option key={option.id} value={option.id}>{tMappingFr(option.label, { path: option.path })}</option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </td>
                  <td>
                    <label className="tf-sr-only" htmlFor={`crm-overwrite-${field.key}`}>Si la fiche existe déjà, pour « {field.label} »</label>
                    <select
                      className="tf-input"
                      id={`crm-overwrite-${field.key}`}
                      value={row?.overwrite ?? "ifEmpty"}
                      disabled={!hasTarget}
                      onChange={(event) => setRow(field.key, { overwrite: event.target.value as OverwritePolicy })}
                    >
                      {overwriteChoices(tMappingFr).map((choice) => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
                    </select>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="tf-help">
        {overwriteChoices(tMappingFr).map((choice) => `« ${choice.label} » ${choice.hint}`).join(" ; ")}.
      </p>

      {state.kept.length > 0 && (
        <section aria-labelledby="crm-kept-title">
          <h3 id="crm-kept-title">Correspondances conservées hors du tableau</h3>
          <ul>
            {state.kept.map((kept, index) => (
              <li key={`${kept.entity}-${kept.path}`}>
                {kept.reason === "missing_question" ? `Question supprimée « ${kept.rule.from} »` : `« ${fields.find((f) => f.key === kept.rule.from)?.label ?? kept.rule.from} »`}
                {" → "}{targetLabel(tMappingFr, catalog, kept.entity, kept.path)}{" "}
                <button
                  type="button"
                  className="tf-btn-secondary"
                  onClick={() => edit((current) => ({ ...current, kept: current.kept.filter((_, i) => i !== index) }))}
                >
                  Retirer<span className="tf-sr-only"> la correspondance vers {targetLabel(tMappingFr, catalog, kept.entity, kept.path)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <fieldset>
        <legend>Retrouver une fiche existante par</legend>
        <div className="tf-mapping-options">
          {ENTITIES.map((entity) => (
            <MatchSelect
              key={entity}
              entity={entity}
              paths={selectedPaths(state, catalog, entity)}
              value={state.match[entity]}
              label={(path) => targetName(tMappingFr, catalog, entity, path)}
              onChange={(value) => edit((current) => ({ ...current, match: { ...current.match, [entity]: value } }))}
            />
          ))}
        </div>
        <p className="tf-help">
          Sans valeur pour cette clé, aucune fiche n’est créée ni modifiée. Le nom d’une Entreprise n’est pas une clé
          fiable : deux entreprises peuvent porter le même nom.
        </p>
      </fieldset>

      <label className="tf-check">
        <input type="checkbox" checked={state.note} onChange={(event) => edit((current) => ({ ...current, note: event.target.checked }))} />
        Ajouter une note avec toutes les réponses
      </label>
      {selectedPaths(state, catalog, "company").length > 0 && selectedPaths(state, catalog, "person").length > 0 && (
        <label className="tf-check">
          <input type="checkbox" checked={state.linkPerson} onChange={(event) => edit((current) => ({ ...current, linkPerson: event.target.checked }))} />
          Rattacher la Personne à son Entreprise
        </label>
      )}

      {warnings.length > 0 && (
        <div className="tf-alert" role="note">
          <ul>{warnings.map((message) => <li key={message}>{message}</li>)}</ul>
        </div>
      )}

      <section className="tf-mapping-preview" aria-labelledby="crm-preview-title" aria-live="polite">
        <h3 id="crm-preview-title">Résultat attendu, sur une réponse d’exemple ZZTEST</h3>
        <p>{preview.summary}</p>
        {preview.entities.map((entity) => (
          <div className="tf-table-wrap" key={entity.entity}>
            <table>
              <caption>
                {entity.title} retrouvée par {entity.matchLabel.slice(entity.title.length + 3)} :{" "}
                {entity.matchValue ?? "valeur absente, aucune fiche ne serait écrite"}
              </caption>
              <thead>
                <tr>
                  <th scope="col">Champ</th>
                  <th scope="col">Question</th>
                  <th scope="col">Valeur écrite</th>
                  <th scope="col">Si la fiche existe</th>
                </tr>
              </thead>
              <tbody>
                {entity.lines.map((line) => (
                  <tr key={line.target}>
                    <th scope="row">{line.target}</th>
                    <td>{line.question}</td>
                    <td>{line.value ?? "(vide)"}</td>
                    <td>{line.overwrite}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
        {preview.note && <p>Note ajoutée : « {preview.note.replace("{form.title}", "titre du formulaire")} ».</p>}
      </section>

      <details>
        <summary>Voir le format technique (pour l’opérateur)</summary>
        <label htmlFor="crm-mapping-json">Correspondances au format JSON</label>
        <textarea
          className="tf-input tf-mapping-json"
          id="crm-mapping-json"
          rows={16}
          spellCheck={false}
          value={json}
          onChange={(event) => setJsonOverride(event.target.value)}
          aria-invalid={validation.errors.length > 0}
          aria-describedby="crm-mapping-json-state"
        />
        <p id="crm-mapping-json-state" className="tf-help">
          {validation.errors.length > 0
            ? humanizeMappingErrors(tMappingFr, validation.errors, catalog).join(" ")
            : jsonOverride !== null
              ? "Format valide. Le tableau ci-dessus est ignoré tant que ce texte est modifié."
              : "Format valide, accepté par l’app Twenty. Vide : aucune correspondance."}
        </p>
        {jsonOverride !== null && (
          <button type="button" className="tf-btn-secondary" onClick={applyJsonToTable} disabled={validation.errors.length > 0}>
            Reprendre ce format dans le tableau
          </button>
        )}
      </details>

      <button className="tf-btn" type="submit" disabled={pending} aria-disabled={pending}>
        {pending ? "Enregistrement…" : "Enregistrer les correspondances"}
      </button>
    </form>
  );
}

function MatchSelect({ entity, paths, value, label, onChange }: {
  entity: Entity;
  paths: string[];
  value: string;
  label: (path: string) => string;
  onChange: (value: string) => void;
}) {
  const id = `crm-match-${entity}`;
  const disabled = paths.length === 0;
  return (
    <div className="tf-field">
      <label htmlFor={id}>{entityLabel(tMappingFr, entity)}</label>
      <select className="tf-input" id={id} value={paths.includes(value) ? value : ""} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
        <option value="">{disabled ? "Aucun champ rempli" : "Choisir une clé"}</option>
        {paths.map((path) => (
          <option key={path} value={path}>
            {label(path)}{path === RECOMMENDED_MATCH[entity] ? " (conseillé)" : entity === "company" && path === "name" ? " (risque de doublon)" : ""}
          </option>
        ))}
      </select>
    </div>
  );
}
