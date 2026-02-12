import fs from "fs";
import path from "path";
import { parse } from "csv-parse/sync";
import { parseRoutes } from "./gtfsParser";

type TripRow = {
  route_id: string;
  shape_id: string;
};

type ShapeRow = {
  shape_id: string;
  shape_pt_lat: string;
  shape_pt_lon: string;
  shape_pt_sequence: string;
};

export type ShapePoint = {
  lat: number;
  lon: number;
  sequence: number;
};

export function parseShapeForLine(lineShortName: string): ShapePoint[] {
  const routes = parseRoutes();

  const routeId = Object.entries(routes).find(([, route]) => route.shortName === lineShortName)?.[0];
  if (!routeId) {
    return [];
  }

  const tripsPath = path.join(process.cwd(), "data/gtfs/trips.txt");
  const tripsContent = fs.readFileSync(tripsPath, "utf-8");
  const trips = parse<TripRow>(tripsContent, {
    columns: true,
    skip_empty_lines: true,
  });

  const shapeId = trips.find((trip) => trip.route_id === routeId && trip.shape_id)?.shape_id;
  if (!shapeId) {
    return [];
  }

  const shapesPath = path.join(process.cwd(), "data/gtfs/shapes.txt");
  const shapesContent = fs.readFileSync(shapesPath, "utf-8");
  const shapeRows = parse<ShapeRow>(shapesContent, {
    columns: true,
    skip_empty_lines: true,
  });

  return shapeRows
    .filter((row) => row.shape_id === shapeId)
    .map((row) => ({
      lat: parseFloat(row.shape_pt_lat),
      lon: parseFloat(row.shape_pt_lon),
      sequence: parseInt(row.shape_pt_sequence, 10),
    }))
    .sort((a, b) => a.sequence - b.sequence);
}
