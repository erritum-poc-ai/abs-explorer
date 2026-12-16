import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  chartAxisLegend,
  formatPointSummary,
  nativeTargetSize,
  nearestPointIndex,
  nextSelectedPointIndex,
} from '../apps/explorer/src/chart-model';
import { colours } from '../apps/explorer/src/tokens';

describe('chart keyboard and stepper navigation', () => {
  it('navigates across points with ArrowLeft, ArrowRight, Home, End, and Escape', () => {
    expect(nextSelectedPointIndex(null, 0, 'ArrowRight')).toBeNull();
    expect(nextSelectedPointIndex(null, 5, 'ArrowRight')).toBe(0);
    expect(nextSelectedPointIndex(null, 5, 'ArrowLeft')).toBe(4);
    expect(nextSelectedPointIndex(0, 5, 'ArrowLeft')).toBe(0);
    expect(nextSelectedPointIndex(2, 5, 'ArrowLeft')).toBe(1);
    expect(nextSelectedPointIndex(2, 5, 'ArrowRight')).toBe(3);
    expect(nextSelectedPointIndex(4, 5, 'ArrowRight')).toBe(4);
    expect(nextSelectedPointIndex(3, 5, 'Home')).toBe(0);
    expect(nextSelectedPointIndex(1, 5, 'End')).toBe(4);
    expect(nextSelectedPointIndex(2, 5, 'Escape')).toBeNull();
  });

  it('snaps pointer positions to the nearest plotted point', () => {
    const points = [{ x: 10 }, { x: 20 }, { x: 40 }];
    expect(nearestPointIndex([], 10)).toBeNull();
    expect(nearestPointIndex(points, -100)).toBe(0);
    expect(nearestPointIndex(points, 14)).toBe(0);
    expect(nearestPointIndex(points, 16)).toBe(1);
    expect(nearestPointIndex(points, 29)).toBe(1);
    expect(nearestPointIndex(points, 31)).toBe(2);
    expect(nearestPointIndex(points, 500)).toBe(2);
  });

  it('formats selected values with grouping and the series display precision', () => {
    expect(
      formatPointSummary({ period: '2026-Q1', value: 1234567.891 }, 'A$ million', 'line', 1),
    ).toBe('2026-Q1: 1,234,567.9 A$ million');
    expect(formatPointSummary({ period: '2026-01', value: 4.3 }, 'per cent', 'line', 2)).toBe(
      '2026-01: 4.3 per cent',
    );
    expect(
      formatPointSummary({ period: '2026-01', value: 5, percent: 0.01 }, 'pts', 'combined', 0),
    ).toBe('2026-01: 5 pts (0.0% vs previous period)');
  });

  it('formats accessible summaries for combined and line chart modes', () => {
    expect(
      formatPointSummary(
        { period: '2026-Q1', value: 140.2, percent: 1.25 },
        'index points',
        'combined',
      ),
    ).toBe('2026-Q1: 140.2 index points (+1.3% vs previous period)');
    expect(
      formatPointSummary(
        { period: '2026-Q1', value: 140.2, percent: -0.4 },
        'index points',
        'combined',
      ),
    ).toBe('2026-Q1: 140.2 index points (-0.4% vs previous period)');
    expect(
      formatPointSummary({ period: '2026-Q1', value: 140.2 }, 'index points', 'combined'),
    ).toBe('2026-Q1: 140.2 index points (first point in segment; no prior-period change)');
    expect(
      formatPointSummary(
        { period: '2026-Q1', value: 140.2, percent: 1.25 },
        'index points',
        'line',
      ),
    ).toBe('2026-Q1: 140.2 index points');
  });

  it('provides explicit axis labels for both combined and plain-line modes', () => {
    const combined = chartAxisLegend('per cent', 'combined');
    expect(combined.leftAxis).toContain('left axis');
    expect(combined.rightAxis).toContain('right axis');
    expect(combined.rightAxis).toContain('per cent');
    expect(combined.modeDescription).toContain('Combined view');

    const line = chartAxisLegend('per cent', 'line');
    expect(line.leftAxis).toContain('per cent');
    expect(line.rightAxis).toBeUndefined();
    expect(line.modeDescription).toContain('Line view');
  });
});

describe('web and native chart accessibility contracts', () => {
  it('enforces >= 44pt native touch targets and keeps interactive controls outside hidden decorative layers', () => {
    expect(nativeTargetSize).toBeGreaterThanOrEqual(44);
    const nativeSource = readFileSync('apps/explorer/src/Chart.tsx', 'utf8');
    expect(nativeSource).toContain('width: nativeTargetSize');
    expect(nativeSource).toContain('height: nativeTargetSize');
    expect(nativeSource).toContain('accessibilityLiveRegion="polite"');
    expect(nativeSource).toContain('label="Previous point"');
    expect(nativeSource).toContain('label="Next point"');
    // Clear stays rendered (disabled when nothing is selected) so controls do not shift.
    expect(nativeSource).toContain('label="Clear selected point"');
    expect(nativeSource).toContain('disabled={activeIndex === null}');
    expect(nativeSource).not.toContain('opacity: 0.45');
    // Interactive Pressable point targets must appear after the decorative hidden layer closes.
    const hiddenStart = nativeSource.indexOf('importantForAccessibility="no-hide-descendants"');
    const firstPressable = nativeSource.indexOf('<Pressable');
    expect(hiddenStart).toBeGreaterThan(-1);
    expect(firstPressable).toBeGreaterThan(hiddenStart);
  });

  it('renders web selected-point summary outside SVG with keyboard navigation and exposes mode selection state', () => {
    const webSource = readFileSync('apps/explorer/src/Chart.web.tsx', 'utf8');
    expect(webSource).toContain('aria-hidden="true"');
    expect(webSource).toContain('tabIndex={0}');
    expect(webSource).toContain('onKeyDown={handleKeyDown}');
    const svgClose = webSource.indexOf('</svg>');
    const liveSummary = webSource.indexOf('accessibilityLiveRegion="polite"');
    expect(svgClose).toBeGreaterThan(-1);
    expect(liveSummary).toBeGreaterThan(svgClose);
    // Visible keyboard focus on the chart region and the step controls (WCAG 2.4.7).
    expect(webSource).toContain(':focus-visible');
    expect(webSource).toContain('focusRing');
    expect(webSource).toContain('label="Clear selected point"');
    expect(webSource).toContain('disabled={activeIndex === null}');
    expect(webSource).not.toContain('opacity: 0.45');
    // Pointer input snaps to the nearest point across the plot, not tiny per-point circles.
    expect(webSource).toContain('nearestPointIndex');
    expect(webSource).not.toContain('onMouseEnter');

    const appSource = readFileSync('apps/explorer/src/App.tsx', 'utf8');
    expect(appSource).toContain('accessibilityLabel="Chart display mode"');
    expect(appSource).toContain("selected={chartMode === 'combined'}");
    expect(appSource).toContain("selected={chartMode === 'line'}");
    expect(appSource).not.toContain('opacity: 0.45');
  });

  it('keeps hard-coded low-contrast control colours out of the explorer source', () => {
    for (const file of [
      'App.tsx',
      'Chart.tsx',
      'Chart.web.tsx',
      'PeriodPicker.tsx',
      'YearField.tsx',
      'YearField.web.tsx',
    ]) {
      const source = readFileSync(`apps/explorer/src/${file}`, 'utf8').toLowerCase();
      for (const retired of ['#a7bbb2', '#b9cbc4', '#687d7a', '#d9b380']) {
        expect(source, `${file} uses ${retired}`).not.toContain(retired);
      }
    }
  });
});

/** WCAG 2.2 relative luminance contrast ratio for two #rrggbb colours. */
function contrast(first: string, second: string) {
  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((index) => {
      const channel = parseInt(hex.slice(index, index + 2), 16) / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [light, dark] = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}

describe('colour token contrast (WCAG 2.2 AA)', () => {
  it('keeps text tokens at >= 4.5:1 on the surfaces they are used on', () => {
    for (const background of [colours.surface, colours.background, colours.pale]) {
      for (const text of [colours.ink, colours.muted, colours.primary, colours.primaryDark]) {
        expect(contrast(text, background), `${text} on ${background}`).toBeGreaterThanOrEqual(4.5);
      }
      expect(contrast(colours.error, background)).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(colours.placeholder, colours.surface)).toBeGreaterThanOrEqual(4.5);
    // Button and tooltip text on dark fills.
    expect(contrast(colours.surface, colours.primary)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(colours.surface, colours.primaryDark)).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps chart marks, control borders and focus rings at >= 3:1 (non-text contrast)', () => {
    for (const background of [colours.surface, colours.pale]) {
      for (const mark of [
        colours.bar,
        colours.barSelected,
        colours.primary,
        colours.control,
        colours.focus,
      ]) {
        expect(contrast(mark, background), `${mark} on ${background}`).toBeGreaterThanOrEqual(3);
      }
    }
    // The selected bar must stand out from unselected bars, not only by hue.
    expect(contrast(colours.barSelected, colours.bar)).toBeGreaterThanOrEqual(1.8);
  });
});
