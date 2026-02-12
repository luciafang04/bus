"use client";

import { useEffect, useRef, useState } from "react";

type LeafletComponents = {
  MapContainer: typeof import("react-leaflet").MapContainer;
  TileLayer: typeof import("react-leaflet").TileLayer;
  CircleMarker: typeof import("react-leaflet").CircleMarker;
  Polyline: typeof import("react-leaflet").Polyline;
  Popup: typeof import("react-leaflet").Popup;
};

type Stop = {
  id: string;
  name: string;
  lat: number;
  lon: number;
};

type SimulationStop = {
  stopId: string;
  stopName: string;
  stopLat: number;
  stopLon: number;
  shapeIndex: number;
  arrivalOffsetSec: number;
  departureOffsetSec: number;
};

type MapaClientProps = {
  initialStops: Stop[];
  initialLineH12: Array<[number, number]>;
  simulationIdaStops: SimulationStop[];
  simulationVueltaShape: Array<[number, number]>;
  simulationVueltaStops: SimulationStop[];
};

type Direction = "ida" | "vuelta";

type DirectionProfile = {
  shapePoints: Array<[number, number]>;
  stopIndices: number[];
  stopCoords: Array<[number, number]>;
  pauseDurationsSec: number[];
  travelDurationsSec: number[];
};

type BusRuntime = {
  id: number;
  direction: Direction;
  segmentIndex: number;
  startSegment: number;
  phase: "stop_pause" | "light_pause" | "travel";
  phaseElapsedSec: number;
  pendingLightPauseSec: number;
  simClockSec: number;
  position: [number, number];
};

// Indices de shape aproximados con semaforos por direccion.
const TRAFFIC_LIGHT_INDICES_IDA = [18, 41, 67, 95, 121, 149, 176, 205, 233, 261, 289, 319, 347, 372];
const TRAFFIC_LIGHT_INDICES_VUELTA = [14, 33, 52, 76, 101, 124, 148, 171, 193, 216, 238, 261];
const TRAFFIC_LIGHT_CYCLE_SEC = 70;
const TRAFFIC_LIGHT_RED_SEC = 30;

function distanceMeters(a: [number, number], b: [number, number]) {
  const toRad = (value: number) => (value * Math.PI) / 180;
  const earthRadius = 6371000;
  const lat1 = toRad(a[0]);
  const lat2 = toRad(b[0]);
  const dLat = toRad(b[0] - a[0]);
  const dLon = toRad(b[1] - a[1]);
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * earthRadius * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export default function MapaClient({
  initialStops,
  initialLineH12,
  simulationIdaStops,
  simulationVueltaShape,
  simulationVueltaStops,
}: MapaClientProps) {
  const [leaflet, setLeaflet] = useState<LeafletComponents | null>(null);
  const [stops] = useState<Stop[]>(initialStops);
  const [lineH12] = useState<Array<[number, number]>>(initialLineH12);
  const [busPositions, setBusPositions] = useState<Array<[number, number]>>([]);
  const [busCountLabel, setBusCountLabel] = useState(0);
  const [idaStops] = useState<SimulationStop[]>(simulationIdaStops);
  const [vueltaShape] = useState<Array<[number, number]>>(simulationVueltaShape);
  const [vueltaStops] = useState<SimulationStop[]>(simulationVueltaStops);
  const animationRef = useRef<number | null>(null);
  const lastTsRef = useRef<number | null>(null);
  const busesRef = useRef<BusRuntime[]>([]);

  useEffect(() => {
    let mounted = true;
    import("react-leaflet").then((mod) => {
      if (mounted) {
        setLeaflet({
          MapContainer: mod.MapContainer,
          TileLayer: mod.TileLayer,
          CircleMarker: mod.CircleMarker,
          Polyline: mod.Polyline,
          Popup: mod.Popup,
        });
      }
    });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (lineH12.length < 2 || idaStops.length < 2 || vueltaShape.length < 2 || vueltaStops.length < 2) {
      return;
    }

    const interpolateAlongShape = (
      shapePoints: Array<[number, number]>,
      startIndex: number,
      endIndex: number,
      progress: number,
    ): [number, number] => {
      const clampedStart = Math.max(0, Math.min(shapePoints.length - 1, startIndex));
      const clampedEnd = Math.max(clampedStart, Math.min(shapePoints.length - 1, endIndex));

      if (clampedEnd <= clampedStart) {
        return shapePoints[clampedStart];
      }

      const segmentLengths: number[] = [];
      const cumulative: number[] = [0];
      for (let i = clampedStart; i < clampedEnd; i += 1) {
        const length = distanceMeters(shapePoints[i], shapePoints[i + 1]);
        segmentLengths.push(length);
        cumulative.push(cumulative[cumulative.length - 1] + length);
      }

      const total = cumulative[cumulative.length - 1];
      if (total <= 0) {
        return shapePoints[clampedStart];
      }

      const targetDistance = Math.max(0, Math.min(1, progress)) * total;
      let segment = 0;
      while (segment < segmentLengths.length - 1 && cumulative[segment + 1] < targetDistance) {
        segment += 1;
      }

      const p1 = shapePoints[clampedStart + segment];
      const p2 = shapePoints[clampedStart + segment + 1];
      const segStartDistance = cumulative[segment];
      const segLen = segmentLengths[segment] || 1;
      const t = Math.max(0, Math.min(1, (targetDistance - segStartDistance) / segLen));
      return [p1[0] + (p2[0] - p1[0]) * t, p1[1] + (p2[1] - p1[1]) * t];
    };

    const pausesIda = idaStops.map((s) => Math.max(0, s.departureOffsetSec - s.arrivalOffsetSec));
    const travelsIda = idaStops
      .slice(0, -1)
      .map((s, idx) => Math.max(1, idaStops[idx + 1].arrivalOffsetSec - s.departureOffsetSec));

    const shapePointsIda = lineH12;
    const shapePointsVuelta = vueltaShape;
    const stopIndicesIda = idaStops.map((s) => s.shapeIndex);
    const stopIndicesVuelta = vueltaStops.map((s) => s.shapeIndex);
    const stopCoordsIda = idaStops.map((s) => [s.stopLat, s.stopLon] as [number, number]);
    const stopCoordsVuelta = vueltaStops.map((s) => [s.stopLat, s.stopLon] as [number, number]);
    const pauseDurationsVuelta = vueltaStops.map((s) => Math.max(0, s.departureOffsetSec - s.arrivalOffsetSec));
    const travelDurationsVuelta = vueltaStops
      .slice(0, -1)
      .map((s, idx) => Math.max(1, vueltaStops[idx + 1].arrivalOffsetSec - s.departureOffsetSec));

    const idaProfile: DirectionProfile = {
      shapePoints: shapePointsIda,
      stopIndices: stopIndicesIda,
      stopCoords: stopCoordsIda,
      pauseDurationsSec: pausesIda,
      travelDurationsSec: travelsIda,
    };

    const vueltaProfile: DirectionProfile = {
      shapePoints: shapePointsVuelta,
      stopIndices: stopIndicesVuelta,
      stopCoords: stopCoordsVuelta,
      pauseDurationsSec: pauseDurationsVuelta,
      travelDurationsSec: travelDurationsVuelta,
    };

    const getProfile = (direction: Direction) => (direction === "ida" ? idaProfile : vueltaProfile);

    const directionDuration = (profile: DirectionProfile) =>
      profile.pauseDurationsSec.reduce((acc, v) => acc + v, 0) +
      profile.travelDurationsSec.reduce((acc, v) => acc + v, 0);

    const fullLoopDurationSec = directionDuration(idaProfile) + directionDuration(vueltaProfile);
    const frequencySec = 12 * 60;
    const busCount = Math.max(2, Math.ceil(fullLoopDurationSec / frequencySec));
    setBusCountLabel(busCount);

    const createBaseBus = (): BusRuntime => ({
      id: 0,
      direction: "ida",
      segmentIndex: 0,
      startSegment: 0,
      phase: "stop_pause",
      phaseElapsedSec: 0,
      pendingLightPauseSec: 0,
      simClockSec: 0,
      position: idaProfile.stopCoords[0],
    });

    const getTrafficPauseSec = (direction: Direction, shapeIndex: number, simClockSec: number) => {
      const lights = direction === "ida" ? TRAFFIC_LIGHT_INDICES_IDA : TRAFFIC_LIGHT_INDICES_VUELTA;
      if (!lights.includes(shapeIndex)) {
        return 0;
      }

      // Cada semaforo tiene desfase propio para no sincronizarse todos.
      const phaseOffsetSec = ((shapeIndex * 11 + (direction === "ida" ? 7 : 19)) % TRAFFIC_LIGHT_CYCLE_SEC);
      const phaseSec = (simClockSec + phaseOffsetSec) % TRAFFIC_LIGHT_CYCLE_SEC;

      // Si cae en rojo, espera hasta verde (limitado para evitar paradas excesivas).
      if (phaseSec < TRAFFIC_LIGHT_RED_SEC) {
        const remainingRed = TRAFFIC_LIGHT_RED_SEC - phaseSec;
        return Math.max(4, Math.min(12, remainingRed));
      }

      return 0;
    };

    const getTrafficVariationFactor = (bus: BusRuntime) => {
      const seed = (bus.id + 1) * 17 + bus.segmentIndex * 13 + (bus.direction === "ida" ? 3 : 7);
      return 0.92 + (seed % 17) / 100; // 0.92..1.08
    };

    const advanceBus = (bus: BusRuntime, deltaSec: number) => {
      let remaining = deltaSec;
      let guard = 0;

      while (remaining > 0 && guard < 20000) {
        guard += 1;

        const profile = getProfile(bus.direction);
        const lastStopIndex = profile.stopIndices.length - 1;

        if (bus.phase === "stop_pause") {
          const pauseDuration = profile.pauseDurationsSec[bus.segmentIndex] ?? 10;
          const left = Math.max(0, pauseDuration - bus.phaseElapsedSec);
          const spend = Math.min(remaining, left);
          bus.phaseElapsedSec += spend;
          bus.simClockSec += spend;
          remaining -= spend;
          bus.position = profile.stopCoords[bus.segmentIndex];

          if (bus.phaseElapsedSec >= pauseDuration) {
            bus.phaseElapsedSec = 0;
            if (bus.segmentIndex >= lastStopIndex) {
              bus.direction = bus.direction === "ida" ? "vuelta" : "ida";
              bus.segmentIndex = 0;
              bus.phase = "stop_pause";
              bus.pendingLightPauseSec = 0;
              const nextProfile = getProfile(bus.direction);
              bus.position = nextProfile.stopCoords[0];
            } else {
              const stopShapeIndex = profile.stopIndices[bus.segmentIndex];
              const lightPauseSec = getTrafficPauseSec(bus.direction, stopShapeIndex, bus.simClockSec);
              if (lightPauseSec > 0) {
                bus.pendingLightPauseSec = lightPauseSec;
                bus.phase = "light_pause";
              } else {
                bus.phase = "travel";
              }
            }
          }
          continue;
        }

        if (bus.phase === "light_pause") {
          const left = Math.max(0, bus.pendingLightPauseSec - bus.phaseElapsedSec);
          const spend = Math.min(remaining, left);
          bus.phaseElapsedSec += spend;
          bus.simClockSec += spend;
          remaining -= spend;
          bus.position = profile.stopCoords[bus.segmentIndex];

          if (bus.phaseElapsedSec >= bus.pendingLightPauseSec) {
            bus.phaseElapsedSec = 0;
            bus.pendingLightPauseSec = 0;
            bus.phase = "travel";
          }
          continue;
        }

        const travelDuration = profile.travelDurationsSec[bus.segmentIndex] ?? 60;
        const adjustedTravelDuration = travelDuration * getTrafficVariationFactor(bus);
        const left = Math.max(0, adjustedTravelDuration - bus.phaseElapsedSec);
        const spend = Math.min(remaining, left);
        bus.phaseElapsedSec += spend;
        bus.simClockSec += spend;
        remaining -= spend;

        const fromShapeIndex = profile.stopIndices[bus.segmentIndex];
        const toShapeIndex = profile.stopIndices[Math.min(bus.segmentIndex + 1, lastStopIndex)];
        const progress =
          adjustedTravelDuration <= 0 ? 1 : Math.max(0, Math.min(1, bus.phaseElapsedSec / adjustedTravelDuration));
        bus.position = interpolateAlongShape(profile.shapePoints, fromShapeIndex, toShapeIndex, progress);

        if (bus.phaseElapsedSec >= adjustedTravelDuration) {
          bus.phaseElapsedSec = 0;
          bus.segmentIndex = Math.min(bus.segmentIndex + 1, lastStopIndex);
          bus.phase = "stop_pause";
          bus.position = profile.stopCoords[bus.segmentIndex];
        }
      }
    };

    busesRef.current = Array.from({ length: busCount }, (_, busIndex) => {
      const bus = createBaseBus();
      bus.id = busIndex;
      const offsetSec = (busIndex * frequencySec) % fullLoopDurationSec;
      advanceBus(bus, offsetSec);
      bus.startSegment = bus.segmentIndex;
      return bus;
    });

    const animate = (timestamp: number) => {
      if (lastTsRef.current == null) {
        lastTsRef.current = timestamp;
      }

      const deltaSec = Math.max(0, (timestamp - lastTsRef.current) / 1000);
      lastTsRef.current = timestamp;

      const updatedPositions: Array<[number, number]> = [];
      for (const bus of busesRef.current) {
        advanceBus(bus, deltaSec);
        updatedPositions.push(bus.position);
      }

      setBusPositions(updatedPositions);
      animationRef.current = requestAnimationFrame(animate);
    };

    animationRef.current = requestAnimationFrame(animate);

    return () => {
      if (animationRef.current != null) {
        cancelAnimationFrame(animationRef.current);
      }
      animationRef.current = null;
      lastTsRef.current = null;
      busesRef.current = [];
      setBusCountLabel(0);
    };
  }, [lineH12, idaStops, vueltaShape, vueltaStops]);

  if (!leaflet) {
    return <div style={{ height: "100vh", width: "100%" }} />;
  }

  const { MapContainer, TileLayer, CircleMarker, Polyline, Popup } = leaflet;

  return (
    <div style={{ position: "relative", height: "100vh", width: "100%" }}>
      <MapContainer center={[41.3851, 2.1734]} zoom={13} style={{ height: "100vh", width: "100%" }}>
        <TileLayer
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          attribution="&copy; OpenStreetMap contributors"
        />
        {lineH12.length > 1 && <Polyline positions={lineH12} pathOptions={{ color: "#e3001b", weight: 4 }} />}
        {vueltaShape.length > 1 && (
          <Polyline positions={vueltaShape} pathOptions={{ color: "#f29ca3", weight: 4 }} />
        )}
        {stops.map((stop) => (
          <CircleMarker key={stop.id} center={[stop.lat, stop.lon]} radius={4} pathOptions={{ color: "#0078d4" }}>
            <Popup>{stop.name}</Popup>
          </CircleMarker>
        ))}
        {busPositions.map((position, index) => (
          <CircleMarker
            key={`bus-${index}`}
            center={position}
            radius={8}
            pathOptions={{ color: "#111827", fillColor: "#f59e0b", fillOpacity: 1, weight: 2 }}
          >
            <Popup>Bus H12 #{index + 1} (simulado)</Popup>
          </CircleMarker>
        ))}
      </MapContainer>
      <div
        style={{
          position: "absolute",
          top: 12,
          right: 12,
          zIndex: 1000,
          background: "rgba(17,24,39,0.9)",
          color: "#fff",
          padding: "6px 10px",
          borderRadius: 6,
          fontSize: 12,
          lineHeight: 1.4,
        }}
      >
        Stops bus: {stops.length} | Shape ida: {lineH12.length} | Shape vuelta: {vueltaShape.length} | Buses:{" "}
        {busCountLabel}
      </div>
    </div>
  );
}
