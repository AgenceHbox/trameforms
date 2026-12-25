import type { Metadata } from "next";
// Toute la cascade de l'admin passe par admin.css : Tailwind (theme, preflight), Bootstrap et Form.io
// en couche « thirdparty », notre CSS en « trameforms », utilitaires Tailwind au-dessus. Ne pas
// réimporter Bootstrap ou Form.io ici : hors couche, ils écraseraient les utilitaires.
import "./admin.css";

// Montserrat (charte Exemple) est chargée par le layout racine (next/font) ; l'admin hérite de
// --font-brand sur <html>. Police de l'interface : système (socle neutre).
export const metadata: Metadata = {
  title: { default: "Administration — Trameforms", template: "%s — Trameforms" },
  robots: { index: false, follow: false },
};

export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return <div className="tf-admin">{children}</div>;
}
