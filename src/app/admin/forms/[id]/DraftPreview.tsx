"use client";

import { useState } from "react";
import FormRenderer from "@/app/f/[slug]/FormRenderer";

export default function DraftPreview({ slug, schema }: { slug: string; schema: object }) {
  const [phone, setPhone] = useState(false);
  return (
    <section aria-labelledby="preview-title">
      <div className="tf-builder-bar">
        <h2 id="preview-title" style={{ margin: 0 }}>Aperçu du brouillon</h2>
        <button className="tf-btn tf-btn-secondary" type="button" aria-pressed={!phone} onClick={() => setPhone(false)}>
          Ordinateur
        </button>
        <button className="tf-btn tf-btn-secondary" type="button" aria-pressed={phone} onClick={() => setPhone(true)}>
          Téléphone
        </button>
      </div>
      <p className="tf-help">Vous pouvez essayer les champs. Aucune réponse ne sera enregistrée.</p>
      <div className={phone ? "tf-preview tf-preview-phone" : "tf-preview"}>
        <FormRenderer slug={slug} schema={schema} notice={null} preview />
      </div>
    </section>
  );
}
