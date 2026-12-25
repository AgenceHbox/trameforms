/**
 * A form as Trameforms' own editor may leave it (ZZTEST data): layouts, unknown
 * component, code, both notations of simple conditions, unknown properties.
 */
export const SAMPLE_SCHEMA = {
  display: 'form',
  presentation: 'une-question',
  futureProperty: { kept: [1, null, { deep: true }] },
  components: [
    { key: 'head1', type: 'htmlelement', input: false, tag: 'h2', content: 'Votre inscription &amp; vos choix' },
    { key: 'intro', type: 'content', input: false, html: '<p>Lisez le <a href="https://example.com/zztest">règlement</a> <strong>avant</strong>.</p>' },
    {
      key: 'nom',
      type: 'textfield',
      input: true,
      label: 'Nom',
      id: 'e1abc',
      unknownSetting: 'zz',
      validate: { required: true, maxLength: 80, custom: "valid = input !== 'x' ? true : 'Non';" },
      properties: { jotformQid: '3', jotformType: 'control_textbox' },
    },
    { key: 'accord', type: 'checkbox', input: true, label: 'J’accepte le règlement', defaultValue: false },
    {
      key: 'jours',
      type: 'selectboxes',
      input: true,
      label: 'Jours de présence',
      values: [
        { label: 'Lundi', value: 'lundi', shortcut: 'l' },
        { label: 'Mardi', value: 'mardi', shortcut: '' },
      ],
      conditional: { show: true, conjunction: 'all', conditions: [{ component: 'accord', operator: 'isEqual', value: 'true' }] },
    },
    {
      key: 'coordonnees',
      type: 'panel',
      input: false,
      title: 'Coordonnées',
      collapsible: true,
      components: [
        { key: 'ville', type: 'textfield', input: true, label: 'Ville' },
        {
          key: 'cols',
          type: 'columns',
          input: false,
          columns: [
            { width: 6, components: [{ key: 'tel', type: 'phoneNumber', input: true, label: 'Téléphone' }] },
            { width: 6, components: [{ key: 'mail', type: 'email', input: true, label: 'E-mail' }] },
          ],
        },
      ],
    },
    { key: 'note', type: 'zzFutureWidget', input: true, label: 'Note', scale: { min: 0, max: 10 } },
    {
      key: 'total',
      type: 'number',
      input: true,
      label: 'Total',
      calculateValue: 'value = data.nom ? 1 : 0;',
      logic: [{ name: 'zz', trigger: { type: 'javascript', javascript: 'result = data.accord' }, actions: [] }],
    },
    {
      key: 'motif',
      type: 'textarea',
      input: true,
      label: 'Motif',
      conditional: { show: 'true', when: 'accord', eq: 'false', json: '' },
      customConditional: '',
    },
    { key: 'submit', type: 'button', action: 'submit', label: 'Envoyer', input: true, disableOnInvalid: true },
  ],
};

/** The same content, in two steps. */
export const WIZARD_SCHEMA = {
  display: 'wizard',
  components: [
    { key: 'page1', type: 'panel', title: 'Vous', input: false, breadcrumb: 'default', components: SAMPLE_SCHEMA.components.slice(0, 5) },
    { key: 'orphan', type: 'textfield', input: true, label: 'Hors étape' },
    { key: 'page2', type: 'panel', title: 'Votre demande', input: false, components: SAMPLE_SCHEMA.components.slice(5, 9) },
  ],
};
