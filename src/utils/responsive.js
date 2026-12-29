import { useState, useEffect, useRef } from 'react';
import { Dimensions, useWindowDimensions, PixelRatio, Keyboard, Platform } from 'react-native';

const BASE_W = 393;
const BASE_H = 852;

export function getResponsiveMetrics(width, height) {
  const w = width || 393;
  const h = height || 852;
  const isMini = w <= 376 || h <= 815;
  const isCompact = w <= 385 || h <= 832;
  const isTablet = w >= 768;

  const wRatio = isTablet ? 1.08 : Math.min(1.1, Math.max(0.84, w / BASE_W));
  const hRatio = isTablet ? 1.06 : Math.min(1.1, Math.max(0.82, h / BASE_H));

  const rs = (size) => Math.round(size * wRatio);
  const rh = (size) => Math.round(size * hRatio);
  const rp = (size) => Math.round(size + size * (wRatio - 1) * 0.65);
  const rf = (size) =>
    Math.round(PixelRatio.roundToNearestPixel(size * (isTablet ? 1.05 : 0.38 + 0.62 * wRatio)) * 2) / 2;

  return {
    width: w,
    height: h,
    isMini,
    isCompact,
    isSmall: isMini,
    isTablet,
    rs,
    rh,
    rp,
    rf,
    scale: rs,
    vs: rh,
    ms: rp,
    hPad: isMini ? 12 : 16,
    cardPad: isMini ? 11 : 14,
    contentMaxWidth: isTablet ? 700 : undefined,
  };
}

export function useKeyboardOverlap() {
  const containerRef = useRef(null);
  const [kbOverlap, setKbOverlap] = useState(0);
  const [kbVisible, setKbVisible] = useState(false);

  useEffect(() => {
    const showEv = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEv = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const onShow = (e) => {
      setKbVisible(true);
      const winH = Dimensions.get('window').height;
      const kbH = e?.endCoordinates?.height || 0;
      const kbTopY = e?.endCoordinates?.screenY || winH - kbH;

      const measure = () => {
        if (containerRef.current && typeof containerRef.current.measureInWindow === 'function') {
          containerRef.current.measureInWindow((_x, y, _w, h) => {
            if (h > 0) {
              setKbOverlap(Math.max(0, Math.round(y + h - kbTopY)));
            } else {
              setKbOverlap(Platform.OS === 'ios' ? Math.max(0, kbH - 68) : 0);
            }
          });
        } else {
          setKbOverlap(Platform.OS === 'ios' ? Math.max(0, kbH - 68) : 0);
        }
      };

      if (Platform.OS === 'android') setTimeout(measure, 45);
      else measure();
    };

    const onHide = () => {
      setKbVisible(false);
      setKbOverlap(0);
    };

    const s1 = Keyboard.addListener(showEv, onShow);
    const s2 = Keyboard.addListener(hideEv, onHide);
    return () => {
      s1.remove();
      s2.remove();
    };
  }, []);

  return { containerRef, kbOverlap, kbVisible };
}

const initWin = Dimensions.get('window');
const initMetrics = getResponsiveMetrics(initWin.width, initWin.height);

export const SCREEN_WIDTH = initMetrics.width;
export const SCREEN_HEIGHT = initMetrics.height;
export const IS_MINI = initMetrics.isMini;
export const IS_COMPACT = initMetrics.isCompact;
export const IS_SMALL = initMetrics.isSmall;
export const IS_TABLET = initMetrics.isTablet;
export const rs = initMetrics.rs;
export const rh = initMetrics.rh;
export const rp = initMetrics.rp;
export const rf = initMetrics.rf;
export const scale = initMetrics.rs;
export const vs = initMetrics.rh;
export const ms = initMetrics.rp;
export const verticalScale = initMetrics.rh;
export const moderateScale = initMetrics.rp;
export const fontScale = initMetrics.rf;
export const wp = (pct) => Math.round((initMetrics.width * pct) / 100);
export const hp = (pct) => Math.round((initMetrics.height * pct) / 100);

export function useResponsive() {
  const { width, height } = useWindowDimensions();
  return getResponsiveMetrics(width, height);
}

export default getResponsiveMetrics;
