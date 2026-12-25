import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import ThankYou from "./ThankYou";

const render = (props: Parameters<typeof ThankYou>[0]) => renderToStaticMarkup(createElement(ThankYou, props));

describe("ThankYou", () => {
  it("sans réglage : le remerciement seul, ni phrase vide ni récapitulatif", () => {
    const html = render({ message: null, delay: "   " });
    expect(html).toContain("Merci, votre demande est bien arrivée.");
    expect(html).not.toContain("tf-done-message");
    expect(html).not.toContain("tf-done-delay");
    expect(html).not.toContain("Récapitulatif");
  });

  it("affiche le message, le délai et le récapitulatif", () => {
    const html = render({
      message: "Première ligne\nSeconde ligne",
      delay: "Réponse sous 48 heures.",
      recap: [{ label: "Nom", value: "ZZTEST" }],
    });
    expect(html).toContain('<p class="tf-done-message">Première ligne\nSeconde ligne</p>');
    expect(html).toContain("Réponse sous 48 heures.");
    expect(html).toContain("<dt>Nom</dt><dd>ZZTEST</dd>");
  });

  it("le texte saisi n'est jamais interprété comme du HTML", () => {
    const html = render({ message: "<script>alert(1)</script>", delay: "<b>48 h</b>", recap: [{ label: "Nom", value: "<img src=x>" }] });
    expect(html).not.toMatch(/<script>|<b>|<img/);
    expect(html).toContain("&lt;script&gt;");
  });
});
