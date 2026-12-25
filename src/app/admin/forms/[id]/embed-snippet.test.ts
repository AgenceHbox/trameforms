import { describe, expect, it } from "vitest";
import { buildEmbedSnippet, EMBED_INITIAL_HEIGHT, embedUrl } from "./embed-snippet";

describe("embedUrl", () => {
  it("encode l'identifiant comme segment d'URL et retire la barre oblique finale de l'origine", () => {
    expect(embedUrl("https://forms.zztest.fr", "contact")).toBe("https://forms.zztest.fr/embed/contact");
    expect(embedUrl("https://forms.zztest.fr/", "contact")).toBe("https://forms.zztest.fr/embed/contact");
    expect(embedUrl("https://forms.zztest.fr", "a b&c")).toBe("https://forms.zztest.fr/embed/a%20b%26c");
  });
});

describe("buildEmbedSnippet", () => {
  it("génère un iframe responsive /embed/<slug> avec un titre lisible", () => {
    const snippet = buildEmbedSnippet({
      origin: "https://forms.zztest.fr",
      slug: "contact-zztest",
      title: "Contact ZZTEST",
    });
    expect(snippet).toContain('src="https://forms.zztest.fr/embed/contact-zztest"');
    expect(snippet).toContain('title="Contact ZZTEST"');
    expect(snippet).toContain("width:100%");
    expect(snippet).toContain(`height:${EMBED_INITIAL_HEIGHT}px`);
    expect(snippet).toContain("trameforms:resize");
  });

  it("garde le cadre en clair chez un visiteur en mode sombre", () => {
    const snippet = buildEmbedSnippet({ origin: "https://forms.zztest.fr", slug: "contact", title: "Contact" });
    expect(snippet).toMatch(/<iframe [^>]*style="[^"]*;color-scheme:light"/);
  });

  it("échappe le titre et l'identifiant pour le contexte d'attribut HTML", () => {
    const snippet = buildEmbedSnippet({
      origin: "https://forms.zztest.fr",
      slug: 'contact&x"<y>',
      title: `A & B <C> "D" 'E'`,
    });
    expect(snippet).toContain('src="https://forms.zztest.fr/embed/contact%26x%22%3Cy%3E"');
    expect(snippet).toContain('title="A &amp; B &lt;C&gt; &quot;D&quot; &#39;E&#39;"');
  });

  it("retombe sur un titre par défaut si le titre est vide", () => {
    const snippet = buildEmbedSnippet({ origin: "https://forms.zztest.fr", slug: "contact", title: "   " });
    expect(snippet).toContain('title="Formulaire en ligne"');
  });

  it("plafonne la hauteur annoncée par la page intégrée dans le script d'écoute", () => {
    const snippet = buildEmbedSnippet({ origin: "https://forms.zztest.fr", slug: "contact", title: "Contact" });
    expect(snippet).toMatch(/height > 20000/);
  });

  it("résout le cadre par sa fenêtre, pas par frameElement (null en cross-origin)", () => {
    const snippet = buildEmbedSnippet({ origin: "https://forms.zztest.fr", slug: "contact", title: "Contact" });
    // `frameElement` est inaccessible hors même origine : l'extrait doit retrouver l'iframe en
    // comparant sa fenêtre à `event.source`, sinon la hauteur n'est jamais ajustée en intégration.
    expect(snippet).not.toContain("frameElement");
    expect(snippet).toContain("contentWindow");
    expect(snippet).toContain("event.source");
  });
});
