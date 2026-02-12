import fs from "fs/promises";
import path from "path";
import MapaClient from "../components/MapaClient";
import { buildBidirectionalLineSimulation } from "../lib/gtfsSimulation";

type GTFSData = {
  stops?: Record<string, { name: string; lat: number; lon: number }>;
};

export default async function Home() {
  const gtfsPath = path.join(process.cwd(), "data/gtfs/gtfs.json");
  const gtfsRaw = await fs.readFile(gtfsPath, "utf-8");
  const gtfs = JSON.parse(gtfsRaw) as GTFSData;

  const initialStops = Object.entries(gtfs.stops ?? {}).map(([id, stop]) => ({
    id,
    name: stop.name,
    lat: stop.lat,
    lon: stop.lon,
  }));

  const simulation = buildBidirectionalLineSimulation("H12");
  const initialLineH12 = simulation?.ida.shape ?? [];
  const simulationIdaStops = simulation?.ida.stops ?? [];
  const simulationVueltaShape = simulation?.vuelta.shape ?? [];
  const simulationVueltaStops = simulation?.vuelta.stops ?? [];

  return (
    <MapaClient
      initialStops={initialStops}
      initialLineH12={initialLineH12}
      simulationIdaStops={simulationIdaStops}
      simulationVueltaShape={simulationVueltaShape}
      simulationVueltaStops={simulationVueltaStops}
    />
  );
}
