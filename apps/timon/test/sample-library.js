/** Library widgets as `GET /api/v1/widgets?status=all` lists them (docs/api-v1.md, ZZTEST data). */
const widget = (id, label, over = {}) => ({
  type: 'widgetBibliotheque',
  id,
  version: '1.2.0',
  label,
  extra: false,
  status: 'active',
  kind: 'field',
  description: '',
  category: 'other',
  icon: 'puzzle',
  defaultLabel: label,
  hideLabel: false,
  required: false,
  multiplePerForm: true,
  hosts: [],
  settings: [],
  ...over,
});

export const SAMPLE_LIBRARY = [
  widget('zztest.compteur', 'ZZTEST Compteur', {
    description: 'Compte des points avec deux boutons.',
    category: 'calculation',
    icon: 'calculator',
    defaultLabel: 'Votre score',
    required: true,
    hosts: ['api.zztest.example'],
    settings: [
      { key: 'mode', type: 'select', label: 'Mode', options: ['simple', 'double'], default: 'simple', help: 'Aide du mode' },
      { key: 'bonus', type: 'number', label: 'Bonus', default: 2, showIf: { key: 'mode', equals: 'double' } },
      { key: 'titre', type: 'string', label: 'Titre', default: 'Points' },
      { key: 'note', type: 'text', label: 'Note' },
      { key: 'son', type: 'boolean', label: 'Jouer un son', default: false },
      { key: 'teinte', type: 'color', label: 'Teinte', default: '#336699' },
      { key: 'fige', type: 'string', label: 'Figé', default: 'oui', disabled: true },
    ],
  }),
  widget('zztest.accord', 'ZZTEST Accord unique', { description: 'Une seule fois par formulaire.', icon: 'shield-check', multiplePerForm: false }),
  widget('zztest.banniere', 'ZZTEST Bannière', { kind: 'display', icon: 'image', hideLabel: true }),
  widget('zztest.ancien', 'ZZTEST Ancien', { status: 'disabled', settings: [{ key: 'max', type: 'number', label: 'Maximum', default: 10 }] }),
];
