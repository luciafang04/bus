import fs from "fs";
import path from "path";
import { parseStops, parseRoutes } from "./gtfsParser";

function generateJSON() {
  const routes = parseRoutes();
  const busRouteIds = new Set(Object.keys(routes));
  const stops = parseStops(busRouteIds);

  const output = {
    stops,
    routes,
  };

  const outputPath = path.join(process.cwd(), "data/gtfs/gtfs.json");
  fs.writeFileSync(outputPath, JSON.stringify(output, null, 2));

  console.log("JSON de GTFS generado en data/gtfs/gtfs.json");
}

generateJSON();
