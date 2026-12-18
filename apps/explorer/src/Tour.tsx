import { useEffect, useRef, type ComponentRef } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import type { TourRelease, TourStep, TourStopId } from './tour-releases';
import { colours as c, focusRing } from './tokens';

export function TourPrompt({
  release,
  environment,
  onStart,
  onSkip,
}: {
  release: TourRelease;
  environment: string;
  onStart: () => void;
  onSkip: () => void;
}) {
  const updateCount = release.changes.length;
  return (
    <View
      accessibilityRole="region"
      accessibilityLabel="What is new guided tour prompt"
      style={styles.promptBanner}
    >
      <View style={styles.promptHeader}>
        <Text style={styles.promptKicker}>
          WHAT&apos;S NEW · {release.title.toUpperCase()}
          {environment !== 'production' && environment !== 'development'
            ? ` · ${environment.toUpperCase()}`
            : ''}
        </Text>
        <Text style={styles.updatePill}>
          {updateCount} {updateCount === 1 ? 'UPDATE' : 'UPDATES'}
        </Text>
      </View>
      <Text accessibilityRole="header" style={styles.promptTitle}>
        See what changed in this update
      </Text>
      <Text style={styles.promptBody}>{release.summary}</Text>
      <View style={styles.actions}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Take the guided tour"
          onPress={onStart}
          style={(state) => [
            styles.primaryButton,
            state.pressed && styles.pressed,
            (state as typeof state & { focused?: boolean }).focused && focusRing,
          ]}
        >
          <Text style={styles.primaryButtonText}>Take the guided tour</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Skip tour"
          onPress={onSkip}
          style={(state) => [
            styles.secondaryButton,
            state.pressed && styles.pressed,
            (state as typeof state & { focused?: boolean }).focused && focusRing,
          ]}
        >
          <Text style={styles.secondaryButtonText}>Skip tour</Text>
        </Pressable>
      </View>
    </View>
  );
}

export function TourStepper({
  release,
  steps,
  stepIndex,
  onSelectStep,
  onPrevious,
  onNext,
  onClose,
  onTryLiveDataset,
}: {
  release: TourRelease | null;
  steps: readonly TourStep[];
  stepIndex: number;
  onSelectStep: (index: number) => void;
  onPrevious: () => void;
  onNext: () => void;
  onClose: () => void;
  onTryLiveDataset?: () => void;
}) {
  const step = steps[stepIndex];
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === steps.length - 1;
  const containerRef = useRef<ComponentRef<typeof View>>(null);

  useEffect(() => {
    if (Platform.OS === 'web') {
      (containerRef.current as unknown as { focus?: () => void } | null)?.focus?.();
    }
  }, []);

  if (!step) return null;

  return (
    <View
      ref={containerRef}
      accessibilityRole="region"
      accessibilityLabel={`Guided tour: step ${step.stepNumber} of ${step.totalSteps}, ${step.title}`}
      {...(Platform.OS === 'web' ? { tabIndex: -1 as const } : {})}
      style={styles.stepperCard}
    >
      <View style={styles.stepperTop}>
        <View style={styles.badgeRow}>
          <Text style={styles.stepCounter}>
            GUIDED TOUR · STEP {step.stepNumber} OF {step.totalSteps}
          </Text>
          {step.badge ? (
            <Text style={styles.changeBadge}>{step.badge.toUpperCase()} IN THIS RELEASE</Text>
          ) : (
            <Text style={styles.coreBadge}>APP WALKTHROUGH</Text>
          )}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close tour"
          onPress={onClose}
          style={(state) => [
            styles.closeButton,
            state.pressed && styles.pressed,
            (state as typeof state & { focused?: boolean }).focused && focusRing,
          ]}
        >
          <Text style={styles.closeButtonText}>Close tour</Text>
        </Pressable>
      </View>

      <View
        {...(Platform.OS === 'web' ? { role: 'group' as const } : {})}
        accessibilityLabel="Tour stops"
        style={styles.stepPills}
      >
        {steps.map((item, index) => {
          const active = index === stepIndex;
          const label = `${item.stepNumber}. ${item.areaLabel}${item.badge ? ` · ${item.badge}` : ''}`;
          return (
            <Pressable
              key={item.id}
              accessibilityRole="button"
              accessibilityHint={`Jump to step ${item.stepNumber} of ${item.totalSteps}`}
              accessibilityState={Platform.OS === 'web' ? undefined : { selected: active }}
              {...(Platform.OS === 'web'
                ? { 'aria-current': active ? ('step' as const) : undefined }
                : {})}
              onPress={() => onSelectStep(index)}
              style={(state) => [
                styles.stepPill,
                active && styles.stepPillActive,
                state.pressed && styles.pressed,
                (state as typeof state & { focused?: boolean }).focused && focusRing,
              ]}
            >
              <Text style={[styles.stepPillText, active && styles.stepPillTextActive]}>
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <Text accessibilityRole="header" style={styles.stepTitle}>
        {step.stepNumber}. {step.title}
      </Text>
      <Text style={styles.stepBody}>{step.description}</Text>
      <Text style={styles.whereToFind}>
        <Text style={styles.whereLabel}>Where to find it: </Text>
        {step.whereToFind}
      </Text>

      {step.whatChanged ? (
        <View style={styles.whatChangedBox}>
          <Text style={styles.whatChangedTitle}>
            What changed{release ? ` (${release.title})` : ''}
          </Text>
          <Text style={styles.whatChangedBody}>{step.whatChanged}</Text>
        </View>
      ) : null}

      <View style={styles.stepperFooter}>
        <View style={styles.actions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Previous tour step"
            accessibilityState={{ disabled: isFirst }}
            disabled={isFirst}
            onPress={onPrevious}
            style={(state) => [
              styles.secondaryButton,
              isFirst && styles.disabledButton,
              state.pressed && styles.pressed,
              (state as typeof state & { focused?: boolean }).focused && focusRing,
            ]}
          >
            <Text style={[styles.secondaryButtonText, isFirst && styles.disabledButtonText]}>
              Previous
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={isLast ? 'Finish tour' : 'Next tour step'}
            onPress={isLast ? onClose : onNext}
            style={(state) => [
              styles.primaryButton,
              state.pressed && styles.pressed,
              (state as typeof state & { focused?: boolean }).focused && focusRing,
            ]}
          >
            <Text style={styles.primaryButtonText}>{isLast ? 'Finish tour' : 'Next'}</Text>
          </Pressable>
          {step.id === 'live-dataset' && onTryLiveDataset ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Explore live CPI dataset"
              onPress={onTryLiveDataset}
              style={(state) => [
                styles.secondaryButton,
                state.pressed && styles.pressed,
                (state as typeof state & { focused?: boolean }).focused && focusRing,
              ]}
            >
              <Text style={styles.secondaryButtonText}>Explore live CPI dataset →</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    </View>
  );
}

/** Which bundled view should be displayed behind each tour stop without hitting external APIs. */
export function tourStopTargetView(stopId: TourStopId): {
  mode: 'discover' | 'series';
  seriesId?: string;
  showTable?: boolean;
  showGuide?: boolean;
} {
  switch (stopId) {
    case 'discover':
      return { mode: 'discover', showGuide: false };
    case 'series':
      return { mode: 'series', seriesId: '1.10001.10.50.Q', showTable: false, showGuide: false };
    case 'filters':
      return { mode: 'series', seriesId: '1.10001.10.50.Q', showTable: true, showGuide: false };
    case 'live-dataset':
      return { mode: 'discover', showGuide: false };
    case 'compare':
      return { mode: 'discover', showGuide: false };
    case 'export':
      return { mode: 'series', seriesId: 'balance-on-goods', showTable: false, showGuide: false };
    case 'help':
      return { mode: 'discover', showGuide: true };
  }
}

const styles = StyleSheet.create({
  promptBanner: {
    backgroundColor: c.pale,
    borderColor: c.primary,
    borderWidth: 1,
    borderRadius: 14,
    padding: 20,
    marginBottom: 24,
    gap: 10,
    maxWidth: 900,
  },
  promptHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  promptKicker: {
    color: c.primaryDark,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.2,
  },
  updatePill: {
    backgroundColor: c.accent,
    color: c.primaryDark,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    overflow: 'hidden',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
  },
  promptTitle: { color: c.ink, fontSize: 20, fontWeight: '700' },
  promptBody: { color: c.primaryDark, fontSize: 14, lineHeight: 22 },
  stepperCard: {
    backgroundColor: c.surface,
    borderColor: c.primary,
    borderWidth: 2,
    borderRadius: 16,
    padding: 20,
    marginBottom: 24,
    gap: 12,
    maxWidth: 900,
  },
  stepperTop: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  stepCounter: {
    color: c.muted,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.1,
  },
  changeBadge: {
    backgroundColor: c.accent,
    color: c.primaryDark,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    overflow: 'hidden',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
  },
  coreBadge: {
    backgroundColor: c.pale,
    color: c.primaryDark,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    overflow: 'hidden',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
  },
  closeButton: {
    minHeight: 40,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: c.control,
    backgroundColor: c.surface,
    justifyContent: 'center',
  },
  closeButtonText: { color: c.primaryDark, fontSize: 13, fontWeight: '700' },
  stepPills: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  stepPill: {
    minHeight: 34,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: c.control,
    backgroundColor: c.surface,
    justifyContent: 'center',
  },
  stepPillActive: {
    backgroundColor: c.primary,
    borderColor: c.primary,
  },
  stepPillText: { color: c.primaryDark, fontSize: 12, fontWeight: '700' },
  stepPillTextActive: { color: '#ffffff' },
  stepTitle: { color: c.ink, fontSize: 22, fontWeight: '700', lineHeight: 28 },
  stepBody: { color: c.ink, fontSize: 15, lineHeight: 23 },
  whereToFind: { color: c.muted, fontSize: 13, lineHeight: 20 },
  whereLabel: { color: c.ink, fontWeight: '700' },
  whatChangedBox: {
    backgroundColor: c.pale,
    borderLeftWidth: 4,
    borderLeftColor: c.primary,
    borderRadius: 8,
    padding: 14,
    gap: 4,
  },
  whatChangedTitle: { color: c.primaryDark, fontSize: 13, fontWeight: '800' },
  whatChangedBody: { color: c.primaryDark, fontSize: 14, lineHeight: 21 },
  stepperFooter: {
    borderTopWidth: 1,
    borderTopColor: c.border,
    paddingTop: 12,
  },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  primaryButton: {
    minHeight: 44,
    backgroundColor: c.primary,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryButtonText: { color: '#ffffff', fontSize: 13, fontWeight: '700' },
  secondaryButton: {
    minHeight: 44,
    backgroundColor: c.surface,
    borderWidth: 1,
    borderColor: c.control,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryButtonText: { color: c.primaryDark, fontSize: 13, fontWeight: '700' },
  disabledButton: {
    backgroundColor: c.pale,
    borderColor: c.border,
  },
  disabledButtonText: { color: c.muted },
  pressed: { opacity: 0.78 },
});
