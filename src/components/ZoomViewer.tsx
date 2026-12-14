// Full-screen picture viewer for the ArtScroll and Frank pictures (2026-12-13).
// Works the same on the web version and in the app: turn the phone sideways for a bigger picture (the screen may
// rotate while the viewer is open), pinch to zoom, drag to move, double-tap to zoom in / back out, + and − buttons.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Image, Modal, PanResponder, Platform, Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';

export type ViewerAction = { label: string; onPress: () => void };

const MAX = 6; // largest zoom
const TAP_ZOOM = 2.5; // zoom of a double-tap

type Pt = { x: number; y: number };

export function ZoomViewer({ title, uri, imgW, imgH, onClose, children, label, actions }: {
  title: string;
  uri: string;
  imgW: number;
  imgH: number;
  onClose: () => void;
  /** drawn over the picture in its own coordinates (0–1 of the width/height), zoomed with it */
  children?: (w: number, h: number) => React.ReactNode;
  label?: string;
  /** buttons under the picture ("Whole page ›", "See also: X ›") */
  actions?: ViewerAction[];
}) {
  const { width, height } = useWindowDimensions();
  const BAR = 52;
  const FOOT = actions?.length ? 54 : 0;
  const areaW = width;
  const areaH = height - BAR - FOOT;
  // the picture at zoom 1: as large as it fits
  const fit = Math.min((areaW - 16) / imgW, (areaH - 16) / imgH);
  const baseW = imgW * fit;
  const baseH = imgH * fit;
  const landscape = width > height;

  // let the app turn sideways while the viewer is open (the web version always can)
  useEffect(() => {
    if (Platform.OS === 'web') return;
    let SO: any = null;
    try { SO = require('expo-screen-orientation'); } catch { return; }
    SO.unlockAsync?.().catch(() => {});
    return () => { SO.lockAsync?.(SO.OrientationLock.PORTRAIT_UP).catch(() => {}); };
  }, []);

  const scale = useRef(new Animated.Value(1)).current;
  const tx = useRef(new Animated.Value(0)).current;
  const ty = useRef(new Animated.Value(0)).current;
  const cur = useRef({ s: 1, x: 0, y: 0 });
  const [zoomed, setZoomed] = useState(false);
  const dims = useRef({ baseW, baseH, areaW, areaH });
  dims.current = { baseW, baseH, areaW, areaH };

  const clamp = (s: number, x: number, y: number) => {
    const { baseW: bw, baseH: bh, areaW: aw, areaH: ah } = dims.current;
    s = Math.max(1, Math.min(MAX, s));
    const mx = Math.max(0, (bw * s - aw) / 2 + 8);
    const my = Math.max(0, (bh * s - ah) / 2 + 8);
    return { s, x: Math.max(-mx, Math.min(mx, x)), y: Math.max(-my, Math.min(my, y)) };
  };
  const apply = (v: { s: number; x: number; y: number }, animate = false) => {
    cur.current = v;
    setZoomed(v.s > 1.01);
    if (animate) {
      Animated.parallel([
        Animated.timing(scale, { toValue: v.s, duration: 180, useNativeDriver: Platform.OS !== 'web' }),
        Animated.timing(tx, { toValue: v.x, duration: 180, useNativeDriver: Platform.OS !== 'web' }),
        Animated.timing(ty, { toValue: v.y, duration: 180, useNativeDriver: Platform.OS !== 'web' }),
      ]).start();
    } else {
      scale.setValue(v.s); tx.setValue(v.x); ty.setValue(v.y);
    }
  };
  /** zoom to scale s keeping the point p (relative to the centre of the picture area) in place */
  const zoomAt = (s: number, p: Pt, animate = true) => {
    const c = cur.current;
    const u = { x: (p.x - c.x) / c.s, y: (p.y - c.y) / c.s };
    const ns = Math.max(1, Math.min(MAX, s));
    apply(clamp(ns, p.x - ns * u.x, p.y - ns * u.y), animate);
  };

  // window resized or phone turned: back to the whole picture
  useEffect(() => { apply({ s: 1, x: 0, y: 0 }); }, [width, height]); // eslint-disable-line react-hooks/exhaustive-deps

  const g = useRef({ n: 0, d0: 0, s0: 1, x0: 0, y0: 0, c0: { x: 0, y: 0 } as Pt, moved: false, lastTap: 0 });
  const areaPos = useRef<Pt>({ x: 0, y: BAR });

  const responder = useMemo(() => {
    const rel = (t: { pageX: number; pageY: number }): Pt => {
      // the viewer covers the whole window; on the web, page coordinates include any scroll of the page behind it
      const sx = Platform.OS === 'web' && typeof window !== 'undefined' ? window.scrollX : 0;
      const sy = Platform.OS === 'web' && typeof window !== 'undefined' ? window.scrollY : 0;
      return {
        x: t.pageX - sx - areaPos.current.x - dims.current.areaW / 2,
        y: t.pageY - sy - areaPos.current.y - dims.current.areaH / 2,
      };
    };
    const start = (touches: any[]) => {
      const c = cur.current;
      const G = g.current;
      G.n = touches.length; G.s0 = c.s; G.x0 = c.x; G.y0 = c.y;
      if (touches.length >= 2) {
        const a = rel(touches[0]), b = rel(touches[1]);
        G.d0 = Math.hypot(a.x - b.x, a.y - b.y) || 1;
        G.c0 = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      } else if (touches.length === 1) {
        G.c0 = rel(touches[0]);
      }
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => { g.current.moved = false; start(e.nativeEvent.touches as any[]); },
      onPanResponderMove: (e) => {
        const touches = e.nativeEvent.touches as any[];
        const G = g.current;
        if (touches.length !== G.n) { start(touches); return; } // a finger was added or lifted
        if (touches.length >= 2) {
          const a = rel(touches[0]), b = rel(touches[1]);
          const d = Math.hypot(a.x - b.x, a.y - b.y);
          const c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
          const s = Math.max(1, Math.min(MAX, (G.s0 * d) / G.d0));
          const u = { x: (G.c0.x - G.x0) / G.s0, y: (G.c0.y - G.y0) / G.s0 };
          apply(clamp(s, c.x - s * u.x, c.y - s * u.y));
          G.moved = true;
        } else if (touches.length === 1) {
          const p = rel(touches[0]);
          const dx = p.x - G.c0.x, dy = p.y - G.c0.y;
          if (Math.abs(dx) + Math.abs(dy) > 6) G.moved = true;
          if (G.moved && cur.current.s > 1.01) apply(clamp(G.s0, G.x0 + dx, G.y0 + dy));
        }
      },
      onPanResponderRelease: (e) => {
        const G = g.current;
        if (!G.moved) {
          const now = Date.now();
          if (now - G.lastTap < 300) {
            G.lastTap = 0;
            if (cur.current.s > 1.01) apply({ s: 1, x: 0, y: 0 }, true);
            else zoomAt(TAP_ZOOM, G.c0);
          } else G.lastTap = now;
        }
        G.n = 0;
      },
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // on a computer: the mouse wheel zooms too
  const wheel = Platform.OS === 'web' ? {
    onWheel: (e: any) => {
      const r = e.currentTarget?.getBoundingClientRect?.();
      const p = r ? { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 } : { x: 0, y: 0 };
      zoomAt(cur.current.s * (e.deltaY < 0 ? 1.15 : 1 / 1.15), p, false);
    },
  } : {};

  const btn = { height: 40, minWidth: 40, paddingHorizontal: 10, borderRadius: 8, borderWidth: 1, borderColor: '#fff', alignItems: 'center' as const, justifyContent: 'center' as const };

  return (
    <Modal visible transparent animationType="fade" supportedOrientations={['portrait', 'landscape', 'landscape-left', 'landscape-right']} onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: '#14181F' }}>
        <View style={{ height: BAR, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, gap: 8 }}>
          <Text numberOfLines={1} style={{ color: '#fff', fontSize: 16, fontWeight: '700', flex: 1 }}>{title}</Text>
          <Pressable onPress={() => zoomAt(cur.current.s / 1.6, { x: 0, y: 0 })} accessibilityLabel="Zoom out" style={btn}><Text style={{ color: '#fff', fontSize: 20 }}>−</Text></Pressable>
          <Pressable onPress={() => zoomAt(cur.current.s * 1.6, { x: 0, y: 0 })} accessibilityLabel="Zoom in" style={btn}><Text style={{ color: '#fff', fontSize: 20 }}>+</Text></Pressable>
          <Pressable onPress={onClose} accessibilityLabel="Close" style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontSize: 22, color: '#fff' }}>✕</Text></Pressable>
        </View>
        <View
          onLayout={(e) => { const l = e.nativeEvent.layout; areaPos.current = { x: l.x, y: l.y }; }}
          style={[{ flex: 1, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }, Platform.OS === 'web' ? ({ touchAction: 'none', userSelect: 'none', cursor: zoomed ? 'grab' : 'zoom-in' } as any) : null]}
          {...responder.panHandlers}
          {...(wheel as any)}
        >
          <Animated.View pointerEvents="none" style={{ width: baseW, height: baseH, transform: [{ translateX: tx }, { translateY: ty }, { scale }] }}>
            <Image source={{ uri }} resizeMode="contain" accessibilityLabel={label ?? title} style={{ width: baseW, height: baseH, backgroundColor: '#fff' }} />
            {children?.(baseW, baseH)}
          </Animated.View>
        </View>
        {!!actions?.length && <ActionBar actions={actions} />}
        {!zoomed && (
          <Text pointerEvents="none" style={{ position: 'absolute', bottom: 18 + FOOT, left: 0, right: 0, textAlign: 'center', color: '#D9DCE3', fontSize: 13 }}>
            {landscape ? 'Pinch or double-tap to zoom · drag to move' : 'Turn your phone sideways for a bigger picture · pinch or double-tap to zoom'}
          </Text>
        )}
      </View>
    </Modal>
  );
}

function ActionBar({ actions }: { actions: ViewerAction[] }) {
  return (
    <ScrollView horizontal style={{ flexGrow: 0, height: 54 }} contentContainerStyle={{ alignItems: 'center', paddingHorizontal: 10, gap: 8, minWidth: '100%', justifyContent: 'center' }}>
      {actions.map((a, i) => (
        <Pressable key={i} onPress={a.onPress} accessibilityRole="button" style={{ height: 40, paddingHorizontal: 14, borderRadius: 20, backgroundColor: '#2C3340', borderWidth: 1, borderColor: '#5A6273', alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: '#fff', fontSize: 15, fontWeight: '600' }}>{a.label}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

export type ViewerPage = { uri: string; w: number; h: number; boxes?: number[][] }; // boxes: [x0, y0, x1, y1], 0-1

/** The whole page(s), one under the other, as wide as the screen; scroll from top to bottom. + / − make them wider
 * (then they also scroll sideways). Boxes: where the entry or the quoted words are (yellow). */
export function PageViewer({ title, pages, onClose, actions, boxStyle = 'mark' }: {
  title: string;
  pages: ViewerPage[];
  onClose: () => void;
  actions?: ViewerAction[];
  boxStyle?: 'mark' | 'frame';
}) {
  const { width, height } = useWindowDimensions();
  const [zoom, setZoom] = useState(1);
  const scroller = useRef<any>(null);
  const landscape = width > height;
  useEffect(() => {
    if (Platform.OS === 'web') return;
    let SO: any = null;
    try { SO = require('expo-screen-orientation'); } catch { return; }
    SO.unlockAsync?.().catch(() => {});
    return () => { SO.lockAsync?.(SO.OrientationLock.PORTRAIT_UP).catch(() => {}); };
  }, []);
  const W = Math.round((width - 8) * zoom);
  const heights = pages.map((p) => Math.round((W * p.h) / p.w));
  // open where the first box is
  const firstY = (() => {
    let y = 0;
    for (let i = 0; i < pages.length; i++) {
      const b = pages[i].boxes?.[0];
      if (b) return y + b[1] * heights[i];
      y += heights[i] + 10;
    }
    return 0;
  })();
  useEffect(() => {
    const t = setTimeout(() => scroller.current?.scrollTo({ y: Math.max(0, firstY - (height - 110) / 3), animated: false }), 60);
    return () => clearTimeout(t);
  }, [W, height]); // eslint-disable-line react-hooks/exhaustive-deps
  const btn = { height: 40, minWidth: 40, paddingHorizontal: 10, borderRadius: 8, borderWidth: 1, borderColor: '#fff', alignItems: 'center' as const, justifyContent: 'center' as const };
  const stack = (
    <View style={{ width: W, gap: 10, paddingVertical: 4 }}>
      {pages.map((p, i) => (
        <View key={i} style={{ width: W, height: heights[i], backgroundColor: '#fff' }}>
          <Image source={{ uri: p.uri }} resizeMode="contain" accessibilityLabel={`${title}, page ${i + 1} of ${pages.length}`} style={{ width: W, height: heights[i] }} />
          {(p.boxes ?? []).map((b, j) => (
            <View key={j} pointerEvents="none" style={boxStyle === 'mark'
              ? { position: 'absolute', left: b[0] * W, top: b[1] * heights[i], width: (b[2] - b[0]) * W, height: (b[3] - b[1]) * heights[i], backgroundColor: 'rgba(255,205,40,0.35)', borderRadius: 2 }
              : { position: 'absolute', left: b[0] * W - 4, top: b[1] * heights[i] - 4, width: (b[2] - b[0]) * W + 8, height: (b[3] - b[1]) * heights[i] + 8, borderWidth: 3, borderColor: '#E0A800', backgroundColor: 'rgba(255,214,80,0.12)', borderRadius: 4 }} />
          ))}
          {pages.length > 1 && (
            <Text style={{ position: 'absolute', right: 6, top: 6, backgroundColor: 'rgba(20,24,31,0.7)', color: '#fff', fontSize: 12, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, overflow: 'hidden' }}>{i + 1}/{pages.length}</Text>
          )}
        </View>
      ))}
    </View>
  );
  return (
    <Modal visible transparent animationType="fade" supportedOrientations={['portrait', 'landscape', 'landscape-left', 'landscape-right']} onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: '#14181F' }}>
        <View style={{ height: 52, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, gap: 8 }}>
          <Text numberOfLines={1} style={{ color: '#fff', fontSize: 16, fontWeight: '700', flex: 1 }}>{title}</Text>
          <Pressable onPress={() => setZoom((z) => Math.max(1, z / 1.5))} accessibilityLabel="Narrower" style={[btn, { opacity: zoom > 1 ? 1 : 0.4 }]}><Text style={{ color: '#fff', fontSize: 20 }}>−</Text></Pressable>
          <Pressable onPress={() => setZoom((z) => Math.min(3.4, z * 1.5))} accessibilityLabel="Wider" style={btn}><Text style={{ color: '#fff', fontSize: 20 }}>+</Text></Pressable>
          <Pressable onPress={onClose} accessibilityLabel="Close" style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontSize: 22, color: '#fff' }}>✕</Text></Pressable>
        </View>
        <ScrollView ref={scroller} style={{ flex: 1 }} contentContainerStyle={{ alignItems: zoom > 1 ? 'flex-start' : 'center', paddingBottom: 30 }}>
          {zoom > 1 ? <ScrollView horizontal contentContainerStyle={{ paddingHorizontal: 4 }}>{stack}</ScrollView> : stack}
        </ScrollView>
        {!!actions?.length && <ActionBar actions={actions} />}
        {!landscape && zoom === 1 && (
          <View pointerEvents="none" style={{ position: 'absolute', bottom: 12 + (actions?.length ? 54 : 0), left: 0, right: 0, alignItems: 'center' }}>
            <Text style={{ color: '#fff', fontSize: 13, backgroundColor: 'rgba(20,24,31,0.85)', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, overflow: 'hidden' }}>Turn your phone sideways for bigger letters · + to zoom</Text>
          </View>
        )}
      </View>
    </Modal>
  );
}
