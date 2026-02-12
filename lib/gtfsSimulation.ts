import fs from "fs";
import path from "path";
import { parse } from "csv-parse/sync";
import { parseRoutes } from "./gtfsParser";

type TripRow = {
  route_id: string;
  trip_id: string;
  shape_id: string;
  direction_id: string;
};

type StopTimeRow = {
  trip_id: string;
  stop_id: string;
  stop_sequence: string;
};

type ShapeRow = {
  shape_id: string;
  shape_pt_lat: string;
  shape_pt_lon: string;
  shape_pt_sequence: string;
};

type StopRow = {
  stop_id: string;
  stop_name: string;
  stop_lat: string;
  stop_lon: string;
};

export type SimulationStop = {
  stopId: string;
  stopName: string;
  stopLat: number;
  stopLon: number;
  shapeIndex: number;
  arrivalOffsetSec: number;
  departureOffsetSec: number;
};

export type DirectionSimulation = {
  directionId: 0 | 1;
  tripId: string;
  shapeId: string;
  shape: Array<[number, number]>;
  stops: SimulationStop[];
  totalDurationSec: number;
};

export type BidirectionalLineSimulation = {
  line: string;
  ida: DirectionSimulation;
  vuelta: DirectionSimulation;
  loopDurationSec: number;
};

function distanceSquared(a: [number, number], b: [number, number]) {
  const dLat = a[0] - b[0];
  const dLon = a[1] - b[1];
  return dLat * dLat + dLon * dLon;
}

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

function findNearestShapeIndexForward(
  shape: Array<[number, number]>,
  target: [number, number],
  startIndex: number,
) {
  let bestIndex = startIndex;
  let bestDistance = Number.POSITIVE_INFINITY;

  for (let i = startIndex; i < shape.length; i += 1) {
    const d = distanceSquared(shape[i], target);
    if (d < bestDistance) {
      bestDistance = d;
      bestIndex = i;
    }
  }

  return bestIndex;
}

function buildDirectionSimulation(params: {
  directionId: 0 | 1;
  trip: TripRow;
  stopTimes: StopTimeRow[];
  stopById: Map<string, { name: string; lat: number; lon: number }>;
  shapeRowsById: Map<string, ShapeRow[]>;
}): DirectionSimulation | null {
  const { directionId, trip, stopTimes, stopById, shapeRowsById } = params;
  const shapeRows = shapeRowsById.get(trip.shape_id) ?? [];
  const shape = shapeRows
    .map((row) => ({
      lat: parseFloat(row.shape_pt_lat),
      lon: parseFloat(row.shape_pt_lon),
      sequence: parseInt(row.shape_pt_sequence, 10),
    }))
    .sort((a, b) => a.sequence - b.sequence)
    .map((point) => [point.lat, point.lon] as [number, number]);

  if (shape.length < 2 || stopTimes.length < 2) {
    return null;
  }

  const mappedStops: Array<{
    stopId: string;
    stopName: string;
    stopLat: number;
    stopLon: number;
    shapeIndex: number;
  }> = [];
  let shapeSearchStart = 0;

  for (const stopTime of stopTimes) {
    const stop = stopById.get(stopTime.stop_id);
    if (!stop) {
      continue;
    }

    const target: [number, number] = [stop.lat, stop.lon];
    const shapeIndex = findNearestShapeIndexForward(shape, target, shapeSearchStart);
    shapeSearchStart = shapeIndex;

    mappedStops.push({
      stopId: stopTime.stop_id,
      stopName: stop.name,
      stopLat: stop.lat,
      stopLon: stop.lon,
      shapeIndex,
    });
  }

  if (mappedStops.length < 2) {
    return null;
  }

  const segmentMetrics: number[] = [];
  for (let i = 0; i < mappedStops.length - 1; i += 1) {
    const a = mappedStops[i].shapeIndex;
    const b = mappedStops[i + 1].shapeIndex;
    let meters = 0;
    let points = 0;
    for (let p = a; p < b; p += 1) {
      meters += distanceMeters(shape[p], shape[p + 1]);
      points += 1;
    }
    const metric = meters + points * 8;
    segmentMetrics.push(metric);
  }

  const minMetric = Math.min(...segmentMetrics);
  const maxMetric = Math.max(...segmentMetrics);
  const travelDurationsSec = segmentMetrics.map((metric) => {
    if (maxMetric === minMetric) {
      return 90;
    }
    const normalized = (metric - minMetric) / (maxMetric - minMetric);
    return Math.round(60 + normalized * 60);
  });

  const simulationStops: SimulationStop[] = [];
  let clockSec = 0;
  for (let i = 0; i < mappedStops.length; i += 1) {
    const mapped = mappedStops[i];
    const pauseSec = 10 + (i % 6); // 10..15 segundos
    const arrivalOffsetSec = clockSec;
    const departureOffsetSec = arrivalOffsetSec + pauseSec;

    simulationStops.push({
      stopId: mapped.stopId,
      stopName: mapped.stopName,
      stopLat: mapped.stopLat,
      stopLon: mapped.stopLon,
      shapeIndex: mapped.shapeIndex,
      arrivalOffsetSec,
      departureOffsetSec,
    });

    if (i < travelDurationsSec.length) {
      clockSec = departureOffsetSec + travelDurationsSec[i];
    }
  }

  return {
    directionId,
    tripId: trip.trip_id,
    shapeId: trip.shape_id,
    shape,
    stops: simulationStops,
    totalDurationSec: simulationStops[simulationStops.length - 1].departureOffsetSec,
  };
}

export function buildBidirectionalLineSimulation(lineShortName: string): BidirectionalLineSimulation | null {
  const routes = parseRoutes();
  const routeId = Object.entries(routes).find(([, route]) => route.shortName === lineShortName)?.[0];
  if (!routeId) {
    return null;
  }

  const tripsPath = path.join(process.cwd(), "data/gtfs/trips.txt");
  const stopTimesPath = path.join(process.cwd(), "data/gtfs/stop_times.txt");
  const stopsPath = path.join(process.cwd(), "data/gtfs/stops.txt");
  const shapesPath = path.join(process.cwd(), "data/gtfs/shapes.txt");

  const trips = parse<TripRow>(fs.readFileSync(tripsPath, "utf-8"), {
    columns: true,
    skip_empty_lines: true,
  }).filter((row) => row.route_id === routeId && row.shape_id && (row.direction_id === "0" || row.direction_id === "1"));

  if (trips.length === 0) {
    return null;
  }

  const stopTimesAll = parse<StopTimeRow>(fs.readFileSync(stopTimesPath, "utf-8"), {
    columns: true,
    skip_empty_lines: true,
  });
  const stopTimesByTrip = new Map<string, StopTimeRow[]>();
  for (const row of stopTimesAll) {
    const list = stopTimesByTrip.get(row.trip_id) ?? [];
    list.push(row);
    stopTimesByTrip.set(row.trip_id, list);
  }

  const pickTripForDirection = (direction: "0" | "1") => {
    const candidates = trips.filter((trip) => trip.direction_id === direction);
    let selectedTrip: TripRow | null = null;
    let selectedStopTimes: StopTimeRow[] = [];

    for (const trip of candidates) {
      const stopTimes = [...(stopTimesByTrip.get(trip.trip_id) ?? [])].sort(
        (a, b) => Number(a.stop_sequence) - Number(b.stop_sequence),
      );
      if (stopTimes.length < 2) {
        continue;
      }

      if (selectedTrip == null || stopTimes.length > selectedStopTimes.length) {
        selectedTrip = trip;
        selectedStopTimes = stopTimes;
      }
    }

    return selectedTrip && selectedStopTimes.length > 1
      ? { trip: selectedTrip, stopTimes: selectedStopTimes }
      : null;
  };

  const idaCandidate = pickTripForDirection("0");
  const vueltaCandidate = pickTripForDirection("1");
  if (!idaCandidate || !vueltaCandidate) {
    return null;
  }

  const stopRows = parse<StopRow>(fs.readFileSync(stopsPath, "utf-8"), {
    columns: true,
    skip_empty_lines: true,
  });
  const stopById = new Map(
    stopRows.map((row) => [
      row.stop_id,
      {
        name: row.stop_name,
        lat: parseFloat(row.stop_lat),
        lon: parseFloat(row.stop_lon),
      },
    ]),
  );

  const shapeRows = parse<ShapeRow>(fs.readFileSync(shapesPath, "utf-8"), {
    columns: true,
    skip_empty_lines: true,
  });
  const shapeRowsById = new Map<string, ShapeRow[]>();
  for (const row of shapeRows) {
    const list = shapeRowsById.get(row.shape_id) ?? [];
    list.push(row);
    shapeRowsById.set(row.shape_id, list);
  }

  const ida = buildDirectionSimulation({
    directionId: 0,
    trip: idaCandidate.trip,
    stopTimes: idaCandidate.stopTimes,
    stopById,
    shapeRowsById,
  });
  const vuelta = buildDirectionSimulation({
    directionId: 1,
    trip: vueltaCandidate.trip,
    stopTimes: vueltaCandidate.stopTimes,
    stopById,
    shapeRowsById,
  });

  if (!ida || !vuelta) {
    return null;
  }

  return {
    line: lineShortName,
    ida,
    vuelta,
    loopDurationSec: ida.totalDurationSec + vuelta.totalDurationSec,
  };
}
