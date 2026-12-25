"use client";

// Navigation d'administration, piste C « Gazette » : rail étroit d'icônes avec libellé visible sous
// chaque icône (≥ 768 px), panneau latéral (Sheet) derrière le bouton « Menu » en dessous. Sept entrées
// (nav-model.ts) ; l'entrée courante porte aria-current (jamais devinée côté serveur : le chemin vient
// de usePathname). Les sous-pages d'Intégrations et de Réglages s'affichent en tête de page
// (AdminSectionNav), comme le « panneau contextuel » de la maquette.

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChartColumn, FileText, Inbox, Palette, Plug, Puzzle, Settings, type LucideIcon } from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { resolveNav, type NavKey, type NavModel } from "./nav-model";

const ICONS: Record<NavKey, LucideIcon> = {
  forms: FileText,
  submissions: Inbox,
  analytics: ChartColumn,
  widgets: Puzzle,
  integrations: Plug,
  appearance: Palette,
  settings: Settings,
};

// Rail (≥ 768 px) : icône de 22 px AU-DESSUS du libellé, qui passe à la ligne au lieu d'être tronqué
// (le nom accessible reste le libellé visible). En dessous, ligne classique dans le panneau.
const RAIL_ITEM =
  "tf-rail-item min-h-11 md:min-h-15 md:flex-col md:justify-center md:gap-1 md:px-0.5 md:py-2 md:text-center md:text-xs md:leading-tight md:[&_svg]:size-[22px] md:[&>span:last-child]:overflow-visible md:[&>span:last-child]:whitespace-normal md:[&>span:last-child]:text-clip";

/** Marque Trameforms : une feuille à trois lignes (le « tramé » du formulaire). */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false">
      <rect x="2" y="2" width="20" height="20" rx="5" fill="currentColor" />
      <path d="M7 8h10M7 12h10M7 16h6" stroke="var(--primary-foreground)" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export default function AdminNav({ model, footer }: { model: NavModel; footer?: React.ReactNode }) {
  const pathname = usePathname();
  const { setOpenMobile } = useSidebar();
  const { entries } = resolveNav(pathname, model);
  // Sur mobile, un lien suivi referme le panneau (sinon il reste ouvert par-dessus la nouvelle page).
  const close = () => setOpenMobile(false);

  return (
    <Sidebar className="tf-rail">
      <SidebarHeader className="tf-rail-header">
        <Link href={model.home} className="tf-rail-brand" aria-label="Trameforms, retour aux formulaires" onClick={close}>
          <BrandMark />
          <span className="tf-rail-brand-name">Trameforms</span>
        </Link>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <nav aria-label="Administration">
            <SidebarMenu>
              {entries.map((entry) => {
                const Icon = ICONS[entry.key];
                const body = (
                  <>
                    <Icon aria-hidden="true" />
                    <span>{entry.label}</span>
                  </>
                );
                return (
                  <SidebarMenuItem key={entry.key}>
                    {entry.href ? (
                      <SidebarMenuButton
                        className={RAIL_ITEM}
                        isActive={entry.current !== undefined}
                        render={<Link href={entry.href} aria-current={entry.current} onClick={close} />}
                      >
                        {body}
                      </SidebarMenuButton>
                    ) : (
                      <SidebarMenuButton
                        className={RAIL_ITEM}
                        render={<span aria-disabled="true" title={entry.hint} />}
                      >
                        <Icon aria-hidden="true" />
                        <span>
                          {entry.label}
                          <span className="sr-only"> ({entry.hint})</span>
                        </span>
                      </SidebarMenuButton>
                    )}
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </nav>
        </SidebarGroup>
      </SidebarContent>
      {footer ? <SidebarFooter className="tf-rail-footer md:hidden">{footer}</SidebarFooter> : null}
    </Sidebar>
  );
}

/** Sous-pages de la section courante (Intégrations, Réglages), en pilules en tête de page. */
export function AdminSectionNav({ model }: { model: NavModel }) {
  const pathname = usePathname();
  const { section } = resolveNav(pathname, model);
  if (!section || section.items.length < 2) return null;
  return (
    <nav className="tf-subnav" aria-label={section.label}>
      <ul>
        {section.items.map((item) => (
          <li key={item.href}>
            <Link href={item.href} aria-current={item.current ? "page" : undefined}>
              {item.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
