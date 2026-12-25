import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { frenchDateFormat } from "@/lib/date-format";
import { currentSessionTokenHash, getUser, listMemberships } from "@/lib/admin-dal";
import { adminPath } from "@/lib/admin-path";
import { can } from "@/lib/auth/authz";
import { SESSION_IDLE_MS } from "@/lib/auth/session";
import { getMode } from "@/lib/mode";
import type { Metric } from "@/lib/quotas";
import { tenantDb } from "@/lib/tenant/db";
import { defaultContext } from "@/lib/tenant/types";
import AuthCard from "../AuthCard";
import AdminShell from "../shell";
import GaugeRow from "../UsageGauge";
import ApiKeysPanel from "../w/[slug]/api-keys/ApiKeysPanel";
import AccountPanel from "./AccountPanel";
import ProfileForm from "./ProfileForm";
import SecurityPanel, { type SessionRow } from "./SecurityPanel";
import { loadAccountSpace, resolveAccountSpace } from "./space";

export const dynamic = "force-dynamic";

export const metadata = { title: "Mon compte" };

const ROLE_LABEL = { OWNER: "Propriétaire", ADMIN: "Administrateur", EDITOR: "Éditeur", VIEWER: "Lecture seule" } as const;

const METRIC_LABEL: Record<Metric, string> = {
  forms: "Formulaires",
  submissions: "Réponses (mois en cours)",
  storage_bytes: "Pièces jointes",
  members: "Membres",
  apiKeys: "Clés API",
  webhookEndpoints: "Adresses de réception (webhooks)",
};

const dateFormat = frenchDateFormat({ dateStyle: "long" });
const dateTimeFormat = frenchDateFormat({ dateStyle: "short", timeStyle: "short" });
const formatMegabytes = (bytes: number) =>
  `${(bytes / (1024 * 1024)).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} Mo`;

// Compte et sessions encore valables (ni expirées, ni inactives depuis plus de 12 h).
async function loadAccount(userId: string) {
  const now = new Date();
  const currentHash = await currentSessionTokenHash();
  const [user, sessions] = await tenantDb(defaultContext(), (db) =>
    Promise.all([
      db.user.findUniqueOrThrow({ where: { id: userId }, select: { createdAt: true } }),
      db.session.findMany({
        where: { userId, expiresAt: { gt: now }, lastSeenAt: { gt: new Date(now.getTime() - SESSION_IDLE_MS) } },
        orderBy: { lastSeenAt: "desc" },
      }),
    ]),
  );
  const rows: SessionRow[] = sessions.map((session) => ({
    id: session.id,
    createdAt: dateTimeFormat.format(session.createdAt),
    lastSeenAt: dateTimeFormat.format(session.lastSeenAt),
    expiresAt: dateTimeFormat.format(session.expiresAt),
    current: session.tokenHash === currentHash,
  }));
  return { createdAt: user.createdAt, sessions: rows };
}

// « Mon compte » est indépendant de l'espace (un `User` traverse les appartenances) : la session est
// résolue par `getUser()`, sans segment d'espace. Seules les clés API et l'usage appartiennent à un
// espace : `?espace=<slug>` le désigne, `resolveAccountSpace()` vérifie l'appartenance (404 sinon) et
// le rôle décide de ce qui est lu. En saas comme en self-hosted, la page vit sous `/admin/account`.
export default async function AccountPage(props: PageProps<"/admin/account">) {
  const user = await getUser();
  if (!user) redirect("/admin/login");

  const { espace } = await props.searchParams;
  const memberships = await listMemberships(user.userId);
  const resolution = await resolveAccountSpace(memberships, typeof espace === "string" && espace ? espace : undefined);
  if (resolution.status === "forbidden") notFound();

  const session = resolution.status === "ok" ? resolution.session : null;
  const [account, space] = await Promise.all([loadAccount(user.userId), session ? loadAccountSpace(session) : null]);
  const spaceName = memberships.find((m) => m.workspace.id === session?.workspaceId)?.workspace.name;
  const activeSpaces = getMode() === "saas" ? memberships.filter((m) => m.workspace.status === "ACTIVE") : [];

  const sections = (
    <>
      <nav className="tf-subnav" aria-label="Sections du compte">
        <ul>
          <li><a href="#profil">Profil</a></li>
          <li><a href="#securite">Mot de passe et sécurité</a></li>
          {session && <li><a href="#cles-api">Clés API</a></li>}
          {session && <li><a href="#usage">Usage</a></li>}
          <li><a href="#donnees">Vos données</a></li>
        </ul>
      </nav>

      <section id="profil" className="tf-account-section" aria-labelledby="profil-titre">
        <h2 id="profil-titre">Profil</h2>
        <div className="tf-card-admin">
          <dl className="tf-deflist">
            <dt>Adresse e-mail</dt>
            <dd>{user.email}</dd>
            <dt>Compte créé le</dt>
            <dd>{dateFormat.format(account.createdAt)}</dd>
            <dt>{memberships.length > 1 ? "Espaces" : "Espace"}</dt>
            <dd>
              {memberships.length === 0
                ? "Aucun"
                : memberships.map((m) => `${m.workspace.name} (${ROLE_LABEL[m.role]})`).join(", ")}
            </dd>
          </dl>
        </div>
        <div className="tf-card-admin">
          <h3>Changer d&rsquo;adresse e-mail</h3>
          <ProfileForm email={user.email} />
        </div>
      </section>

      <section id="securite" className="tf-account-section" aria-labelledby="securite-titre">
        <h2 id="securite-titre">Mot de passe et sécurité</h2>
        <SecurityPanel sessions={account.sessions} />
      </section>

      {session && space && (
        <>
          {activeSpaces.length > 1 && (
            <nav className="tf-subnav" aria-label="Espace affiché pour les clés API et l'usage">
              <ul>
                {activeSpaces.map((m) => (
                  <li key={m.workspace.id}>
                    <Link
                      href={`/admin/account?espace=${m.workspace.slug}#cles-api`}
                      aria-current={m.workspace.id === session.workspaceId ? "page" : undefined}
                    >
                      {m.workspace.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          )}

          <section id="cles-api" className="tf-account-section" aria-labelledby="cles-api-titre">
            <h2 id="cles-api-titre">Clés API</h2>
            <p className="tf-muted">
              Clés de l&rsquo;espace «&nbsp;{spaceName}&nbsp;», communes à ses administrateurs.
            </p>
            {space.keys ? (
              // `key` : un secret affiché une seule fois ne doit pas survivre au changement d'espace.
              <ApiKeysPanel key={session.workspaceId} workspaceSlug={session.workspaceSlug} keys={space.keys} />
            ) : (
              <div className="tf-card-admin">
                <p className="tf-muted">
                  Votre rôle ({ROLE_LABEL[session.role]}) ne permet pas de gérer les clés de cet espace. Adressez-vous à
                  son propriétaire ou à un administrateur.
                </p>
              </div>
            )}
          </section>

          <section id="usage" className="tf-account-section" aria-labelledby="usage-titre">
            <h2 id="usage-titre">Usage</h2>
            <p className="tf-muted">Ce que consomme l&rsquo;espace «&nbsp;{spaceName}&nbsp;».</p>
            <div className="tf-card-admin">
              {space.usage ? (
                <>
                  <p className="tf-muted">Plan : {space.usage.planName}</p>
                  <div className="tf-gauges">
                    {space.usage.gauges.map((gauge) => (
                      <GaugeRow
                        key={gauge.metric}
                        label={METRIC_LABEL[gauge.metric]}
                        gauge={gauge}
                        format={gauge.metric === "storage_bytes" ? formatMegabytes : undefined}
                      />
                    ))}
                  </div>
                </>
              ) : (
                <p className="tf-muted">Le plan de cet espace est inconnu : son usage ne peut pas être affiché.</p>
              )}
              {can(session.role, "plan:manage") && (
                <p className="tf-card-foot">
                  <Link href={adminPath(session.workspaceSlug, "/plan")}>Voir le plan de l&rsquo;espace</Link>
                </p>
              )}
            </div>
          </section>
        </>
      )}

      <section id="donnees" className="tf-account-section" aria-labelledby="donnees-titre">
        <h2 id="donnees-titre">Vos données</h2>
        <AccountPanel />
      </section>
    </>
  );

  // Sans espace utilisable, la coque (navigation d'un espace) n'a pas de sens : carte seule.
  if (!session) {
    return (
      <AuthCard title="Mon compte" sub={user.email} width="xwide">
        {sections}
        <p className="tf-muted tf-card-foot">
          <Link href="/admin">← Retour à l&rsquo;administration</Link>
        </p>
      </AuthCard>
    );
  }

  return (
    <AdminShell session={session}>
      <div className="tf-page-head">
        <div>
          <h1>Mon compte</h1>
          <p className="tf-page-sub">{user.email}</p>
        </div>
      </div>
      {sections}
    </AdminShell>
  );
}
