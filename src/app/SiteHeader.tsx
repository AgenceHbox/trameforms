"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

// En-tête de la landing (piste C « Gazette », Phase 3 lot 2) : bordure au défilement et
// menu mobile. Îlot client isolé ; le reste de la page est rendu côté serveur.
// `startHref` vient du serveur : /admin/signup en saas, /admin/login en auto-hébergé
// (l'inscription y répond 404 par conception, ADR 0001 §3).
export default function SiteHeader({ startHref }: { startHref: string }) {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const closeMenu = () => setOpen(false);

  return (
    <header className={scrolled ? "site-header is-scrolled" : "site-header"}>
      <div className="container site-header__in">
        <Link className="brand" href="/" aria-label="Trameforms, accueil">
          <svg aria-hidden="true">
            <use href="#i-logo" />
          </svg>
          Trameforms
        </Link>
        <nav className={open ? "site-nav is-open" : "site-nav"} id="site-nav" aria-label="Navigation principale">
          <a href="#trajet" onClick={closeMenu}>
            Le trajet
          </a>
          <a href="#outils" onClick={closeMenu}>
            Vos outils
          </a>
          <a href="#offres" onClick={closeMenu}>
            Offres
          </a>
          <a href="#questions" onClick={closeMenu}>
            Questions
          </a>
        </nav>
        <span className="spacer" />
        <Link className="btn btn--ghost hide-sm" href="/admin/login">
          Se connecter
        </Link>
        <Link className="btn btn--primary hide-sm" href={startHref}>
          Commencer
        </Link>
        <button
          className="btn btn--icon btn--ghost menu-btn"
          type="button"
          aria-expanded={open}
          aria-controls="site-nav"
          onClick={() => setOpen((v) => !v)}
        >
          <svg className="icon" aria-hidden="true">
            <use href="#i-menu" />
          </svg>
          <span className="sr-only">{open ? "Fermer le menu" : "Ouvrir le menu"}</span>
        </button>
      </div>
    </header>
  );
}
