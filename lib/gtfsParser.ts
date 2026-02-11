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
};

export function parseStops() {
  const filePath = path.join(process.cwd(), "data/gtfs/stops.txt");
  const fileContent = fs.readFileSync(filePath, "utf-8");

  const records = parse<StopRow>(fileContent, {
    columns: true,
    skip_empty_lines: true,
  });

  // Convertir a JSON optimizado
  const stops: Record<string, { name: string; lat: number; lon: number }> = {};

  for (const row of records) {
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
    routes[row.route_id] = {
      shortName: row.route_short_name,
      longName: row.route_long_name,
      type: row.route_type, // 3 = bus
    };
  }

  return routes;
}
