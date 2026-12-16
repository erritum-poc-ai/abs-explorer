// Contrast against `surface` (#ffffff) is checked in tests/chart-accessibility.test.ts:
// text >= 4.5:1 (WCAG 1.4.3); bars, control borders and focus rings >= 3:1 (WCAG 1.4.11).
export const colours = {
  background: '#f6f7f4',
  surface: '#ffffff',
  ink: '#192a2c',
  muted: '#526769',
  primary: '#125c5a',
  primaryDark: '#103f40',
  accent: '#d5efdf',
  border: '#d9e3dd',
  pale: '#edf4ef',
  bar: '#b0732a',
  barSelected: '#7a4a12',
  control: '#768a86',
  placeholder: '#5d716f',
  focus: '#103f40',
  error: '#9d2424',
  amber: '#805d20',
  warning: '#fff5dd',
};

/** Visible keyboard focus indicator (WCAG 2.4.7 / 2.4.13) for web-focusable controls. */
export const focusRing = {
  outlineColor: colours.focus,
  outlineStyle: 'solid',
  outlineWidth: 3,
  outlineOffset: 2,
} as const;
