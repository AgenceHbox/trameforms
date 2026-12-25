import type { Metadata, Viewport } from "next";
import { Montserrat } from "next/font/google";
import localFont from "next/font/local";
import "./globals.css";

// Polices de la piste C « Gazette » (Phase 3), auto-hébergées (OFL-1.1, licences à côté des fichiers) :
// Fraunces variable pour les titres, Inter variable pour le texte. Elles ne servent qu'aux écrans
// Trameforms (admin, landing) : la page publique /f garde la police du thème de son espace.
// `preload: false` : déclarées sur <html> (les fenêtres en portail, hors de .tf-admin, en héritent),
// mais jamais préchargées, donc jamais téléchargées par un répondant dont la page ne les utilise pas.
const displayFont = localFont({
  src: "./fonts/Fraunces-Variable.woff2",
  variable: "--font-fraunces",
  weight: "100 900",
  display: "swap",
  preload: false,
  adjustFontFallback: "Times New Roman",
});
const bodyFont = localFont({
  src: "./fonts/InterVariable.woff2",
  variable: "--font-inter",
  weight: "100 900",
  display: "swap",
  preload: false,
});

// Police de marque de la charte Exemple (espace historique) : Montserrat, auto-hébergée par next/font
// (téléchargée à la construction, aucune requête de police vers un tiers côté visiteur).
const brandFont = Montserrat({
  variable: "--font-brand",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "Formulaire",
  description: "Formulaire en ligne",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="fr" className={`${brandFont.variable} ${displayFont.variable} ${bodyFont.variable}`}>
      <body>{children}</body>
    </html>
  );
}
