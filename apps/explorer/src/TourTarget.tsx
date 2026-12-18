import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
} from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import type { TourPlacement } from './tour-position';
import type { TourStopId } from './tour-releases';
import { colours as c } from './tokens';

type TourTargetContextValue = {
  activeId: TourStopId | null;
  activeElement: HTMLElement | null;
  preferPlacement?: TourPlacement;
  registerTarget: (
    id: TourStopId,
    element: HTMLElement | null,
    preferPlacement?: TourPlacement,
  ) => void;
};

const TourTargetContext = createContext<TourTargetContextValue>({
  activeId: null,
  activeElement: null,
  preferPlacement: undefined,
  registerTarget: () => {},
});

export function TourTargetProvider({
  activeId,
  children,
}: {
  activeId: TourStopId | null;
  children: ReactNode;
}) {
  const [targetRecord, setTargetRecord] = useState<{
    id: TourStopId;
    element: HTMLElement;
    preferPlacement?: TourPlacement;
  } | null>(null);

  const registerTarget = useCallback(
    (id: TourStopId, element: HTMLElement | null, preferPlacement?: TourPlacement) => {
      setTargetRecord((current) => {
        if (!element) {
          return current && current.id === id ? null : current;
        }
        if (
          current &&
          current.id === id &&
          current.element === element &&
          current.preferPlacement === preferPlacement
        ) {
          return current;
        }
        return { id, element, preferPlacement };
      });
    },
    [],
  );

  const value = useMemo<TourTargetContextValue>(
    () => ({
      activeId,
      activeElement:
        activeId && targetRecord && targetRecord.id === activeId ? targetRecord.element : null,
      preferPlacement:
        activeId && targetRecord && targetRecord.id === activeId
          ? targetRecord.preferPlacement
          : undefined,
      registerTarget,
    }),
    [activeId, targetRecord, registerTarget],
  );

  return <TourTargetContext.Provider value={value}>{children}</TourTargetContext.Provider>;
}

export function useTourTarget(): {
  activeId: TourStopId | null;
  activeElement: HTMLElement | null;
  preferPlacement?: TourPlacement;
} {
  const { activeId, activeElement, preferPlacement } = useContext(TourTargetContext);
  return { activeId, activeElement, preferPlacement };
}

export function TourTarget({
  id,
  style,
  preferPlacement,
  children,
}: {
  id: TourStopId;
  style?: StyleProp<ViewStyle>;
  preferPlacement?: TourPlacement;
  children: ReactNode;
}) {
  const { activeId, registerTarget } = useContext(TourTargetContext);
  const active = activeId === id;
  const ref = useRef<ComponentRef<typeof View>>(null);

  useLayoutEffect(() => {
    if (!active || Platform.OS !== 'web') return;
    const element = ref.current as unknown as HTMLElement | null;
    registerTarget(id, element, preferPlacement);
    return () => registerTarget(id, null);
  }, [active, id, preferPlacement, registerTarget]);

  if (!active) return <>{children}</>;
  return (
    <View ref={ref} nativeID={`tour-target-${id}`} style={[styles.target, style]}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  target: {
    borderWidth: 3,
    borderColor: c.primary,
    borderRadius: 12,
    padding: 6,
    ...(Platform.OS === 'web'
      ? { boxShadow: '0 0 0 4px rgba(13, 110, 110, 0.16)' as unknown as string }
      : {}),
  },
});
