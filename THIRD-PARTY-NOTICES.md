# Avis tiers — socle visuel Trameforms

Avis de licence des briques tierces du socle Tailwind CSS 4 / shadcn/ui (refonte visuelle,
Phase 2 du 19/12/2026, complétée en Phase 3 lot 1 — piste C « Gazette »). Contrôle préalable :
rapport « Trameforms Phase 2a — licences du socle Tailwind / shadcn » du 19/12/2026 (GO sous
conditions C1 à C7). Le code de Trameforms reste sous `AGPL-3.0-only` (`LICENSE`) ; les briques
ci-dessous gardent leur propre licence.

Règle pour la suite : tout composant copié depuis shadcn/ui (ou un autre registre MIT contrôlé)
porte en tête l'URL du fichier au commit, l'auteur et la licence, et son avis est ajouté ici. Pas de
`npx shadcn` (condition C4) : `components.json` sert de référence de configuration.

| Brique | Version | Licence | Rôle | Livrée au navigateur |
|---|---|---|---|---|
| `tailwindcss` | 4.3.5 | MIT | Compilation de la feuille de l'admin (`devDependencies`) | Non (seul le CSS généré l'est) |
| `@tailwindcss/postcss` | 4.3.5 | MIT | Greffon PostCSS de Tailwind (`devDependencies`) | Non |
| `lightningcss` (tiré par `@tailwindcss/postcss`) | 1.33.0 | MPL-2.0 | Outil de compilation CSS, non modifié | Non |
| `cn` | 0.5.2 | MIT | Fusion de classes pour les composants shadcn/ui (`src/lib/utils.ts`) | Oui |
| `class-variance-authority` | 0.7.1 | Apache-2.0 | Variantes des composants shadcn/ui (écart au rapport 2a, qui l'annonçait MIT : la licence du paquet 0.7.1 est Apache-2.0, compatible et autorisée par `npm run licenses`) | Oui |
| `lucide-react` | 1.90.0 | ISC | Icônes de l'admin (certains icônes hérités de Feather, MIT — voir section dédiée) | Oui |
| `@base-ui/react` | 1.9.0 | MIT | Primitives d'accessibilité des composants shadcn/ui (voie Base UI, condition C3) | Oui |
| `tw-animate-css` | 1.4.0 | MIT | Animations CSS des composants shadcn/ui (aucun JS) | Oui (CSS généré) |
| Composants shadcn/ui (voie Base UI) | commit `b37b8de86abf8da35698ac8a0249118959330ed6` | MIT | Button, Input, Card, Table, Dialog, Tabs, Badge, Sidebar, Separator, Sheet, Tooltip, Skeleton + `use-mobile` + feuille `gazette.css` (adaptée de `style-vega.css`) — copiés à la main dans `src/components/ui/` et `src/hooks/`, chaque fichier porte URL + commit + licence | Oui |
| Fraunces (variable) | commit `7ccdec31c6028118dce3e47fe864e3744460371d` (undercasetype/Fraunces) | SIL OFL 1.1 | Police des titres de la piste C, auto-hébergée (`src/app/fonts/Fraunces-Variable.woff2`, licence : `src/app/fonts/Fraunces-OFL.txt`) | Oui (admin et landing, `preload: false`) |
| Inter (variable) | v4.1 (rsms/inter) | SIL OFL 1.1 | Police du texte de la piste C, auto-hébergée (`src/app/fonts/InterVariable.woff2`, licence : `src/app/fonts/Inter-LICENSE.txt`) | Oui (admin et landing, `preload: false`) |
| Montserrat (charte Exemple) | via `next/font/google` | SIL OFL 1.1 | Police de marque de l'espace Exemple | Oui (auto-hébergée) |

`lightningcss` est distribué sous Mozilla Public License 2.0 ; son code source est disponible sur
<https://github.com/parcel-bundler/lightningcss>. Il n'est ni modifié ni inclus dans l'application
servie : il ne sert qu'à la compilation.

---

## Landing « / » (Phase 3, lot 2, 19/12/2026) — provenance

`src/app/landing.css`, `src/app/page.tsx`, `src/app/SiteHeader.tsx` et
`src/app/PricingSection.tsx` portent la piste C « Gazette » sur la landing. Ils sont un port
fidèle de la maquette interne `studio/marque/trameforms-refonte/piste-c-gazette/landing.html`
(œuvre H-Box du 18/12/2026, validée du projet) : **aucun fichier tiers n'y est copié**. Comme
la maquette elle-même (voir `sources-licences.md`), les motifs sont réécrits d'après des sources
permissives — primitives shadcn/ui (MIT, avis ci-dessus) pour les boutons, badges, onglets et
barres de progression, géométrie des icônes Lucide (ISC, avis ci-dessous) pour les tracés inline
`check`, `menu` et `plus` ; le logo Trameforms a été dessiné pour la maquette. Les polices
Fraunces et Inter (OFL-1.1, avis ci-dessus) servent désormais l'admin **et** la landing. La
mention publique reste limitée à « code sous licence AGPL-3.0 » (condition C7 du rapport Phase 2a ;
garde automatisée : `src/app/landing.test.ts`).

---

## Tableau de bord et pages admin (Phase 3, lot 3, 19/12/2026) — provenance

`src/app/admin/FormsList.tsx`, `FormsExplorer.tsx`, `QuickCreate.tsx`, `loading.tsx`, `error.tsx`,
`submissions/page.tsx`, `dashboard-data.ts` et les blocs « Tableau de bord » de
`src/app/admin/admin.css` habillent le dashboard et la vue transverse « Réponses ». Ils sont un port
fidèle de la maquette interne `studio/marque/trameforms-refonte/piste-c-gazette/dashboard.html` et de
`structure.md` §1-§6 (œuvre H-Box du 18/12/2026, validée du projet) : **aucun fichier tiers n'y est
copié**, aucune dépendance nouvelle. Les composants shadcn/ui utilisés (Dialog, Button, Input,
Skeleton) sont ceux du lot 1 (voie Base UI, MIT, avis ci-dessus) ; les tracés d'icônes inline
(recherche, avertissement, formulaire vide) reprennent la géométrie Lucide (ISC, avis ci-dessous),
comme la maquette. Aucune mention publique nouvelle : l'admin n'est pas un support public (C7).

---

## Éditeur /admin/forms/[id] (Phase 3, lot 4, 19/12/2026) — provenance

`src/app/admin/forms/[id]/FormBuilder.tsx`, `EditorPalette.tsx`, `EditorPanel.tsx`,
`builder-dom.ts`, `editor-schema.ts` et le bloc « Éditeur » de `src/app/admin/admin.css` posent
l'enveloppe piste C autour du builder Form.io. Ils sont un port de la maquette interne
`studio/marque/trameforms-refonte/piste-c-gazette/editeur.html` et de `structure.md` §3/§7 (œuvre
H-Box du 18/12/2026, validée du projet) : **aucun fichier tiers n'y est copié**, aucune
dépendance nouvelle. Les glyphes de la palette sont des caractères Unicode texte (aucune police
d'icônes). Le canevas reste rendu par Form.io 5.6.1 / Bootstrap 5 (MIT, avis du socle Phase 2) :
l'enveloppe pilote le builder par ses internes documentés dans `builder-dom.ts` (mécanisme de
dépôt `onDrop`, conteneurs dragula), sans modifier la bibliothèque. Aucune mention publique
nouvelle : l'admin n'est pas un support public (C7).

---

## Pages admin restantes (Phase 3, lot 3b, 19/12/2026) — provenance

Analytique (`forms/[id]/dashboard`), Intégrations (`connexions`, `w/[slug]/webhooks`,
`w/[slug]/api-keys`), Apparence (`ThemeEditor`), Réglages (`w/[slug]/members`, `privacy`, `data`,
`audit`, `plan`, `domains`) et pages hors coque (`login`, `signup`, `invite`, `account`, choix
d'espace via `AuthCard.tsx`), plus le bloc « Pages d'espace (lot 3b) » de `src/app/admin/admin.css`.
Habillage aux jetons Gazette du lot 1 et vocabulaire de `structure.md` §1 (« adresse de réception »,
« contenu envoyé ») : œuvre H-Box, **aucun fichier tiers copié**, aucune dépendance nouvelle. La marque
des cartes d'authentification réutilise `BrandMark` (dessin H-Box, lot 1). Aucune mention publique
nouvelle : l'admin n'est pas un support public (C7).

---

## tailwindcss, @tailwindcss/postcss — MIT

```
MIT License

Copyright (c) Tailwind Labs, Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## cn — MIT

```
MIT License

Copyright (c) 2026 shadcn

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Composants shadcn/ui (voie Base UI) et feuille style-vega.css — MIT

Fichiers copiés à la main depuis <https://github.com/shadcn-ui/ui> au commit
`b37b8de86abf8da35698ac8a0249118959330ed6` (chemins `apps/v4/registry/bases/base/ui/*.tsx`,
`apps/v4/registry/bases/base/hooks/use-mobile.ts`, `apps/v4/registry/styles/style-vega.css`),
adaptés dans `src/components/ui/`, `src/hooks/use-mobile.ts` et `src/components/ui/gazette.css`.
Chaque fichier copié porte l'URL, le commit et la licence en tête.

```
MIT License

Copyright (c) 2023 shadcn

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## @base-ui/react — MIT

```
MIT License

Copyright (c) 2019 Material-UI SAS

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## tw-animate-css — MIT

```
MIT License

Copyright (c) 2025 Wombosvideo

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## lucide-react — ISC

```
ISC License

Copyright (c) 2026 Lucide Icons and Contributors

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
```

Certains icônes de lucide-react dérivent du projet Feather, sous licence MIT
(Copyright (c) 2013-present Cole Bemis) ; la liste exhaustive des icônes concernées et le texte
MIT correspondant figurent dans le fichier `LICENSE` du paquet (`node_modules/lucide-react/LICENSE`).

## Bootstrap Form Helpers (liste des pays) — Apache-2.0

`src/lib/jotform/countries.ts` reprend l'objet `BFHCountriesList` de
[Bootstrap Form Helpers](https://github.com/vlamanna/BootstrapFormHelpers), Copyright 2012 Vincent Lamanna, sous
Apache License 2.0 (texte complet dans la section suivante). Fichier modifié : mise en forme TypeScript et mise à
jour de quelques pays.

## class-variance-authority — Apache-2.0

```
                                 Apache License
                           Version 2.0, January 2004
                        http://www.apache.org/licenses/

   TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION

   1. Definitions.

      "License" shall mean the terms and conditions for use, reproduction,
      and distribution as defined by Sections 1 through 9 of this document.

      "Licensor" shall mean the copyright owner or entity authorized by
      the copyright owner that is granting the License.

      "Legal Entity" shall mean the union of the acting entity and all
      other entities that control, are controlled by, or are under common
      control with that entity. For the purposes of this definition,
      "control" means (i) the power, direct or indirect, to cause the
      direction or management of such entity, whether by contract or
      otherwise, or (ii) ownership of fifty percent (50%) or more of the
      outstanding shares, or (iii) beneficial ownership of such entity.

      "You" (or "Your") shall mean an individual or Legal Entity
      exercising permissions granted by this License.

      "Source" form shall mean the preferred form for making modifications,
      including but not limited to software source code, documentation
      source, and configuration files.

      "Object" form shall mean any form resulting from mechanical
      transformation or translation of a Source form, including but
      not limited to compiled object code, generated documentation,
      and conversions to other media types.

      "Work" shall mean the work of authorship, whether in Source or
      Object form, made available under the License, as indicated by a
      copyright notice that is included in or attached to the work
      (an example is provided in the Appendix below).

      "Derivative Works" shall mean any work, whether in Source or Object
      form, that is based on (or derived from) the Work and for which the
      editorial revisions, annotations, elaborations, or other modifications
      represent, as a whole, an original work of authorship. For the purposes
      of this License, Derivative Works shall not include works that remain
      separable from, or merely link (or bind by name) to the interfaces of,
      the Work and Derivative Works thereof.

      "Contribution" shall mean any work of authorship, including
      the original version of the Work and any modifications or additions
      to that Work or Derivative Works thereof, that is intentionally
      submitted to Licensor for inclusion in the Work by the copyright owner
      or by an individual or Legal Entity authorized to submit on behalf of
      the copyright owner. For the purposes of this definition, "submitted"
      means any form of electronic, verbal, or written communication sent
      to the Licensor or its representatives, including but not limited to
      communication on electronic mailing lists, source code control systems,
      and issue tracking systems that are managed by, or on behalf of, the
      Licensor for the purpose of discussing and improving the Work, but
      excluding communication that is conspicuously marked or otherwise
      designated in writing by the copyright owner as "Not a Contribution."

      "Contributor" shall mean Licensor and any individual or Legal Entity
      on behalf of whom a Contribution has been received by Licensor and
      subsequently incorporated within the Work.

   2. Grant of Copyright License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      copyright license to reproduce, prepare Derivative Works of,
      publicly display, publicly perform, sublicense, and distribute the
      Work and such Derivative Works in Source or Object form.

   3. Grant of Patent License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      (except as stated in this section) patent license to make, have made,
      use, offer to sell, sell, import, and otherwise transfer the Work,
      where such license applies only to those patent claims licensable
      by such Contributor that are necessarily infringed by their
      Contribution(s) alone or by combination of their Contribution(s)
      with the Work to which such Contribution(s) was submitted. If You
      institute patent litigation against any entity (including a
      cross-claim or counterclaim in a lawsuit) alleging that the Work
      or a Contribution incorporated within the Work constitutes direct
      or contributory patent infringement, then any patent licenses
      granted to You under this License for that Work shall terminate
      as of the date such litigation is filed.

   4. Redistribution. You may reproduce and distribute copies of the
      Work or Derivative Works thereof in any medium, with or without
      modifications, and in Source or Object form, provided that You
      meet the following conditions:

      (a) You must give any other recipients of the Work or
          Derivative Works a copy of this License; and

      (b) You must cause any modified files to carry prominent notices
          stating that You changed the files; and

      (c) You must retain, in the Source form of any Derivative Works
          that You distribute, all copyright, patent, trademark, and
          attribution notices from the Source form of the Work,
          excluding those notices that do not pertain to any part of
          the Derivative Works; and

      (d) If the Work includes a "NOTICE" text file as part of its
          distribution, then any Derivative Works that You distribute must
          include a readable copy of the attribution notices contained
          within such NOTICE file, excluding those notices that do not
          pertain to any part of the Derivative Works, in at least one
          of the following places: within a NOTICE text file distributed
          as part of the Derivative Works; within the Source form or
          documentation, if provided along with the Derivative Works; or,
          within a display generated by the Derivative Works, if and
          wherever such third-party notices normally appear. The contents
          of the NOTICE file are for informational purposes only and
          do not modify the License. You may add Your own attribution
          notices within Derivative Works that You distribute, alongside
          or as an addendum to the NOTICE text from the Work, provided
          that such additional attribution notices cannot be construed
          as modifying the License.

      You may add Your own copyright statement to Your modifications and
      may provide additional or different license terms and conditions
      for use, reproduction, or distribution of Your modifications, or
      for any such Derivative Works as a whole, provided Your use,
      reproduction, and distribution of the Work otherwise complies with
      the conditions stated in this License.

   5. Submission of Contributions. Unless You explicitly state otherwise,
      any Contribution intentionally submitted for inclusion in the Work
      by You to the Licensor shall be under the terms and conditions of
      this License, without any additional terms or conditions.
      Notwithstanding the above, nothing herein shall supersede or modify
      the terms of any separate license agreement you may have executed
      with Licensor regarding such Contributions.

   6. Trademarks. This License does not grant permission to use the trade
      names, trademarks, service marks, or product names of the Licensor,
      except as required for reasonable and customary use in describing the
      origin of the Work and reproducing the content of the NOTICE file.

   7. Disclaimer of Warranty. Unless required by applicable law or
      agreed to in writing, Licensor provides the Work (and each
      Contributor provides its Contributions) on an "AS IS" BASIS,
      WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or
      implied, including, without limitation, any warranties or conditions
      of TITLE, NON-INFRINGEMENT, MERCHANTABILITY, or FITNESS FOR A
      PARTICULAR PURPOSE. You are solely responsible for determining the
      appropriateness of using or redistributing the Work and assume any
      risks associated with Your exercise of permissions under this License.

   8. Limitation of Liability. In no event and under no legal theory,
      whether in tort (including negligence), contract, or otherwise,
      unless required by applicable law (such as deliberate and grossly
      negligent acts) or agreed to in writing, shall any Contributor be
      liable to You for damages, including any direct, indirect, special,
      incidental, or consequential damages of any character arising as a
      result of this License or out of the use or inability to use the
      Work (including but not limited to damages for loss of goodwill,
      work stoppage, computer failure or malfunction, or any and all
      other commercial damages or losses), even if such Contributor
      has been advised of the possibility of such damages.

   9. Accepting Warranty or Additional Liability. While redistributing
      the Work or Derivative Works thereof, You may choose to offer,
      and charge a fee for, acceptance of support, warranty, indemnity,
      or other liability obligations and/or rights consistent with this
      License. However, in accepting such obligations, You may act only
      on Your own behalf and on Your sole responsibility, not on behalf
      of any other Contributor, and only if You agree to indemnify,
      defend, and hold each Contributor harmless for any liability
      incurred by, or claims asserted against, such Contributor by reason
      of your accepting any such warranty or additional liability.

   END OF TERMS AND CONDITIONS

   Copyright 2022 Joe Bell

   Licensed under the Apache License, Version 2.0 (the "License");
   you may not use this file except in compliance with the License.
   You may obtain a copy of the License at

       http://www.apache.org/licenses/LICENSE-2.0

   Unless required by applicable law or agreed to in writing, software
   distributed under the License is distributed on an "AS IS" BASIS,
   WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
   See the License for the specific language governing permissions and
   limitations under the License.
```

## Fraunces et Inter — SIL Open Font License 1.1

Les fichiers de polices sont auto-hébergés dans `src/app/fonts/`, chacun accompagné de son texte
de licence OFL-1.1 : `Fraunces-OFL.txt` (Fraunces variable, dépôt undercasetype/Fraunces, commit
`7ccdec31c6028118dce3e47fe864e3744460371d`) et `Inter-LICENSE.txt` (Inter v4.1, dépôt rsms/inter).
Les polices ne sont ni modifiées ni renommées dans leurs métadonnées ; elles ne sont chargées que
par les écrans Trameforms (admin), jamais par la page publique d'un répondant.
