import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import ClosedNotice from "./ClosedNotice";

// L'état fermé rend le message comme nœud de texte : il ne peut pas être interprété comme HTML
// (pas de dangerouslySetInnerHTML) — un message contenant du HTML ou un script est échappé.
describe("ClosedNotice", () => {
  it("rend le message littéralement, jamais interprété comme HTML", () => {
    const message = '<script>alert("x")</script> & <b>gras</b> — \nretour à la ligne';
    const html = renderToStaticMarkup(createElement(ClosedNotice, { message }));

    expect(html).toContain("Formulaire fermé");
    // Le script et les balises ne survivent pas : ils sont échappés.
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<b>gras</b>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("&lt;b&gt;gras&lt;/b&gt;");
    // Le retour à la ligne est conservé (white-space: pre-wrap).
    expect(html).toContain("retour à la ligne");
  });

  it("affiche le contact seulement quand il est renseigné (A5, facultatif)", () => {
    const sansContact = renderToStaticMarkup(createElement(ClosedNotice, { message: "Fermé." }));
    expect(sansContact).not.toContain("Pour toute question");

    const avecContact = renderToStaticMarkup(
      createElement(ClosedNotice, { message: "Fermé.", contact: "contact@exemple.fr" }),
    );
    expect(avecContact).toContain("Pour toute question : contact@exemple.fr");

    // Un contact vide (ou réduit à des espaces) ne s'affiche pas.
    const contactVide = renderToStaticMarkup(createElement(ClosedNotice, { message: "Fermé.", contact: "   " }));
    expect(contactVide).not.toContain("Pour toute question");
  });
});
