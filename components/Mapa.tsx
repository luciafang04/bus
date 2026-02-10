"use client";

import { MapContainer, TileLayer } from "react-leaflet";
import type { LatLngExpression } from "leaflet";

export default function Mapa() {
  const center: LatLngExpression = [41.3851, 2.1734];
  const attribution: string = "&copy; OpenStreetMap contributors";

  return (
    <MapContainer
      center={center}
      zoom={13}
      style={{ height: "100vh", width: "100%" }}
    >
      <TileLayer
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        attribution={attribution}
      />
    </MapContainer>
  );
}
