import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { WidgetIcon } from "@/components/widget-icon";
import { frenchDateFormat } from "@/lib/date-format";
import { requireAction } from "@/lib/admin-dal";
import { adminPath } from "@/lib/admin-path";
import { can } from "@/lib/auth/authz";
import { adminTenantContext } from "@/lib/tenant/context";
import type { TenantContext } from "@/lib/tenant/types";
import type { WidgetCategory } from "@/lib/widgets/library";
import { getWidget, WidgetCommandError } from "@/lib/widgets/library-commands";
import { widgetAccess, widgetForms, type WidgetFormUse } from "@/lib/widgets/library-exchange";
import { WIDGET_CATEGORY_LABELS } from "@/lib/widgets/library-messages";
import { shippedWidgets } from "@/lib/widgets/shipped";
import AdminShell from "../../../shell";
import { ACCESS_TEXTS, CARD_TEXTS, LIBRARY_TEXTS, STATE_LABELS } from "../../library-texts";
import { widgetCategory, widgetState, type LibraryOrigin, type LibraryState } from "../../library-view";
import StateBadge from "../../StateBadge";
import WidgetAccessList from "../../WidgetAccessList";
import WidgetShowcase from "../../WidgetShowcase";
import WidgetActions from "./WidgetActions";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ key: string; slug?: string }> };

const dateFormat = frenchDateFormat({ dateStyle: "medium" });

async function findWidget(ctx: TenantContext, key: string) {
  try {
    return await getWidget(ctx, key);
  } catch (error) {
    if (error instanceof WidgetCommandError && error.code === "not_found") return null;
    throw error;
  }
}

export async function generateMetadata(props: Props) {
  const { key, slug } = await props.params;
  const session = await requireAction("widgets:read", slug);
  const name = shippedWidgets().find((widget) => widget.key === key)?.name ?? (await findWidget(adminTenantContext(session), key))?.name;
  return { title: name ?? LIBRARY_TEXTS.title };
}

export default async function WidgetPage(props: Props) {
  const { key, slug } = await props.params;
  const session = await requireAction("widgets:read", slug);
  const ctx = adminTenantContext(session);
  const home = adminPath(slug, "/widgets");
  const canWrite = can(session.role, "widgets:write");

  const shipped = shippedWidgets().find((widget) => widget.key === key);
  if (shipped) {
    return (
      <AdminShell session={session}>
        <Head home={home} name={shipped.name} summary={shipped.summary} icon={shipped.icon} state="shipped" />
        <p className="tf-widget-note">{CARD_TEXTS.shippedNote}</p>
        <Sheet author={shipped.author} category={shipped.category} origin="shipped" version={shipped.version} widgetKey={key} />
        <section className="tf-card-admin">
          <h2>{ACCESS_TEXTS.title}</h2>
          <WidgetAccessList access={widgetAccess(shipped, null)} />
        </section>
        <Uses uses={await widgetForms(ctx, "type", shipped.type)} formsHome={adminPath(slug, "/forms")} />
      </AdminShell>
    );
  }

  const widget = await findWidget(ctx, key);
  if (!widget) notFound();
  const uses = await widgetForms(ctx, "key", key);
  const { active, draft } = widget;
  const inService = widget.status === "ACTIVE";
  const imported = widget.origin === "IMPORTED";
  // Versions que l'on peut activer, avec ce qu'elles demandent : le brouillon, et la dernière version en
  // service d'un widget désactivé.
  const activable = [draft, inService ? null : active].flatMap((version) =>
    version ? [{ version: version.version, checksum: version.checksum, access: widgetAccess(version.manifest, version.source) }] : [],
  );
  const shown = [active, draft].flatMap((version) => (version ? [version] : []));

  return (
    <AdminShell session={session}>
      <Head home={home} name={widget.name} summary={widget.summary} icon={widget.icon} state={widgetState(widget)} />
      {imported && <p className="tf-widget-note">{CARD_TEXTS.importedNote}</p>}
      {widget.activeVersion && !active && (
        <p className="tf-alert" role="alert">
          {CARD_TEXTS.altered}
        </p>
      )}
      {widget.activeVersion && draft && <p className="tf-widget-note">{CARD_TEXTS.pending(draft.version)}</p>}
      <WidgetActions
        workspaceSlug={slug}
        home={home}
        widgetKey={key}
        name={widget.name}
        imported={imported}
        canWrite={canWrite}
        inService={inService}
        activable={activable}
        uses={uses}
      />
      <Sheet
        // L'auteur de la version affichée : une mise à jour importée change la fiche avant d'être activée.
        author={active?.manifest.author ?? widget.author}
        category={widgetCategory(widget.category)}
        origin={imported ? "imported" : "mine"}
        version={widget.activeVersion}
        widgetKey={key}
        description={widget.description}
      >
        <WidgetShowcase name={widget.name} presentation={widget} />
      </Sheet>
      {shown.map((version) => (
        <section key={version.id} className="tf-card-admin">
          <h2>{shown.length > 1 ? CARD_TEXTS.accessOf(version.version) : ACCESS_TEXTS.title}</h2>
          <WidgetAccessList access={widgetAccess(version.manifest, version.source)} />
        </section>
      ))}
      <Uses uses={uses} formsHome={adminPath(slug, "/forms")} />
      <section className="tf-card-admin">
        <h2>{CARD_TEXTS.versions}</h2>
        <ul className="tf-widget-list">
          {widget.versions.map(({ id, version, publishedAt, createdAt }) => (
            <li key={id}>
              <span>
                <strong>{version}</strong>{" "}
                <span className="tf-muted">
                  {!publishedAt
                    ? CARD_TEXTS.versionStates.draft
                    : version !== widget.activeVersion
                      ? CARD_TEXTS.versionStates.previous
                      : inService
                        ? CARD_TEXTS.versionStates.current
                        : CARD_TEXTS.versionStates.stopped}
                  {" · "}
                  {dateFormat.format(publishedAt ?? createdAt)}
                </span>
              </span>
              <a className="tf-btn tf-btn-secondary" href={`${home}/fiche/${encodeURIComponent(key)}/export?version=${version}`}>
                {CARD_TEXTS.exportVersion}
                <span className="tf-sr-only"> {version}</span>
              </a>
            </li>
          ))}
        </ul>
        <p className="tf-muted">{CARD_TEXTS.exportNote}</p>
      </section>
    </AdminShell>
  );
}

function Head({ home, name, summary, icon, state }: { home: string; name: string; summary: string; icon: string; state: LibraryState }) {
  return (
    <>
      <p>
        <Link href={home}>← {CARD_TEXTS.back}</Link>
      </p>
      <div className="tf-page-head tf-widget-title">
        <span className="tf-widget-icon">
          <WidgetIcon name={icon} size={26} />
        </span>
        <div>
          <h1>
            <bdi>{name}</bdi>
          </h1>
          <p className="tf-page-sub">
            <bdi>{summary}</bdi>
          </p>
        </div>
        <StateBadge state={state} label={STATE_LABELS[state]} />
      </div>
    </>
  );
}

type SheetProps = {
  author: string;
  category: WidgetCategory;
  origin: LibraryOrigin;
  version: string | null;
  widgetKey: string;
  // Absente pour un widget fourni : le contrat du dépôt n'a que la description courte.
  description?: string;
  children?: ReactNode;
};

function Sheet({ author, category, origin, version, widgetKey, description, children }: SheetProps) {
  return (
    <section className="tf-card-admin">
      <h2>{CARD_TEXTS.sheet}</h2>
      <dl className="tf-deflist">
        <dt>{CARD_TEXTS.author}</dt>
        <dd>
          <bdi>{author}</bdi>
        </dd>
        <dt>{CARD_TEXTS.version}</dt>
        <dd>{version ?? CARD_TEXTS.noVersion}</dd>
        <dt>{CARD_TEXTS.category}</dt>
        <dd>{WIDGET_CATEGORY_LABELS[category]}</dd>
        <dt>{CARD_TEXTS.origin}</dt>
        <dd>{CARD_TEXTS.origins[origin]}</dd>
        <dt>{CARD_TEXTS.key}</dt>
        <dd className="tf-mono">{widgetKey}</dd>
      </dl>
      {description !== undefined && (
        <>
          <h3 className="tf-widget-subtitle">{CARD_TEXTS.description}</h3>
          {description ? (
            <p className="tf-pre-wrap">
              <bdi>{description}</bdi>
            </p>
          ) : (
            <p className="tf-muted">{CARD_TEXTS.noDescription}</p>
          )}
        </>
      )}
      {children}
    </section>
  );
}

function Uses({ uses, formsHome }: { uses: WidgetFormUse[]; formsHome: string }) {
  return (
    <section className="tf-card-admin">
      <h2>{CARD_TEXTS.uses}</h2>
      {uses.length === 0 ? (
        <p className="tf-muted">{CARD_TEXTS.noUses}</p>
      ) : (
        <ul className="tf-widget-list">
          {uses.map((form) => (
            <li key={form.id}>
              <Link href={`${formsHome}/${form.id}`}>{form.title}</Link>
              <span className="tf-row-actions">
                {form.published && <span className="tf-badge tf-badge-published">{CARD_TEXTS.usePublished}</span>}
                {form.draft && <span className="tf-badge tf-badge-draft">{CARD_TEXTS.useDraft}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
