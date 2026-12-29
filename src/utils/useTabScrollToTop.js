import { useEffect } from 'react';
import { DeviceEventEmitter } from 'react-native';
import * as Haptics from 'expo-haptics';

export function useTabScrollToTop(navigation, scrollRef, offsetRef, onScrollTopCallback) {
  useEffect(() => {
    if (!navigation) return;

    const triggerSmoothScrollTop = (e) => {
      if (e?.defaultPrevented) return;
      if (typeof navigation.isFocused === 'function' && !navigation.isFocused()) return;

      const node = scrollRef?.current;
      if (!node) return;

      const currentY = offsetRef ? Number(offsetRef.current || 0) : 20;
      if (currentY > 12) {
        Haptics.selectionAsync().catch(() => {});
      }

      if (typeof node.scrollToOffset === 'function') {
        node.scrollToOffset({ offset: 0, animated: true });
      } else if (typeof node.scrollTo === 'function') {
        node.scrollTo({ x: 0, y: 0, animated: true });
      } else if (typeof node.getScrollResponder === 'function') {
        node.getScrollResponder()?.scrollTo?.({ x: 0, y: 0, animated: true });
      }

      if (typeof onScrollTopCallback === 'function') {
        onScrollTopCallback(currentY);
      }
    };

    const unsubscribers = [];
    let curNav = navigation;
    while (curNav) {
      if (typeof curNav.addListener === 'function') {
        const unsub = curNav.addListener('tabPress', triggerSmoothScrollTop);
        if (typeof unsub === 'function') unsubscribers.push(unsub);
      }
      curNav = typeof curNav.getParent === 'function' ? curNav.getParent() : null;
    }

    const busSub = DeviceEventEmitter.addListener('OT_ACTIVE_TAB_RESELECT', () => {
      triggerSmoothScrollTop();
    });

    return () => {
      unsubscribers.forEach((u) => u());
      busSub.remove();
    };
  }, [navigation, scrollRef, offsetRef, onScrollTopCallback]);
}

export default useTabScrollToTop;
