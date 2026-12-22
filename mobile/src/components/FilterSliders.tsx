import * as Haptics from 'expo-haptics';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  PanResponder,
  StyleSheet,
  Text,
  View,
  type AccessibilityActionEvent,
  type GestureResponderEvent,
  type LayoutChangeEvent,
} from 'react-native';

import { fraction, nearerThumb, snap, valueAt } from '../lib/slider';
import { colors, fonts } from '../lib/theme';

/** Space at each end of a track, so a thumb at either end is still fully on screen and easy to grab. */
const INSET = 16;

type DragHandlers = { onDragStart?: () => void; onDragEnd?: () => void };

type TrackProps = DragHandlers & {
  min: number;
  max: number;
  step: number;
  /** One value for a single thumb, two for a range. */
  values: number[];
  /** Called while dragging, with the live values. */
  onMove: (values: number[]) => void;
  /** Called once the finger lifts. */
  onRelease: (values: number[]) => void;
  disabled?: boolean;
  height: number;
  /** Distance from the top of the touch strip to the middle of the rail. */
  railY: number;
  railHeight: number;
  thumbSize: number;
  /** Fill from the thumb to the right end (a "minimum" filter keeps everything above it). */
  fillRight?: boolean;
  format: (v: number) => string;
  /** Distance from the top of the strip to the top of the value bubble while dragging. */
  bubbleY: number;
  /** Drawn behind the rail, across the usable width (the year histogram). */
  behind?: ReactNode;
  labels: string[];
};

/**
 * A touch strip as tall as `height` that holds the rail and one or two thumbs. A touch anywhere
 * on the strip jumps the nearest thumb there; dragging moves it, with a bubble over the finger
 * showing the exact value and a light tick of haptics on each step.
 */
function Track(p: TrackProps) {
  const [width, setWidth] = useState(0);
  const [live, setLive] = useState<number[] | null>(null);
  const [active, setActive] = useState<number | null>(null);
  const props = useRef(p);
  props.current = p;
  const widthRef = useRef(0);
  const drag = useRef<{ thumb: number; startX: number; values: number[] } | null>(null);

  const values = live ?? p.values;

  const place = (x: number) => {
    const d = drag.current;
    const { min, max, step } = props.current;
    if (!d) return;
    const v = valueAt(x, widthRef.current, INSET, min, max, step);
    const next = [...d.values];
    if (next.length === 2) {
      // Thumbs can meet but not cross.
      next[d.thumb] = d.thumb === 0 ? Math.min(v, next[1]) : Math.max(v, next[0]);
    } else next[0] = v;
    if (next.some((n, i) => n !== d.values[i])) {
      d.values = next;
      setLive(next);
      props.current.onMove(next);
      Haptics.selectionAsync().catch(() => {});
    }
  };

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => !props.current.disabled,
      onMoveShouldSetPanResponder: () => !props.current.disabled,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e: GestureResponderEvent) => {
        const { min, max, step, values: vs } = props.current;
        const x = e.nativeEvent.locationX;
        const v = valueAt(x, widthRef.current, INSET, min, max, step);
        const thumb = vs.length === 2 ? (nearerThumb(v, vs[0], vs[1], max) === 'lo' ? 0 : 1) : 0;
        drag.current = { thumb, startX: x, values: [...vs] };
        setActive(thumb);
        setLive([...vs]);
        props.current.onDragStart?.();
        place(x);
      },
      onPanResponderMove: (_e, g) => {
        if (drag.current) place(drag.current.startX + g.dx);
      },
      onPanResponderRelease: () => finish(),
      onPanResponderTerminate: () => finish(),
    }),
  ).current;

  function finish() {
    const d = drag.current;
    drag.current = null;
    setActive(null);
    setLive(null);
    props.current.onDragEnd?.();
    if (d) props.current.onRelease(d.values);
  }

  // A new value from outside (Reset) while not dragging simply shows.
  useEffect(() => {
    if (!drag.current) setLive(null);
  }, [p.values]);

  const usable = Math.max(0, width - INSET * 2);
  const xOf = (v: number) => INSET + fraction(v, p.min, p.max) * usable;
  const xs = values.map(xOf);
  const fillLeft = values.length === 2 ? xs[0] : p.fillRight ? xs[0] : INSET;
  const fillRight = values.length === 2 ? xs[1] : p.fillRight ? INSET + usable : xs[0];

  const adjust = (i: number) => (e: AccessibilityActionEvent) => {
    const dir = e.nativeEvent.actionName === 'increment' ? 1 : e.nativeEvent.actionName === 'decrement' ? -1 : 0;
    if (!dir) return;
    const next = [...p.values];
    let v = snap(next[i] + dir * p.step, p.min, p.max, p.step);
    if (next.length === 2) v = i === 0 ? Math.min(v, next[1]) : Math.max(v, next[0]);
    next[i] = v;
    p.onRelease(next);
  };

  return (
    <View
      style={{ height: p.height, opacity: p.disabled ? 0.4 : 1 }}
      onLayout={(e: LayoutChangeEvent) => {
        widthRef.current = e.nativeEvent.layout.width;
        setWidth(e.nativeEvent.layout.width);
      }}
      {...pan.panHandlers}
    >
      {/* Everything drawn inside ignores touches, so locationX is always measured from the strip. */}
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        {p.behind && <View style={{ position: 'absolute', left: INSET, right: INSET, top: 0, height: p.railY }}>{p.behind}</View>}
        <View
          style={[
            styles.rail,
            { left: INSET, right: INSET, top: p.railY - p.railHeight / 2, height: p.railHeight, borderRadius: p.railHeight },
          ]}
        />
        {width > 0 && (
          <View
            style={[
              styles.fill,
              {
                left: fillLeft,
                width: Math.max(0, fillRight - fillLeft),
                top: p.railY - p.railHeight / 2,
                height: p.railHeight,
                borderRadius: p.railHeight,
              },
            ]}
          />
        )}
        {width > 0 &&
          xs.map((x, i) => (
            <View
              key={`t${i}`}
              accessible
              accessibilityRole="adjustable"
              accessibilityLabel={p.labels[i]}
              accessibilityValue={{ text: p.format(values[i]) }}
              accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
              onAccessibilityAction={adjust(i)}
              style={[
                styles.thumb,
                {
                  width: p.thumbSize,
                  height: p.thumbSize,
                  borderRadius: p.thumbSize / 2,
                  left: x - p.thumbSize / 2,
                  top: p.railY - p.thumbSize / 2,
                },
                active === i && styles.thumbActive,
              ]}
            />
          ))}
        {width > 0 && active !== null && (
          <View style={[styles.bubbleWrap, { top: p.bubbleY, left: xs[active] - 40 }]}>
            <View style={styles.bubble}>
              <Text style={styles.bubbleText}>{p.format(values[active])}</Text>
            </View>
            <View style={styles.bubbleTip} />
          </View>
        )}
      </View>
    </View>
  );
}

function Ticks({ ticks, min, max }: { ticks: [number, string][]; min: number; max: number }) {
  const [width, setWidth] = useState(0);
  const usable = Math.max(0, width - INSET * 2);
  return (
    <View style={styles.ticks} onLayout={(e) => setWidth(e.nativeEvent.layout.width)} importantForAccessibility="no-hide-descendants">
      {width > 0 &&
        ticks.map(([v, label]) => (
          <Text key={v} style={[styles.tick, { left: INSET + fraction(v, min, max) * usable - 20 }]}>
            {label}
          </Text>
        ))}
    </View>
  );
}

type ScoreSliderProps = DragHandlers & {
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (v: number) => void;
  /** Called while dragging, so the heading can show the live value too. */
  onLive?: (v: number | null) => void;
  format: (v: number) => string;
  ticks: [number, string][];
  label: string;
  disabled?: boolean;
};

/** A minimum-score slider: big thumb, full-height touch strip, value bubble while dragging. */
export function ScoreSlider(p: ScoreSliderProps) {
  return (
    <View>
      <Track
        min={p.min}
        max={p.max}
        step={p.step}
        values={[p.value]}
        onMove={(v) => p.onLive?.(v[0])}
        onRelease={(v) => {
          p.onLive?.(null);
          if (v[0] !== p.value) p.onChange(v[0]);
        }}
        onDragStart={p.onDragStart}
        onDragEnd={p.onDragEnd}
        disabled={p.disabled}
        height={60}
        railY={38}
        railHeight={6}
        thumbSize={30}
        bubbleY={-14}
        fillRight
        format={p.format}
        labels={[p.label]}
      />
      <Ticks ticks={p.ticks} min={p.min} max={p.max} />
    </View>
  );
}

type YearSliderProps = DragHandlers & {
  min: number;
  max: number;
  from: number;
  to: number;
  onChange: (from: number, to: number) => void;
  /** Titles per bin, matching `bins`; null while loading or if it couldn't be loaded. */
  counts: number[] | null;
  bins: { from: number; to: number }[];
  heights: number[];
};

const BARS_TOP = 34;
const BARS_HEIGHT = 50;

/** A year range slider with a histogram of titles per year behind it, and From / To boxes. */
export function YearHistogramSlider(p: YearSliderProps) {
  const [live, setLive] = useState<number[] | null>(null);
  const [lo, hi] = live ?? [p.from, p.to];
  const bars = (
    <View style={styles.bars}>
      {p.bins.map((b, i) => {
        const on = b.to >= lo && b.from <= hi;
        const h = p.counts ? p.heights[i] ?? 0 : 0;
        return (
          <View
            key={b.from}
            style={[styles.bar, { height: 2 + h * (BARS_HEIGHT - 2) }, on ? styles.barOn : styles.barOff]}
          />
        );
      })}
    </View>
  );
  return (
    <View style={{ gap: 10 }}>
      <Track
        min={p.min}
        max={p.max}
        step={1}
        values={[p.from, p.to]}
        onMove={setLive}
        onRelease={(v) => {
          setLive(null);
          if (v[0] !== p.from || v[1] !== p.to) p.onChange(v[0], v[1]);
        }}
        onDragStart={p.onDragStart}
        onDragEnd={p.onDragEnd}
        height={BARS_TOP + BARS_HEIGHT + 28}
        railY={BARS_TOP + BARS_HEIGHT + 8}
        railHeight={4}
        thumbSize={28}
        bubbleY={0}
        format={String}
        labels={['From year', 'To year']}
        behind={<View style={{ position: 'absolute', left: 0, right: 0, top: BARS_TOP, height: BARS_HEIGHT }}>{bars}</View>}
      />
      <View style={styles.boxes}>
        <View style={styles.box}>
          <Text style={styles.boxLabel}>From</Text>
          <Text style={styles.boxValue}>{lo}</Text>
        </View>
        <Text style={styles.dash}>–</Text>
        <View style={styles.box}>
          <Text style={styles.boxLabel}>To</Text>
          <Text style={styles.boxValue}>{hi}</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  rail: { position: 'absolute', backgroundColor: colors.line },
  fill: { position: 'absolute', backgroundColor: colors.red },
  thumb: {
    position: 'absolute',
    backgroundColor: colors.red,
    borderWidth: 3,
    borderColor: colors.sheet,
    elevation: 3,
  },
  thumbActive: { transform: [{ scale: 1.25 }], borderColor: 'rgba(227,48,60,0.35)' },
  bubbleWrap: { position: 'absolute', width: 80, alignItems: 'center' },
  bubble: { backgroundColor: colors.text, borderRadius: 9, paddingHorizontal: 11, paddingVertical: 6, elevation: 6 },
  bubbleText: { color: colors.bg, fontFamily: fonts.bodyHeavy, fontSize: 17, fontVariant: ['tabular-nums'] },
  bubbleTip: {
    width: 10,
    height: 10,
    marginTop: -6,
    backgroundColor: colors.text,
    transform: [{ rotate: '45deg' }],
  },
  ticks: { height: 16, marginTop: -6 },
  tick: {
    position: 'absolute',
    width: 40,
    textAlign: 'center',
    color: colors.muted,
    fontFamily: fonts.body,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  bars: { flex: 1, flexDirection: 'row', alignItems: 'flex-end', gap: 2 },
  bar: { flex: 1, borderTopLeftRadius: 2, borderTopRightRadius: 2 },
  barOn: { backgroundColor: colors.red },
  barOff: { backgroundColor: colors.line },
  boxes: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  box: {
    flex: 1,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  boxLabel: { color: colors.muted, fontFamily: fonts.body, fontSize: 11, marginBottom: 2 },
  boxValue: { color: colors.text, fontFamily: fonts.display, fontSize: 22, fontVariant: ['tabular-nums'] },
  dash: { color: colors.muted, fontSize: 16 },
});
