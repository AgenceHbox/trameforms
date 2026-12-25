import Link from "next/link";
import { getMode } from "@/lib/mode";
import { can } from "@/lib/auth/authz";
import { adminPath } from "@/lib/admin-path";
import { listMemberships, type AdminSession } from "@/lib/admin-dal";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { logout } from "./actions";
import WorkspaceSwitcher from "./workspace-switcher";
import AdminNav, { AdminSectionNav, BrandMark } from "./AdminNav";
import type { NavModel } from "./nav-model";
import QuotaAlertBanner from "./QuotaAlertBanner";

// Habillage des pages protégées (piste C « Gazette ») : rail de navigation à sept entrées (nav-model.ts)
// selon la matrice can(), barre haute (marque, espace, compte, déconnexion), sous-navigation de
// section. La garde d'accès n'est PAS ici (un layout/shell n'est pas re-rendu à chaque navigation) :
// chaque page appelle requireAdmin() elle-même, au plus près des données.
export default async function AdminShell({
  session,
  wide = false,
  children,
}: {
  session: AdminSession;
  /** Pages de liste : le contenu occupe les grands écrans. Lecture et réglages gardent la largeur courte. */
  wide?: boolean;
  children: React.ReactNode;
}) {
  const mode = getMode();
  const slug = mode === "saas" ? session.workspaceSlug : undefined;
  const memberships = mode === "saas" ? await listMemberships(session.userId) : [];
  const currentWorkspace = memberships.find((m) => m.workspace.slug === session.workspaceSlug)?.workspace.name;

  // Mêmes droits et mêmes adresses que la navigation précédente : seul le regroupement change.
  const settingsSlug = session.workspaceSlug;
  const visible = (items: Array<{ href: string; label: string; show: boolean }>) =>
    items.filter((i) => i.show).map(({ href, label }) => ({ href, label }));
  const model: NavModel = {
    home: adminPath(slug, ""),
    submissionsHome: adminPath(slug, "/submissions"),
    widgetsHome: adminPath(slug, "/widgets"),
    showSubmissions: can(session.role, "submissions:read"),
    showAppearance: can(session.role, "theme:manage"),
    integrations: visible([
      { href: "/admin/connexions", label: "Connexions", show: mode === "self-hosted" },
      { href: adminPath(settingsSlug, "/api-keys"), label: "Clés API", show: can(session.role, "api_keys:manage") },
      { href: adminPath(settingsSlug, "/webhooks"), label: "Webhooks", show: can(session.role, "webhooks:manage") },
      { href: adminPath(settingsSlug, "/domains"), label: "Domaines", show: mode === "saas" && can(session.role, "domains:manage") },
    ]),
    settings: visible([
      { href: adminPath(settingsSlug, "/members"), label: "Membres", show: can(session.role, "members:manage") },
      { href: adminPath(settingsSlug, "/privacy"), label: "Information des répondants", show: can(session.role, "privacy:manage") },
      { href: adminPath(settingsSlug, "/data"), label: "Données personnelles", show: can(session.role, "submissions:export") },
      { href: adminPath(settingsSlug, "/audit"), label: "Journal d'audit", show: can(session.role, "audit:read") },
      { href: adminPath(settingsSlug, "/plan"), label: "Plan & usage", show: mode === "saas" || can(session.role, "plan:manage") },
      { href: adminPath(settingsSlug, "/deletion"), label: "Supprimer l'espace", show: mode === "saas" && can(session.role, "workspace:delete") },
    ]),
  };

  // Compte : dans la barre haute à partir de 768 px, au pied du panneau de navigation en dessous.
  const account = (
    <div className="tf-account">
      {memberships.length > 1 && (
        <WorkspaceSwitcher
          current={session.workspaceSlug}
          memberships={memberships.map((m) => ({ slug: m.workspace.slug, name: m.workspace.name, role: m.role }))}
        />
      )}
      <span className="tf-admin-email">{session.email}</span>
      <Link className="tf-btn tf-btn-secondary" href="/admin/account">
        Mon compte
      </Link>
      <form action={logout}>
        <button type="submit" className="tf-btn tf-btn-secondary">
          Se déconnecter
        </button>
      </form>
    </div>
  );

  return (
    <SidebarProvider className="tf-shell" style={{ "--sidebar-width": "6rem" } as React.CSSProperties}>
      <a className="tf-skip" href="#contenu">
        Aller au contenu
      </a>
      <AdminNav model={model} footer={account} />
      <SidebarInset>
        <header className="tf-topbar">
          <SidebarTrigger className="tf-menu-toggle size-11 md:hidden" />
          <Link href={model.home} className="tf-topbar-brand">
            <BrandMark className="tf-topbar-mark md:hidden" />
            Trameforms
          </Link>
          {currentWorkspace && (
            <span className="tf-topbar-space" title={currentWorkspace}>
              {currentWorkspace}
            </span>
          )}
          <div className="tf-topbar-account">{account}</div>
        </header>
        <QuotaAlertBanner session={session} />
        <main id="contenu" className={wide ? "tf-admin-main tf-admin-main-wide" : "tf-admin-main"} tabIndex={-1}>
          <AdminSectionNav model={model} />
          {children}
        </main>
      </SidebarInset>
    </SidebarProvider>
  );
}
