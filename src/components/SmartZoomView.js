import React, { useRef, useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Animated,
  PanResponder,
  Dimensions,
  Platform,
  Keyboard,
  Modal,
  StatusBar,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';

const SLIDE_GAP = 16;

const hypot2 = (t) =>
  t && t.length >= 2 ? Math.hypot(t[0].pageX - t[1].pageX, t[0].pageY - t[1].pageY) : 0;

export function SmartZoomView({
  visible,
  uri,
  images,
  initialIndex = 0,
  onClose,
  footer,
}) {
  const insets = useSafeAreaInsets();
  const winDim = useWindowDimensions();
  const rootRef = useRef(null);
  const stageRef = useRef(null);

  const parsedImages = useMemo(() => {
    if (typeof images === 'string') {
      try {
        const arr = JSON.parse(images);
        if (Array.isArray(arr)) return arr.filter(Boolean);
      } catch (e) {
        return [images];
      }
    }
    if (Array.isArray(images) && images.length > 0) {
      return images.filter(Boolean);
    }
    return uri ? [uri] : [];
  }, [images, uri]);

  const imgListRef = useRef(parsedImages);
  imgListRef.current = parsedImages;

  const hasFooter = Boolean(footer);
  const hasFooterRef = useRef(hasFooter);
  hasFooterRef.current = hasFooter;

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const [curIdx, setCurIdx] = useState(initialIndex || 0);
  const curIdxRef = useRef(initialIndex || 0);

  const initW = winDim.width || Dimensions.get('window').width || 393;
  const initH = winDim.height || Dimensions.get('window').height || 852;

  const [stageSize, setStageSize] = useState({ w: initW, h: initH });
  const curStageRef = useRef({ w: initW, h: initH });
  const baseStageRef = useRef({ w: initW, h: initH });
  const stageWinRef = useRef({ x: 0, y: 0, w: initW, h: initH });
  const aspectMapRef = useRef({});

  const [kbOverlap, setKbOverlap] = useState(0);
  const [kbOpen, setKbOpen] = useState(false);
  const kbOpenRef = useRef(false);

  const trackX = useRef(new Animated.Value(0)).current;
  const scaleAnim = useRef(new Animated.Value(1)).current;
  const panX = useRef(new Animated.Value(0)).current;
  const panY = useRef(new Animated.Value(0)).current;
  const bgOpacity = useRef(new Animated.Value(1)).current;

  // 리렌더링 시 네이티브 Transform 노드가 재생성되어 스프링이 끊기는 현상 방지
  const trackTransformStyle = useMemo(
    () => ({ transform: [{ translateX: trackX }] }),
    [trackX]
  );
  const activeZoomStyle = useMemo(
    () => ({
      transform: [{ translateX: panX }, { translateY: panY }, { scale: scaleAnim }],
    }),
    [panX, panY, scaleAnim]
  );

  const gestureRef = useRef({
    mode: 'IDLE', // 'IDLE' | 'SWIPE_X' | 'DISMISS_Y' | 'ZOOM_PAN'
    s: 1,
    x: 0,
    y: 0,
    swipeDx: 0,
    touchCount: 0,
    grantX: 0,
    grantY: 0,
    lastMidX: 0,
    lastMidY: 0,
    lastDist: 0,
    grantTs: 0,
    moved: false,
    lastTapTs: 0,
    lastTapX: 0,
    lastTapY: 0,
  });

  const getActiveFitSize = () => {
    const bw = Math.max(1, baseStageRef.current.w);
    const bh = Math.max(1, baseStageRef.current.h);
    const asp = aspectMapRef.current[curIdxRef.current];
    if (!asp || asp <= 0) return { w: bw, h: bh };
    const stageRatio = bw / bh;
    if (asp > stageRatio) {
      return { w: bw, h: Math.max(80, Math.round(bw / asp)) };
    }
    return { w: Math.max(80, Math.round(bh * asp)), h: bh };
  };

  const clampZoomCoords = (nx, ny, ns) => {
    const { w: fw, h: fh } = getActiveFitSize();
    const { w: vw, h: vh } = curStageRef.current;
    const sw = fw * ns;
    const sh = fh * ns;

    const slackX = hasFooterRef.current && ns > 1.05 ? Math.min(88, Math.round(vw * 0.22)) : 0;
    const slackY =
      hasFooterRef.current && (ns > 1.05 || sh > vh) ? Math.min(92, Math.round(vh * 0.24)) : 0;

    const maxX = sw > vw ? (sw - vw) / 2 + slackX : slackX;
    const maxY = sh > vh ? (sh - vh) / 2 + slackY : slackY;

    return {
      x: Math.max(-maxX, Math.min(maxX, nx)),
      y: Math.max(-maxY, Math.min(maxY, ny)),
    };
  };

  const setZoomTransformImmediate = (nx, ny, ns) => {
    const effScale = Math.max(0.84, Math.min(5.5, ns));
    const clamped =
      effScale > 1 ? clampZoomCoords(nx, ny, effScale) : { x: nx * 0.35, y: ny * 0.35 };
    const g = gestureRef.current;
    g.s = effScale;
    g.x = clamped.x;
    g.y = clamped.y;
    scaleAnim.setValue(effScale);
    panX.setValue(clamped.x);
    panY.setValue(clamped.y);
  };

  const springZoomTransformTo = (nx, ny, ns) => {
    const isReset = ns <= 1.04;
    const targetS = isReset ? 1 : ns;
    const clamped = isReset ? { x: 0, y: 0 } : clampZoomCoords(nx, ny, targetS);
    const g = gestureRef.current;
    g.s = targetS;
    g.x = clamped.x;
    g.y = clamped.y;

    Animated.parallel([
      Animated.spring(scaleAnim, {
        toValue: targetS,
        useNativeDriver: true,
        stiffness: 280,
        damping: 28,
        mass: 0.85,
      }),
      Animated.spring(panX, {
        toValue: clamped.x,
        useNativeDriver: true,
        stiffness: 280,
        damping: 28,
        mass: 0.85,
      }),
      Animated.spring(panY, {
        toValue: clamped.y,
        useNativeDriver: true,
        stiffness: 280,
        damping: 28,
        mass: 0.85,
      }),
      Animated.timing(bgOpacity, {
        toValue: 1,
        duration: 140,
        useNativeDriver: true,
      }),
    ]).start();
  };

  const measureStageInWindow = () => {
    if (stageRef.current?.measureInWindow) {
      stageRef.current.measureInWindow((x, y, w, h) => {
        if (w > 0 && h > 0) {
          stageWinRef.current = { x, y, w, h };
        }
      });
    }
  };

  useEffect(() => {
    if (!visible) {
      kbOpenRef.current = false;
      setKbOpen(false);
      setKbOverlap(0);
      return;
    }
    const maxIdx = Math.max(0, imgListRef.current.length - 1);
    const safeIdx = Math.min(maxIdx, Math.max(0, initialIndex || 0));
    curIdxRef.current = safeIdx;
    setCurIdx(safeIdx);

    const stride = curStageRef.current.w + SLIDE_GAP;
    trackX.stopAnimation();
    trackX.setValue(-safeIdx * stride);

    const g = gestureRef.current;
    g.mode = 'IDLE';
    g.s = 1;
    g.x = 0;
    g.y = 0;
    g.swipeDx = 0;
    scaleAnim.setValue(1);
    panX.setValue(0);
    panY.setValue(0);
    bgOpacity.setValue(1);

    setTimeout(measureStageInWindow, 50);
  }, [visible, initialIndex, uri]);

  useEffect(() => {
    gestureRef.current.s = 1;
    gestureRef.current.x = 0;
    gestureRef.current.y = 0;
    scaleAnim.setValue(1);
    panX.setValue(0);
    panY.setValue(0);
    bgOpacity.setValue(1);
  }, [curIdx]);

  useEffect(() => {
    if (!visible || !hasFooter) return;
    const showEv = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEv = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const onShow = (e) => {
      const winH = Dimensions.get('window').height;
      const kbH = e?.endCoordinates?.height || 290;
      const kbScreenY = e?.endCoordinates?.screenY || winH - kbH;

      const applyOv = (ov) => {
        const cleanOv = Math.max(0, Math.round(ov));
        kbOpenRef.current = true;
        setKbOpen(true);
        setKbOverlap(cleanOv);
        setTimeout(() => {
          measureStageInWindow();
          const g = gestureRef.current;
          const clamped = clampZoomCoords(g.x, g.y, g.s);
          if (Math.abs(clamped.x - g.x) > 1 || Math.abs(clamped.y - g.y) > 1) {
            springZoomTransformTo(clamped.x, clamped.y, g.s);
          }
        }, 45);
      };

      if (rootRef.current?.measureInWindow) {
        rootRef.current.measureInWindow((_x, y, _w, h) => {
          if (h > 0) applyOv(y + h - kbScreenY);
          else applyOv(Platform.OS === 'ios' ? kbH : 0);
        });
      } else {
        applyOv(Platform.OS === 'ios' ? kbH : 0);
      }
    };

    const onHide = () => {
      kbOpenRef.current = false;
      setKbOpen(false);
      setKbOverlap(0);
      setTimeout(() => {
        measureStageInWindow();
        const g = gestureRef.current;
        springZoomTransformTo(g.x, g.y, g.s);
      }, 45);
    };

    const s1 = Keyboard.addListener(showEv, onShow);
    const s2 = Keyboard.addListener(hideEv, onHide);
    return () => {
      s1.remove();
      s2.remove();
    };
  }, [visible, hasFooter]);

  const finishGesture = (gs) => {
    const g = gestureRef.current;
    const now = Date.now();

    // 1) 더블 탭 확대 / 복귀 (2.5배 <-> 1배)
    if (!g.moved && g.touchCount <= 1 && now - g.grantTs < 260) {
      if (
        now - g.lastTapTs < 300 &&
        Math.hypot(g.grantX - g.lastTapX, g.grantY - g.lastTapY) < 38
      ) {
        g.lastTapTs = 0;
        g.mode = 'IDLE';
        g.swipeDx = 0;
        g.touchCount = 0;
        if (g.s > 1.06) {
          springZoomTransformTo(0, 0, 1);
        } else {
          const sw = stageWinRef.current;
          const fx = g.grantX - (sw.x + sw.w / 2);
          const fy = g.grantY - (sw.y + sw.h / 2);
          const targetS = 2.5;
          springZoomTransformTo(-targetS * fx, -targetS * fy, targetS);
        }
        return;
      }
      g.lastTapTs = now;
      g.lastTapX = g.grantX;
      g.lastTapY = g.grantY;
    }

    // 2) 좌우 슬라이드 페이지 전환 판정 (JS 제스처 실측 이동량 swipeDx + 속도 vx 기준)
    if (g.mode === 'SWIPE_X') {
      const idx = curIdxRef.current;
      const count = imgListRef.current.length;
      const stageW = Math.max(1, curStageRef.current.w);
      const stride = stageW + SLIDE_GAP;
      const rawDx = g.swipeDx !== 0 ? g.swipeDx : gs?.dx || 0;
      const vx = gs?.vx || 0;

      let nextIdx = idx;
      if ((rawDx < -stageW * 0.14 || (rawDx < -14 && vx < -0.18)) && idx < count - 1) {
        nextIdx = idx + 1;
      } else if ((rawDx > stageW * 0.14 || (rawDx > 14 && vx > 0.18)) && idx > 0) {
        nextIdx = idx - 1;
      }

      g.swipeDx = 0;
      if (nextIdx !== idx) {
        curIdxRef.current = nextIdx;
        setCurIdx(nextIdx);
      }

      Animated.spring(trackX, {
        toValue: -nextIdx * stride,
        velocity: vx * 850,
        stiffness: 300,
        damping: 32,
        mass: 0.85,
        useNativeDriver: true,
      }).start();
    } else if (g.mode === 'DISMISS_Y') {
      // 3) 세로 스와이프 닫기
      const dy = gs?.dy || 0;
      const vy = gs?.vy || 0;
      if (Math.abs(dy) > 100 || (Math.abs(dy) > 36 && Math.abs(vy) > 0.65)) {
        g.mode = 'IDLE';
        g.touchCount = 0;
        Keyboard.dismiss();
        if (onCloseRef.current) onCloseRef.current();
        return;
      }
      springZoomTransformTo(0, 0, 1);
    } else if (g.mode === 'ZOOM_PAN') {
      // 4) 핀치 줌 경계 정돈
      if (g.s <= 1.04) {
        springZoomTransformTo(0, 0, 1);
      } else {
        springZoomTransformTo(g.x, g.y, g.s);
      }
    }

    g.swipeDx = 0;
    g.mode = 'IDLE';
    g.touchCount = 0;
  };

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_e, gs) =>
        Math.abs(gs.dx) > 2 || Math.abs(gs.dy) > 2 || gs.numberActiveTouches >= 2,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        measureStageInWindow();
        const t = e.nativeEvent.touches || [];
        const g = gestureRef.current;
        g.touchCount = t.length;
        g.moved = false;
        g.swipeDx = 0;
        g.grantTs = Date.now();

        const stride = curStageRef.current.w + SLIDE_GAP;
        trackX.stopAnimation();

        if (t.length >= 2) {
          g.mode = 'ZOOM_PAN';
          trackX.setValue(-curIdxRef.current * stride);
          bgOpacity.setValue(1);
          g.lastMidX = (t[0].pageX + t[1].pageX) / 2;
          g.lastMidY = (t[0].pageY + t[1].pageY) / 2;
          g.lastDist = Math.max(1, hypot2(t));
        } else if (t.length === 1) {
          g.grantX = t[0].pageX;
          g.grantY = t[0].pageY;
          g.lastMidX = t[0].pageX;
          g.lastMidY = t[0].pageY;

          const fit = getActiveFitSize();
          const canPanVerticalInKb =
            kbOpenRef.current && fit.h * g.s > curStageRef.current.h + 6;

          if (g.s > 1.04 || canPanVerticalInKb) {
            g.mode = 'ZOOM_PAN';
          } else {
            trackX.setValue(-curIdxRef.current * stride);
            g.mode = 'IDLE';
          }
        }
      },
      onPanResponderMove: (e, gs) => {
        const t = e.nativeEvent.touches || [];
        const g = gestureRef.current;
        if (t.length === 0) return;

        // 두 손가락 핀치 줌
        if (t.length >= 2) {
          if (g.mode !== 'ZOOM_PAN') {
            g.mode = 'ZOOM_PAN';
            g.swipeDx = 0;
            const stride = curStageRef.current.w + SLIDE_GAP;
            trackX.setValue(-curIdxRef.current * stride);
            bgOpacity.setValue(1);
            if (g.s <= 1.02) {
              g.x = 0;
              g.y = 0;
              panX.setValue(0);
              panY.setValue(0);
            }
          }

          if (t.length !== g.touchCount) {
            g.touchCount = t.length;
            g.lastMidX = (t[0].pageX + t[1].pageX) / 2;
            g.lastMidY = (t[0].pageY + t[1].pageY) / 2;
            g.lastDist = Math.max(1, hypot2(t));
            return;
          }

          g.moved = true;
          const midX = (t[0].pageX + t[1].pageX) / 2;
          const midY = (t[0].pageY + t[1].pageY) / 2;
          const dist = Math.max(1, hypot2(t));

          const sw = stageWinRef.current;
          const centerX = sw.x + sw.w / 2;
          const centerY = sw.y + sw.h / 2;

          const fx = midX - centerX;
          const fy = midY - centerY;
          const lastFx = g.lastMidX - centerX;
          const lastFy = g.lastMidY - centerY;

          const rawNextScale = g.s * (dist / Math.max(1, g.lastDist));
          const nextScale = Math.min(5.5, Math.max(0.84, rawNextScale));
          const ratio = nextScale / Math.max(0.1, g.s);

          const nx = fx - ratio * (lastFx - g.x);
          const ny = fy - ratio * (lastFy - g.y);

          g.lastMidX = midX;
          g.lastMidY = midY;
          g.lastDist = dist;

          setZoomTransformImmediate(nx, ny, nextScale);
          return;
        }

        if (g.touchCount >= 2) {
          g.touchCount = 1;
          g.lastMidX = t[0].pageX;
          g.lastMidY = t[0].pageY;
          return;
        }

        const totalDx = t[0].pageX - g.grantX || gs?.dx || 0;
        const totalDy = t[0].pageY - g.grantY || gs?.dy || 0;
        const dx = t[0].pageX - g.lastMidX;
        const dy = t[0].pageY - g.lastMidY;
        g.lastMidX = t[0].pageX;
        g.lastMidY = t[0].pageY;

        if (!g.moved && Math.hypot(totalDx, totalDy) > 8) {
          g.moved = true;
        }

        // 엄지 대각선 스와이프도 가로 슬라이드로 자연스럽게 인식되도록 가로 우선 방향 잠금 적용
        if (g.mode === 'IDLE' && g.moved) {
          const count = imgListRef.current.length;
          if (count > 1 && Math.abs(totalDx) * 1.4 >= Math.abs(totalDy)) {
            g.mode = 'SWIPE_X';
          } else if (!hasFooterRef.current && !kbOpenRef.current && Math.abs(totalDy) > Math.abs(totalDx)) {
            g.mode = 'DISMISS_Y';
          } else if (count > 1) {
            g.mode = 'SWIPE_X';
          } else if (!hasFooterRef.current && !kbOpenRef.current) {
            g.mode = 'DISMISS_Y';
          } else {
            g.mode = 'ZOOM_PAN';
          }
        }

        if (g.mode === 'SWIPE_X') {
          g.swipeDx = totalDx;
          const idx = curIdxRef.current;
          const count = imgListRef.current.length;
          const stride = curStageRef.current.w + SLIDE_GAP;
          let effDx = totalDx;
          if ((idx === 0 && totalDx > 0) || (idx >= count - 1 && totalDx < 0)) {
            effDx = totalDx * 0.25;
          }
          trackX.setValue(-idx * stride + effDx);
        } else if (g.mode === 'DISMISS_Y') {
          panX.setValue(totalDx * 0.35);
          panY.setValue(totalDy);
          const shrink = 1 - Math.min(0.16, Math.abs(totalDy) / 1400);
          scaleAnim.setValue(shrink);
          const op = 1 - Math.min(0.68, Math.abs(totalDy) / 380);
          bgOpacity.setValue(op);
        } else if (g.mode === 'ZOOM_PAN') {
          setZoomTransformImmediate(g.x + dx, g.y + dy, g.s);
        }
      },
      onPanResponderRelease: (_e, gs) => finishGesture(gs),
      onPanResponderTerminate: (_e, gs) => finishGesture(gs),
    })
  ).current;

  if (!visible || parsedImages.length === 0) return null;

  const topOffset = Math.max(insets.top, Platform.OS === 'ios' ? 48 : 18) + 6;
  const stride = stageSize.w + SLIDE_GAP;

  const viewerBody = (
    <View
      ref={rootRef}
      collapsable={false}
      style={[st.root, hasFooter && kbOverlap > 0 ? { paddingBottom: kbOverlap } : null]}
    >
      {!hasFooter && <StatusBar barStyle="light-content" backgroundColor="#000000" />}

      <Animated.View
        style={[StyleSheet.absoluteFill, { backgroundColor: '#000000', opacity: bgOpacity }]}
      />

      <View
        ref={stageRef}
        collapsable={false}
        style={st.stage}
        onLayout={(e) => {
          const { width, height } = e.nativeEvent.layout;
          if (width > 0 && height > 0) {
            const widthChanged = Math.abs(curStageRef.current.w - width) > 1;
            curStageRef.current = { w: width, h: height };
            if (!kbOpenRef.current) {
              baseStageRef.current = { w: width, h: height };
            }
            if (widthChanged || Math.abs(stageSize.h - height) > 2) {
              setStageSize({ w: width, h: height });
              if (gestureRef.current.mode !== 'SWIPE_X') {
                trackX.setValue(-curIdxRef.current * (width + SLIDE_GAP));
              }
            }
            measureStageInWindow();
          }
        }}
        {...panResponder.panHandlers}
      >
        <Animated.View
          style={[
            {
              flexDirection: 'row',
              width: Math.max(stageSize.w, parsedImages.length * stride),
              height: stageSize.h,
            },
            trackTransformStyle,
          ]}
        >
          {parsedImages.map((imgUri, idx) => {
            const isActive = idx === curIdx;
            return (
              <Animated.View
                key={`slide-${idx}`}
                style={[
                  {
                    width: stageSize.w,
                    height: stageSize.h,
                    marginRight: SLIDE_GAP,
                    justifyContent: 'center',
                    alignItems: 'center',
                  },
                  isActive ? activeZoomStyle : null,
                ]}
              >
                <Image
                  source={{ uri: imgUri }}
                  style={{ width: stageSize.w, height: stageSize.h }}
                  contentFit="contain"
                  onLoad={(e) => {
                    const src = e?.source || e?.nativeEvent?.source || e?.nativeEvent;
                    const sw = Number(src?.width) || 0;
                    const sh = Number(src?.height) || 0;
                    if (sw > 0 && sh > 0) {
                      aspectMapRef.current[idx] = sw / sh;
                    }
                  }}
                />
              </Animated.View>
            );
          })}
        </Animated.View>
      </View>

      <View style={[st.floatingTopRow, { top: topOffset }]} pointerEvents="box-none">
        <View />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {hasFooter && kbOpen && (
            <TouchableOpacity style={st.kbHidePill} onPress={() => Keyboard.dismiss()}>
              <Text style={st.kbHideTxt}>키보드 닫기</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity
            style={st.closeCircle}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            onPress={() => {
              Keyboard.dismiss();
              onClose();
            }}
          >
            <Ionicons name="close" size={21} color="#FFFFFF" />
          </TouchableOpacity>
        </View>
      </View>

      {!hasFooter && parsedImages.length > 1 && (
        <View
          style={[st.dotsWrap, { bottom: Math.max(insets.bottom, 16) + 12 }]}
          pointerEvents="none"
        >
          {parsedImages.length <= 10 ? (
            <View style={st.dotsPill}>
              {parsedImages.map((_, i) => (
                <View key={i} style={[st.dot, i === curIdx ? st.dotActive : st.dotInactive]} />
              ))}
            </View>
          ) : (
            <View style={st.dotsPill}>
              <Text style={st.pageCountTxt}>
                {curIdx + 1} / {parsedImages.length}
              </Text>
            </View>
          )}
        </View>
      )}

      {hasFooter ? (
        <View style={[st.footer, { paddingBottom: kbOpen ? 10 : Math.max(insets.bottom, 12) }]}>
          {footer}
        </View>
      ) : null}
    </View>
  );

  if (!hasFooter) {
    return (
      <Modal
        visible={visible}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => {
          Keyboard.dismiss();
          onClose();
        }}
      >
        {viewerBody}
      </Modal>
    );
  }

  return viewerBody;
}

export default SmartZoomView;

const st = StyleSheet.create({
  root: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 99999,
    elevation: 99999,
  },
  stage: {
    flex: 1,
    overflow: 'hidden',
  },
  floatingTopRow: {
    position: 'absolute',
    left: 16,
    right: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  closeCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(28, 28, 30, 0.72)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  kbHidePill: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 16,
    backgroundColor: 'rgba(28, 28, 30, 0.82)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.18)',
  },
  kbHideTxt: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  dotsWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  dotsPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(28, 28, 30, 0.62)',
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 14,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  dotActive: {
    backgroundColor: '#FFFFFF',
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  dotInactive: {
    backgroundColor: 'rgba(255, 255, 255, 0.35)',
  },
  pageCountTxt: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '700',
  },
  footer: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    paddingHorizontal: 14,
    paddingTop: 10,
  },
});
