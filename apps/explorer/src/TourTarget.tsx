import {
  createContext,
  useContext,
  useEffect,
  useRef,
  type ComponentRef,
  type ReactNode,
} from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import type { TourStopId } from './tour-releases';
import { colours as c } from './tokens';

export const TourTargetContext = createContext<TourStopId | null>(null);

export function TourTarget({ id, children }: { id: TourStopId; children: ReactNode }) {
  const active = useContext(TourTargetContext) === id;
  const ref = useRef<ComponentRef<typeof View>>(null);
  useEffect(() => {
    if (!active || Platform.OS !== 'web') return;
    const frame = requestAnimationFrame(() => {
      (ref.current as unknown as HTMLElement | null)?.scrollIntoView({ block: 'nearest' });
    });
    return () => cancelAnimationFrame(frame);
  }, [active]);

  if (!active) return <>{children}</>;
  return (
    <View ref={ref} nativeID={`tour-target-${id}`} style={styles.target}>
      <Text style={styles.label}>GUIDED TOUR ↓</Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  target: { borderWidth: 2, borderColor: c.primary, borderRadius: 8, padding: 8, gap: 4 },
  label: { color: c.primaryDark, fontSize: 12, fontWeight: '800' },
});
