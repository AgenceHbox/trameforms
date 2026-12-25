// Politique de sécurité des pages : chaque service déclaré par un widget est autorisé, rien d'autre, et
// aucun fichier de déploiement ne la remplace.

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import { config, proxy } from "@/proxy";
import { rechercheAdresseUrl } from "./adresse";
import { googleMapsScriptUrl, nominatimReverseUrl, osmTileUrl } from "./carte";
import { googlePlacesScriptUrl } from "./geocomplete";
import { pageContentSecurityPolicy, registryHosts } from "./page-csp";
import type { WidgetManifest } from "./widgets/manifest";
import { loadWidgetRegistry } from "./widgets/registry";

const directives = (csp: string) => Object.fromEntries(csp.split("; ").map((part) => [part.split(" ")[0], part.split(" ").slice(1)]));
const csp = directives(pageContentSecurityPolicy());

// Une adresse passe-t-elle ? (hôte exact, sous-domaine « *. », ou schéma seul)
const allows = (sources: string[], url: string) => {
  const { protocol, host } = new URL(url);
  return sources.some((source) => source === protocol || source === `${protocol}//${host}` || (source.startsWith(`${protocol}//*.`) && host.endsWith(source.slice(protocol.length + 3))));
};

const widget = (hosts: string[]) => ({ manifest: { permissions: [{ id: "network:fetch", hosts, raison: "ZZTEST" }] } as unknown as WidgetManifest });

describe("pageContentSecurityPolicy", () => {
  it("autorise l'hôte de chaque manifeste du registre, toutes versions", () => {
    const hosts = registryHosts(loadWidgetRegistry());
    expect(hosts.length).toBeGreaterThan(0);
    for (const { id, version, manifest } of loadWidgetRegistry()) {
      for (const host of manifest.permissions.flatMap((permission) => permission.hosts ?? [])) {
        expect(csp["connect-src"], `${id}@${version}`).toContain(`https://${host}`);
      }
    }
  });

  it("autorise les adresses réellement appelées par les widgets", () => {
    expect(allows(csp["connect-src"], rechercheAdresseUrl("ZZTEST"))).toBe(true);
    expect(allows(csp["connect-src"], nominatimReverseUrl(48, 2))).toBe(true);
    expect(allows(csp["img-src"], osmTileUrl(12, 1, 1)!)).toBe(true);
    expect(allows(csp["script-src"], googleMapsScriptUrl("ZZTEST"))).toBe(true);
    expect(allows(csp["script-src"], googlePlacesScriptUrl("ZZTEST"))).toBe(true);
  });

  it("n'ouvre ni les scripts ni les connexions à tout le monde, et n'est pas intégrable", () => {
    for (const name of ["script-src", "connect-src"]) {
      expect(csp[name]).not.toContain("https:");
      expect(csp[name]).not.toContain("http:");
      expect(csp[name]).not.toContain("*");
      expect(allows(csp[name], "https://zztest.example/")).toBe(false);
    }
    expect(csp["frame-ancestors"]).toEqual(["'none'"]);
    expect(csp["object-src"]).toEqual(["'none'"]);
  });

  it("n'ajoute Google que si un widget le déclare, et écarte un hôte mal formé", () => {
    const own = directives(pageContentSecurityPolicy([widget(["api.zztest.example", "a;script-src *", "*"])]));
    expect(own["connect-src"]).toEqual(["'self'", "https://api.zztest.example"]);
    expect(own["script-src"].join(" ")).not.toContain("google");
    expect(own["style-src"]).toEqual(["'self'", "'unsafe-inline'"]);
  });
});

describe("proxy", () => {
  const policy = (pathname: string) => proxy(new NextRequest(`https://forms.example.test${pathname}`)).headers.get("content-security-policy");

  it("pose la politique des pages sur l'accueil, les formulaires et l'administration", () => {
    for (const pathname of ["/", "/f/contact", "/admin", "/admin/forms/1", "/admin/w/zztest/widgets"]) {
      expect(policy(pathname), pathname).toBe(pageContentSecurityPolicy());
    }
  });

  it("laisse la leur à /embed et aux cadres de widgets", () => {
    vi.stubEnv("EMBED_ALLOWED_ORIGINS", "https://site.example");
    expect(policy("/embed/contact")).toBe("frame-ancestors https://site.example");
    vi.unstubAllEnvs();
    for (const pathname of ["/admin/widget-frame/1", "/admin/widget-frame/preview", "/admin/w/zztest/widget-frame/1"]) {
      expect(policy(pathname), pathname).toBeNull();
    }
    expect(config.matcher.some((pattern) => pattern.startsWith("/widget-frame"))).toBe(false);
  });
});

// Fichiers de déploiement propres à une instance : absents de l'édition publique.
const deploy = (name: string) => path.resolve(import.meta.dirname, "../../deploy", name);
const caddyfiles = ["Caddyfile.exemple-prod", "Caddyfile.exemple-prod.ratelimit"].map(deploy).filter(existsSync);

describe.skipIf(caddyfiles.length === 0)("fichiers de déploiement", () => {
  const rules = (file: string) => readFileSync(file, "utf8").split("\n").map((line) => line.trim()).filter((line) => line && !line.startsWith("#"));

  it.each(caddyfiles)("%s ne remplace jamais une CSP de l'app", (file) => {
    const lines = rules(file).filter((line) => /content-security-policy/i.test(line));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^header \?Content-Security-Policy "/);
  });

  it.each(caddyfiles)("%s laisse afficher les cadres de widgets", (file) => {
    const lines = rules(file);
    expect(lines.filter((line) => /x-frame-options/i.test(line))).toEqual(['header @notFramed X-Frame-Options "DENY"']);
    expect(lines).toContain("not path /embed/* /uploads/* /widget-frame/* /admin/widget-frame/*");
    expect(lines).toContain("not path_regexp ^/admin/w/[^/]+/widget-frame/");
  });

  it("la recette contrôle les mêmes hôtes que les manifestes", () => {
    const hosts = /^HOTES="([^"]*)"$/m.exec(readFileSync(deploy("recette-staging-exemple.sh"), "utf8"))![1].split(" ");
    expect(hosts).toEqual(registryHosts(loadWidgetRegistry()));
  });
});
