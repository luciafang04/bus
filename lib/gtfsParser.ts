import fs from "fs";
import path from "path";
import { parse } from "csv-parse/sync";

type StopRow = {
  stop_id: string;
  stop_name: string;
  stop_lat: string;
  stop_lon: string;
};

type RouteRow = {
  route_id: string;
  route_short_name: string;
  route_long_name: string;
  route_type: string;
  route_url?: string;
};

type TripRow = {
  route_id: string;
  trip_id: string;
};

type StopTimeRow = {
  trip_id: string;
  stop_id: string;
};

function parseBusStopIds(busRouteIds: Set<string>) {
  const tripsPath = path.join(process.cwd(), "data/gtfs/trips.txt");
  const stopTimesPath = path.join(process.cwd(), "data/gtfs/stop_times.txt");

  const tripsContent = fs.readFileSync(tripsPath, "utf-8");
  const stopTimesContent = fs.readFileSync(stopTimesPath, "utf-8");

  const trips = parse<TripRow>(tripsContent, {
    columns: true,
    skip_empty_lines: true,
  });

  const busTripIds = new Set<string>();
  for (const row of trips) {
    if (busRouteIds.has(row.route_id)) {
      busTripIds.add(row.trip_id);
    }
  }

  const stopTimes = parse<StopTimeRow>(stopTimesContent, {
    columns: true,
    skip_empty_lines: true,
  });

  const busStopIds = new Set<string>();
  for (const row of stopTimes) {
    if (busTripIds.has(row.trip_id)) {
      busStopIds.add(row.stop_id);
    }
  }

  return busStopIds;
}

export function parseStops(busRouteIds: Set<string>) {
  const filePath = path.join(process.cwd(), "data/gtfs/stops.txt");
  const fileContent = fs.readFileSync(filePath, "utf-8");
  const busStopIds = parseBusStopIds(busRouteIds);

  const records = parse<StopRow>(fileContent, {
    columns: true,
    skip_empty_lines: true,
  });

  // Convertir a JSON optimizado
  const stops: Record<string, { name: string; lat: number; lon: number }> = {};

  for (const row of records) {
    if (!busStopIds.has(row.stop_id)) {
      continue;
    }

    stops[row.stop_id] = {
      name: row.stop_name,
      lat: parseFloat(row.stop_lat),
      lon: parseFloat(row.stop_lon),
    };
  }

  return stops;
}

export function parseRoutes() {
  const filePath = path.join(process.cwd(), "data/gtfs/routes.txt");
  const fileContent = fs.readFileSync(filePath, "utf-8");

  const records = parse<RouteRow>(fileContent, {
    columns: true,
    skip_empty_lines: true,
  });

  const routes: Record<string, { shortName: string; longName: string; type: string }> = {};

  for (const row of records) {
    // GTFS route_type 3 = bus; route_url de TMB bus incluye /autobusos/.
    // Excluimos lanzaderas del funicular para dejar solo red de bus urbano.
    const isBus = row.route_type === "3" && row.route_url?.includes("/autobusos/");
    const isFunicularShuttle = /funicular/i.test(row.route_long_name);

    if (!isBus || isFunicularShuttle) {
      continue;
    }

    routes[row.route_id] = {
      shortName: row.route_short_name,
      longName: row.route_long_name,
      type: row.route_type,
    };
  }

  return routes;
}
