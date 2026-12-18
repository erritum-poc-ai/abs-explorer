import { useEffect, useLayoutEffect, useRef, useState, type ComponentRef } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { TourRelease, TourStep } from './tour-releases';
import {
  computeScrollNudge,
  computeTourPopoverLayout,
  type TourPopoverLayout,
} from './tour-position';
import { useTourTarget } from './TourTarget';
import { colours as c, focusRing } from './tokens';

function findScrollParent(element: HTMLElement): HTMLElement | null {
  let parent = element.parentElement;
  while (parent && parent !== document.body && parent !== document.documentElement) {
    const overflowY = window.getComputedStyle(parent).overflowY;
    if (
      (overflowY === 'auto' || overflowY === 'scroll') &&
      parent.scrollHeight > parent.clientHeight
    ) {
      return parent;
    }
    parent = parent.parentElement;
  }
  return null;
}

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
}: {
  release: TourRelease | null;
  steps: readonly TourStep[];
  stepIndex: number;
  onSelectStep: (index: number) => void;
  onPrevious: () => void;
  onNext: () => void;
  onClose: () => void;
}) {
  const step = steps[stepIndex];
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === steps.length - 1;
  const containerRef = useRef<ComponentRef<typeof View>>(null);
  const lastScrolledTargetRef = useRef<HTMLElement | null>(null);
  const { activeElement, preferPlacement } = useTourTarget();
  const [layout, setLayout] = useState<TourPopoverLayout | null>(null);

  useEffect(() => {
    if (Platform.OS === 'web') {
      (containerRef.current as unknown as { focus?: () => void } | null)?.focus?.();
    }
  }, []);

  useLayoutEffect(() => {
    if (Platform.OS !== 'web') return;
    if (!activeElement) {
      setLayout(null);
      return;
    }

    const measure = () => {
      const rect = activeElement.getBoundingClientRect();
      const cardEl = containerRef.current as unknown as HTMLElement | null;
      const scrollEl = cardEl?.firstElementChild as HTMLElement | null;
      const measuredHeight = scrollEl ? scrollEl.scrollHeight + 4 : cardEl?.offsetHeight || 280;
      const popoverHeight = Math.max(220, measuredHeight);
      setLayout(
        computeTourPopoverLayout({
          target: {
            top: rect.top,
            left: rect.left,
            width: rect.width,
            height: rect.height,
          },
          viewport: { width: window.innerWidth, height: window.innerHeight },
          popoverHeight,
          preferPlacement,
        }),
      );
    };

    let frameId = 0;
    const scheduleMeasure = () => {
      if (frameId) return;
      frameId = window.requestAnimationFrame(() => {
        frameId = 0;
        measure();
      });
    };

    if (lastScrolledTargetRef.current !== activeElement) {
      lastScrolledTargetRef.current = activeElement;
      const initialRect = activeElement.getBoundingClientRect();
      const scrollParent = findScrollParent(activeElement);
      const parentRect = scrollParent?.getBoundingClientRect();
      const visibleTop = Math.max(initialRect.top < 84 ? 12 : 84, parentRect ? parentRect.top : 0);
      const visibleBottom = Math.min(
        window.innerHeight - 12,
        parentRect ? parentRect.bottom : window.innerHeight,
      );
      const alreadyVisible = initialRect.top >= visibleTop && initialRect.bottom <= visibleBottom;
      if (!alreadyVisible) {
        activeElement.scrollIntoView({ block: 'center', inline: 'nearest' });
      }
      const nudgeFrame = window.requestAnimationFrame(() => {
        const rect = activeElement.getBoundingClientRect();
        const cardEl = containerRef.current as unknown as HTMLElement | null;
        const scrollEl = cardEl?.firstElementChild as HTMLElement | null;
        const neededHeight = Math.max(
          220,
          scrollEl ? scrollEl.scrollHeight + 4 : cardEl?.offsetHeight || 280,
        );
        const cardWidth = Math.min(420, Math.max(240, window.innerWidth - 24));
        const fitsBeside =
          rect.left - 24 >= cardWidth || window.innerWidth - rect.right - 24 >= cardWidth;
        if (!fitsBeside) {
          const scrollParent = findScrollParent(activeElement);
          if (scrollParent) {
            const nudge = computeScrollNudge({
              target: { top: rect.top, height: rect.height },
              viewportHeight: window.innerHeight,
              neededHeight,
              scrollTop: scrollParent.scrollTop,
              maxScrollTop: scrollParent.scrollHeight - scrollParent.clientHeight,
            });
            if (nudge !== 0) {
              scrollParent.scrollTop += nudge;
            }
          }
        }
        measure();
      });
      // Measure synchronously too so the first paint has valid coordinates.
      measure();

      window.addEventListener('scroll', scheduleMeasure, true);
      window.addEventListener('resize', scheduleMeasure);
      const observer =
        typeof ResizeObserver !== 'undefined' ? new ResizeObserver(scheduleMeasure) : null;
      observer?.observe(activeElement);
      const cardEl = containerRef.current as unknown as HTMLElement | null;
      if (cardEl) observer?.observe(cardEl);

      return () => {
        window.cancelAnimationFrame(nudgeFrame);
        if (frameId) window.cancelAnimationFrame(frameId);
        window.removeEventListener('scroll', scheduleMeasure, true);
        window.removeEventListener('resize', scheduleMeasure);
        observer?.disconnect();
      };
    }

    measure();
    window.addEventListener('scroll', scheduleMeasure, true);
    window.addEventListener('resize', scheduleMeasure);
    const observer =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(scheduleMeasure) : null;
    observer?.observe(activeElement);
    const cardEl = containerRef.current as unknown as HTMLElement | null;
    if (cardEl) observer?.observe(cardEl);

    return () => {
      if (frameId) window.cancelAnimationFrame(frameId);
      window.removeEventListener('scroll', scheduleMeasure, true);
      window.removeEventListener('resize', scheduleMeasure);
      observer?.disconnect();
    };
  }, [activeElement, preferPlacement, stepIndex]);

  if (!step) return null;

  const arrowStyle = layout
    ? layout.placement === 'bottom'
      ? {
          top: -8,
          left: layout.arrowOffset - 8,
          borderTopWidth: 2,
          borderLeftWidth: 2,
        }
      : layout.placement === 'top'
        ? {
            bottom: -8,
            left: layout.arrowOffset - 8,
            borderBottomWidth: 2,
            borderRightWidth: 2,
          }
        : layout.placement === 'left'
          ? {
              right: -8,
              top: layout.arrowOffset - 8,
              borderTopWidth: 2,
              borderRightWidth: 2,
            }
          : {
              left: -8,
              top: layout.arrowOffset - 8,
              borderBottomWidth: 2,
              borderLeftWidth: 2,
            }
    : null;

  const floatingWrapperStyle =
    Platform.OS === 'web'
      ? layout
        ? {
            position: 'fixed' as unknown as 'absolute',
            top: layout.top,
            left: layout.left,
            width: layout.width,
            zIndex: 100,
          }
        : {
            position: 'fixed' as unknown as 'absolute',
            top: 88,
            left: 12,
            maxWidth: 420,
            zIndex: 100,
          }
      : styles.nativeWrapper;

  return (
    <View style={floatingWrapperStyle}>
      <View
        ref={containerRef}
        accessibilityRole="region"
        accessibilityLabel={`Guided tour: step ${step.stepNumber} of ${step.totalSteps}, ${step.title}`}
        {...(Platform.OS === 'web' ? { tabIndex: -1 as const } : {})}
        style={[styles.stepperCard, layout ? { maxHeight: layout.maxHeight } : undefined]}
      >
        <ScrollView
          style={styles.cardScroll}
          contentContainerStyle={styles.cardScrollContent}
          keyboardShouldPersistTaps="handled"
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
                  accessibilityLabel={label}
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
                    {item.stepNumber}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Text accessibilityRole="header" style={styles.stepTitle}>
            {step.stepNumber}. {step.title}
          </Text>
          <Text style={styles.stepBody}>{step.description}</Text>
          {(step.id === 'live-dataset' || step.id === 'compare') && (
            <Text style={styles.whereToFind}>
              This example uses Retail Trade from ABS. If the controls are still loading or ABS is
              unavailable, you can continue to the next step.
            </Text>
          )}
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
            </View>
          </View>
        </ScrollView>
      </View>
      {arrowStyle ? (
        <View nativeID="tour-pointer" pointerEvents="none" style={[styles.arrow, arrowStyle]} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  nativeWrapper: {
    margin: 12,
    maxWidth: 420,
  },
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
    borderRadius: 14,
    ...(Platform.OS === 'web'
      ? { boxShadow: '0 14px 36px rgba(15, 23, 42, 0.22)' as unknown as string }
      : {}),
  },
  cardScroll: { flexGrow: 0 },
  cardScrollContent: { padding: 14, gap: 8 },
  arrow: {
    position: 'absolute',
    width: 16,
    height: 16,
    backgroundColor: c.surface,
    borderColor: c.primary,
    transform: [{ rotate: '45deg' }],
    zIndex: 2,
  },
  stepperTop: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  stepCounter: {
    color: c.muted,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1,
  },
  changeBadge: {
    backgroundColor: c.accent,
    color: c.primaryDark,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    overflow: 'hidden',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  coreBadge: {
    backgroundColor: c.pale,
    color: c.primaryDark,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    overflow: 'hidden',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  closeButton: {
    minHeight: 36,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: c.control,
    backgroundColor: c.surface,
    justifyContent: 'center',
  },
  closeButtonText: { color: c.primaryDark, fontSize: 12, fontWeight: '700' },
  stepPills: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  stepPill: {
    minWidth: 32,
    minHeight: 32,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: c.control,
    backgroundColor: c.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepPillActive: {
    backgroundColor: c.primary,
    borderColor: c.primary,
  },
  stepPillText: { color: c.primaryDark, fontSize: 12, fontWeight: '700' },
  stepPillTextActive: { color: '#ffffff' },
  stepTitle: { color: c.ink, fontSize: 18, fontWeight: '700', lineHeight: 24 },
  stepBody: { color: c.ink, fontSize: 14, lineHeight: 20 },
  whereToFind: { color: c.muted, fontSize: 12, lineHeight: 18 },
  whereLabel: { color: c.ink, fontWeight: '700' },
  whatChangedBox: {
    backgroundColor: c.pale,
    borderLeftWidth: 4,
    borderLeftColor: c.primary,
    borderRadius: 8,
    padding: 10,
    gap: 3,
  },
  whatChangedTitle: { color: c.primaryDark, fontSize: 12, fontWeight: '800' },
  whatChangedBody: { color: c.primaryDark, fontSize: 13, lineHeight: 19 },
  stepperFooter: {
    borderTopWidth: 1,
    borderTopColor: c.border,
    paddingTop: 10,
  },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  primaryButton: {
    minHeight: 40,
    backgroundColor: c.primary,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryButtonText: { color: '#ffffff', fontSize: 13, fontWeight: '700' },
  secondaryButton: {
    minHeight: 40,
    backgroundColor: c.surface,
    borderWidth: 1,
    borderColor: c.control,
    paddingHorizontal: 14,
    paddingVertical: 8,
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
