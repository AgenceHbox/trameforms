"use client";

// Script de redimensionnement de la route d'intégration : annonce la hauteur du contenu à la page
// hôte (voir resizer.ts). Fichier servi par l'application (module du bundle, jamais inline), donc
// compatible avec une CSP sans 'unsafe-inline'. Seuls le type de message et la hauteur partent.

import { useEffect } from "react";
import { startResizer } from "./resizer";

export default function EmbedResizer() {
  useEffect(() => {
    // Page ouverte hors d'un cadre (aperçu, adresse tapée) : rien à annoncer.
    if (window.parent === window) return;
    const root = document.documentElement;
    return startResizer({
      parent: window.parent,
      // Hauteur du document, et non scrollHeight : celui-ci ne descend jamais sous la hauteur du
      // cadre, qui ne pourrait plus rétrécir (remerciement, étape plus courte).
      measure: () => root.getBoundingClientRect().height,
      observe: (callback) => {
        const observer = new ResizeObserver(callback);
        observer.observe(root);
        return observer;
      },
    });
  }, []);
  return null;
}
