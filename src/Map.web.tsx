/**
 * Maps on the website: the parts of react-native-maps the app uses
 * (MapView, Marker, Polyline), drawn with Leaflet and OpenStreetMap.
 * Phones use Map.tsx (react-native-maps) instead.
 */
import "leaflet/dist/leaflet.css";
import L from "leaflet";
import {
  createContext,
  forwardRef,
  useContext,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createRoot, type Root } from "react-dom/client";
import { View, type StyleProp, type ViewStyle } from "react-native";

type LatLng = { latitude: number; longitude: number };
type Region = LatLng & { latitudeDelta: number; longitudeDelta: number };

const MapCtx = createContext<L.Map | null>(null);

const zoomFor = (delta: number) => Math.max(3, Math.min(18, Math.round(Math.log2(360 / Math.max(delta, 0.0005)))));
const ll = (c: LatLng): L.LatLngExpression => [c.latitude, c.longitude];

type MapProps = {
  style?: StyleProp<ViewStyle>;
  initialRegion?: Region;
  onMapReady?: () => void;
  children?: ReactNode;
  showsPointsOfInterests?: boolean;
};

const MapView = forwardRef(function MapView({ style, initialRegion, onMapReady, children }: MapProps, ref) {
  const box = useRef<HTMLDivElement | null>(null);
  const [map, setMap] = useState<L.Map | null>(null);

  useEffect(() => {
    if (!box.current) return;
    const m = L.map(box.current, { zoomControl: true, attributionControl: true });
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(m);
    const r = initialRegion ?? { latitude: 51.2, longitude: 0.6, latitudeDelta: 1, longitudeDelta: 1 };
    m.setView(ll(r), zoomFor(r.latitudeDelta));
    setMap(m);
    // The box may still be settling into its final size.
    const t = setTimeout(() => {
      m.invalidateSize();
      onMapReady?.();
    }, 50);
    return () => {
      clearTimeout(t);
      m.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      animateToRegion: (r: Region) => map?.flyTo(ll(r), zoomFor(r.latitudeDelta), { duration: 0.3 }),
      fitToCoordinates: (coords: LatLng[], opts?: { edgePadding?: { top: number; right: number; bottom: number; left: number } }) => {
        if (!map || !coords.length) return;
        const p = opts?.edgePadding;
        map.fitBounds(L.latLngBounds(coords.map(ll)), {
          paddingTopLeft: p ? [p.left, p.top] : [30, 30],
          paddingBottomRight: p ? [p.right, p.bottom] : [30, 30],
        });
      },
    }),
    [map]
  );

  return (
    <View style={style}>
      <div ref={box} style={{ position: "absolute", inset: 0 }} />
      <MapCtx.Provider value={map}>{map ? children : null}</MapCtx.Provider>
    </View>
  );
});
export default MapView;

type MarkerProps = {
  coordinate: LatLng;
  title?: string;
  description?: string;
  pinColor?: string;
  onPress?: () => void;
  zIndex?: number;
  children?: ReactNode;
  anchor?: { x: number; y: number };
  tracksViewChanges?: boolean;
};

export const Marker = forwardRef(function Marker(
  { coordinate, title, description, pinColor, onPress, zIndex, children }: MarkerProps,
  ref
) {
  const map = useContext(MapCtx);
  const marker = useRef<L.Marker | null>(null);
  const root = useRef<Root | null>(null);
  const el = useRef<HTMLDivElement | null>(null);
  const press = useRef(onPress);
  press.current = onPress;

  // Made once; position, look and label are updated below.
  useEffect(() => {
    if (!map) return;
    const holder = document.createElement("div");
    holder.style.transform = "translate(-50%, -50%)";
    holder.style.display = "inline-block";
    holder.style.cursor = "pointer";
    el.current = holder;
    root.current = createRoot(holder);
    const m = L.marker(ll(coordinate), {
      icon: L.divIcon({ html: holder, className: "", iconSize: [0, 0], iconAnchor: [0, 0] }),
    }).addTo(map);
    m.on("click", () => press.current?.());
    marker.current = m;
    return () => {
      m.remove();
      const r = root.current;
      setTimeout(() => r?.unmount(), 0);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map]);

  useEffect(() => {
    marker.current?.setLatLng(ll(coordinate));
  }, [coordinate.latitude, coordinate.longitude]);

  useEffect(() => {
    marker.current?.setZIndexOffset((zIndex ?? 0) * 100);
  }, [zIndex]);

  useEffect(() => {
    const m = marker.current;
    if (!m) return;
    m.unbindTooltip();
    const text = [title, description].filter(Boolean).join(" · ");
    if (text) m.bindTooltip(text, { direction: "top", offset: [0, -12] });
  }, [title, description]);

  useEffect(() => {
    root.current?.render(
      children ? (
        <>{children}</>
      ) : (
        <div
          style={{
            width: 16,
            height: 16,
            borderRadius: 8,
            background: pinColor ?? "#C53B3B",
            border: "2px solid #fff",
            boxShadow: "0 1px 4px rgba(0,0,0,0.4)",
          }}
        />
      )
    );
  });

  useImperativeHandle(ref, () => ({
    showCallout: () => marker.current?.openTooltip(),
    hideCallout: () => marker.current?.closeTooltip(),
  }));

  return null;
});

type PolylineProps = {
  coordinates: LatLng[];
  strokeColor?: string;
  strokeWidth?: number;
  lineDashPattern?: number[];
};

export function Polyline({ coordinates, strokeColor, strokeWidth, lineDashPattern }: PolylineProps) {
  const map = useContext(MapCtx);
  useEffect(() => {
    if (!map) return;
    const line = L.polyline(coordinates.map(ll), {
      color: strokeColor ?? "#111",
      weight: strokeWidth ?? 3,
      dashArray: lineDashPattern?.join(" "),
    }).addTo(map);
    return () => {
      line.remove();
    };
  }, [map, coordinates, strokeColor, strokeWidth, lineDashPattern]);
  return null;
}
