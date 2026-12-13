import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  chartAxisLegend,
  formatPointSummary,
  nativeTargetSize,
  nextSelectedPointIndex,
} from '../apps/explorer/src/chart-model';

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
    expect(nativeSource).toContain('accessibilityLabel="Previous point"');
    expect(nativeSource).toContain('accessibilityLabel="Next point"');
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

    const appSource = readFileSync('apps/explorer/src/App.tsx', 'utf8');
    expect(appSource).toContain('accessibilityLabel="Chart display mode"');
    expect(appSource).toContain("selected={chartMode === 'combined'}");
    expect(appSource).toContain("selected={chartMode === 'line'}");
  });
});
