export type TourPlacement = 'bottom' | 'top' | 'left' | 'right';

export type TourRect = {
  top: number;
  left: number;
  width: number;
  height: number;
};

export type TourPopoverLayout = {
  placement: TourPlacement;
  top: number;
  left: number;
  width: number;
  maxHeight: number;
  arrowOffset: number;
};

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(max, Math.max(min, value));
}

export function computeTourPopoverLayout({
  target,
  viewport,
  popoverHeight,
  preferPlacement,
  safeTop = 84,
  margin = 12,
  gap = 12,
}: {
  target: TourRect;
  viewport: { width: number; height: number };
  popoverHeight: number;
  preferPlacement?: TourPlacement;
  safeTop?: number;
  margin?: number;
  gap?: number;
}): TourPopoverLayout {
  const cardWidth = Math.min(420, Math.max(240, viewport.width - margin * 2));
  const targetRight = target.left + target.width;
  const targetBottom = target.top + target.height;
  const targetCenterX = target.left + target.width / 2;
  const targetCenterY = target.top + target.height / 2;

  const effectiveSafeTop = target.top < safeTop ? margin : safeTop;

  const spaceLeft = target.left - margin - gap;
  const spaceRight = viewport.width - targetRight - margin - gap;
  const spaceBottom = viewport.height - targetBottom - margin - gap;
  const spaceTop = target.top - effectiveSafeTop - gap;

  const verticallyVisible =
    targetBottom > effectiveSafeTop && target.top < viewport.height - margin;

  let placement: TourPlacement;
  if (preferPlacement === 'top' && spaceTop >= 220) {
    placement = 'top';
  } else if (preferPlacement === 'bottom' && spaceBottom >= 220) {
    placement = 'bottom';
  } else if (verticallyVisible && spaceLeft >= cardWidth && spaceLeft >= spaceRight) {
    placement = 'left';
  } else if (verticallyVisible && spaceRight >= cardWidth) {
    placement = 'right';
  } else if (spaceBottom >= popoverHeight) {
    placement = 'bottom';
  } else if (spaceTop >= popoverHeight) {
    placement = 'top';
  } else {
    placement = spaceBottom >= spaceTop ? 'bottom' : 'top';
  }

  if (placement === 'left' || placement === 'right') {
    const maxHeight = Math.max(180, viewport.height - effectiveSafeTop - margin);
    const usedHeight = Math.min(popoverHeight, maxHeight);
    const left =
      placement === 'left'
        ? Math.max(margin, target.left - gap - cardWidth)
        : Math.min(viewport.width - margin - cardWidth, targetRight + gap);
    const top = clamp(
      targetCenterY - usedHeight / 2,
      effectiveSafeTop,
      viewport.height - margin - usedHeight,
    );
    const arrowOffset = clamp(targetCenterY - top, 24, usedHeight - 24);
    return {
      placement,
      top: Math.round(top),
      left: Math.round(left),
      width: Math.round(cardWidth),
      maxHeight: Math.round(maxHeight),
      arrowOffset: Math.round(arrowOffset),
    };
  }

  const left = clamp(targetCenterX - cardWidth / 2, margin, viewport.width - margin - cardWidth);
  const arrowOffset = clamp(targetCenterX - left, 24, cardWidth - 24);

  if (placement === 'bottom') {
    const idealTop = Math.max(effectiveSafeTop, targetBottom + gap);
    const available = viewport.height - margin - idealTop;
    const minReadable = 160;
    if (available >= minReadable) {
      return {
        placement,
        top: Math.round(idealTop),
        left: Math.round(left),
        width: Math.round(cardWidth),
        maxHeight: Math.round(available),
        arrowOffset: Math.round(arrowOffset),
      };
    }
    const maxHeight = Math.max(minReadable, viewport.height - margin - effectiveSafeTop);
    const top = Math.max(
      effectiveSafeTop,
      viewport.height - margin - Math.min(popoverHeight, maxHeight),
    );
    return {
      placement,
      top: Math.round(top),
      left: Math.round(left),
      width: Math.round(cardWidth),
      maxHeight: Math.round(maxHeight),
      arrowOffset: Math.round(arrowOffset),
    };
  }

  const availableTop = target.top - gap - effectiveSafeTop;
  if (availableTop >= 160) {
    const usedHeight = Math.min(popoverHeight, availableTop);
    const top = Math.max(effectiveSafeTop, target.top - gap - usedHeight);
    return {
      placement: 'top',
      top: Math.round(top),
      left: Math.round(left),
      width: Math.round(cardWidth),
      maxHeight: Math.round(availableTop),
      arrowOffset: Math.round(arrowOffset),
    };
  }
  const maxHeight = Math.max(160, viewport.height - margin - effectiveSafeTop);
  return {
    placement: 'top',
    top: Math.round(effectiveSafeTop),
    left: Math.round(left),
    width: Math.round(cardWidth),
    maxHeight: Math.round(maxHeight),
    arrowOffset: Math.round(arrowOffset),
  };
}

/**
 * Returns how many pixels to adjust a scroll container's `scrollTop` so both the target element
 * and an above/below popover fit inside the viewport without overlapping when possible.
 */
export function computeScrollNudge({
  target,
  viewportHeight,
  neededHeight,
  scrollTop,
  maxScrollTop,
  safeTop = 84,
  margin = 12,
  gap = 12,
}: {
  target: Pick<TourRect, 'top' | 'height'>;
  viewportHeight: number;
  neededHeight: number;
  scrollTop: number;
  maxScrollTop: number;
  safeTop?: number;
  margin?: number;
  gap?: number;
}): number {
  const targetBottom = target.top + target.height;
  const spaceBottom = viewportHeight - targetBottom - margin - gap;
  const spaceTop = target.top - safeTop - gap;

  if (spaceBottom >= neededHeight || spaceTop >= neededHeight) return 0;

  // Try scrolling down (positive delta) to lift target closer to safeTop and open space below.
  const pushUpNeed = neededHeight - spaceBottom;
  const maxPushUp = Math.max(0, Math.min(maxScrollTop - scrollTop, target.top - safeTop));
  if (pushUpNeed <= maxPushUp) return Math.round(pushUpNeed);

  // Otherwise try scrolling up (negative delta) to lower target and open space above.
  const pushDownNeed = neededHeight - spaceTop;
  const maxPushDown = Math.max(0, Math.min(scrollTop, viewportHeight - margin - targetBottom));
  if (pushDownNeed <= maxPushDown) return -Math.round(pushDownNeed);

  // If neither side fits completely, shift toward whichever side yields more room.
  if (spaceBottom + maxPushUp >= spaceTop + maxPushDown && maxPushUp > 0) {
    return Math.round(maxPushUp);
  }
  if (maxPushDown > 0) {
    return -Math.round(maxPushDown);
  }
  return 0;
}
