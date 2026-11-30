import { useEffect, useRef, useState } from "react";
import { Image, PixelRatio, View, type GestureResponderEvent } from "react-native";
import { Maximize, Minus, Plus } from "lucide-react-native";
import { Button, ui } from "./ui";

type Point = { x: number; y: number };
type Size = { width: number; height: number };
type Pose = Point & { scale: number };
const fit = { scale: 1, x: 0, y: 0 };
const maxScale = 5;
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const clamp = (value: number, limit: number) => Math.min(limit, Math.max(-limit, value));

function contact(event: GestureResponderEvent, viewport: Size) {
  const [first, second] = event.nativeEvent.touches;
  const start = first ?? event.nativeEvent;
  const end = second ?? start;
  return {
    x: (start.locationX + end.locationX - viewport.width) / 2,
    y: (start.locationY + end.locationY - viewport.height) / 2,
    spread: second ? Math.hypot(start.locationX - end.locationX, start.locationY - end.locationY) : 0,
    fingers: second ? 2 : 1,
  };
}

export function AttachmentImage({ uri, label, onReady, onError }: {
  uri: string; label: string; onReady: () => void; onError: () => void;
}) {
  const [viewport, setViewport] = useState<Size>({ width: 0, height: 0 });
  const [image, setImage] = useState<Size>();
  const [pose, setPose] = useState(fit);
  const current = useRef<Pose>(fit);
  const lastTap = useRef<(Point & { time: number }) | undefined>(undefined);
  const origin = useRef({ x: 0, y: 0, spread: 0, fingers: 1, pose: fit });
  const gesture = useRef({ dragged: false, startedAt: 0 });

  useEffect(() => {
    let live = true;
    void Image.getSize(uri).then(size => {
      if (!live) return;
      if (size.width > 0 && size.height > 0) setImage(size);
      else onError();
    }, () => { if (live) onError(); });
    return () => { live = false; };
  }, [uri, onError]);

  const fitScale = image ? Math.min(viewport.width / image.width, viewport.height / image.height) : 0;
  const fitted = image ? { width: image.width * fitScale, height: image.height * fitScale } : viewport;
  // Request a readable raster from the image decoder, then fit with a transform.
  // Laying out a tiny initial image can cache a thumbnail that is blurry at every zoom level.
  const decodeScale = image ? Math.min(1, 2400 / Math.max(image.width, image.height)) / PixelRatio.get() : 1;
  const raster = image && { width: image.width * decodeScale, height: image.height * decodeScale };

  function move(from: Pose, scale: number, before: Point = { x: 0, y: 0 }, after: Point = before) {
    const nextScale = Math.min(maxScale, Math.max(1, scale));
    const ratio = nextScale / from.scale;
    const next = {
      scale: nextScale,
      x: clamp(after.x + (from.x - before.x) * ratio, Math.max(0, (fitted.width * nextScale - viewport.width) / 2)),
      y: clamp(after.y + (from.y - before.y) * ratio, Math.max(0, (fitted.height * nextScale - viewport.height) / 2)),
    };
    current.current = next;
    setPose(next);
  }

  function startTouch(event: GestureResponderEvent) {
    const point = contact(event, viewport);
    origin.current = { ...point, pose: current.current };
    gesture.current = { dragged: point.fingers > 1, startedAt: event.nativeEvent.timestamp };
  }

  function moveTouch(event: GestureResponderEvent) {
    const next = contact(event, viewport);
    if (next.fingers !== origin.current.fingers) origin.current = { ...next, pose: current.current };
    const start = origin.current;
    if (next.fingers === 2 || distance(start, next) > 5) gesture.current.dragged = true;
    if (gesture.current.dragged) {
      const scale = start.spread ? start.pose.scale * next.spread / start.spread : start.pose.scale;
      move(start.pose, scale, start, next);
    }
  }

  function endTouch(event: GestureResponderEvent) {
    const time = event.nativeEvent.timestamp;
    const previous = lastTap.current;
    lastTap.current = undefined;
    if (gesture.current.dragged || time - gesture.current.startedAt > 280) return;
    const point = origin.current;
    if (previous && time - previous.time < 300 && distance(previous, point) < 34) {
      move(current.current, current.current.scale > 1 ? 1 : 2.5, point);
    } else lastTap.current = { x: point.x, y: point.y, time };
  }

  return <>
    <View style={[ui.fill, { overflow: "hidden", alignItems: "center", justifyContent: "center" }]}
      onLayout={event => {
        const { width, height } = event.nativeEvent.layout;
        if (width === viewport.width && height === viewport.height) return;
        current.current = fit;
        setPose(fit);
        setViewport({ width, height });
      }}
      testID="attachment-zoom-surface" onStartShouldSetResponder={() => !!image} onResponderGrant={startTouch}
      onResponderMove={moveTouch} onResponderRelease={endTouch} onResponderTerminate={() => { lastTap.current = undefined; }}>
      {!!raster && fitScale > 0 && <View pointerEvents="none" style={{ ...fitted,
        transform: [{ translateX: pose.x }, { translateY: pose.y }, { scale: pose.scale }] }}>
        <Image source={{ uri }} alt={label} testID="attachment-image" resizeMode="contain" resizeMethod="resize" fadeDuration={0}
          onLoad={onReady} onError={onError} style={{ ...raster, position: "absolute", left: (fitted.width - raster.width) / 2,
            top: (fitted.height - raster.height) / 2, transform: [{ scale: fitScale / decodeScale }] }} />
      </View>}
    </View>
    <View style={[ui.row, { justifyContent: "center", gap: 16 }]}>
      <Button testID="attachment-zoom-out" accessibilityLabel="Zoom out" icon={Minus} disabled={pose.scale <= 1}
        onPress={() => move(current.current, current.current.scale / 1.5)} />
      <Button testID="attachment-zoom-fit" accessibilityLabel="Fit to screen" icon={Maximize} disabled={pose.scale <= 1}
        onPress={() => move(current.current, 1)} />
      <Button testID="attachment-zoom-in" accessibilityLabel="Zoom in" icon={Plus} disabled={!image || pose.scale >= maxScale}
        onPress={() => move(current.current, current.current.scale * 1.5)} />
    </View>
  </>;
}
