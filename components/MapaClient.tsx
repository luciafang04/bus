"use client";

import { useEffect, useState } from "react";

type LeafletComponents = {
  MapContainer: typeof import("react-leaflet").MapContainer;
  TileLayer: typeof import("react-leaflet").TileLayer;
};

export default function MapaClient() {
  const [leaflet, setLeaflet] = useState<LeafletComponents | null>(null);

  useEffect(() => {
    let mounted = true;
    import("react-leaflet").then((mod) => {
      if (mounted) {
        setLeaflet({ MapContainer: mod.MapContainer, TileLayer: mod.TileLayer });
      }
    });
    return () => {
      mounted = false;
    };
  }, []);

  if (!leaflet) {
    return <div style={{ height: "100vh", width: "100%" }} />;
  }

  const { MapContainer, TileLayer } = leaflet;

  return (
    <MapContainer center={[41.3851, 2.1734]} zoom={13} style={{ height: "100vh", width: "100%" }}>
      <TileLayer
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        attribution="&copy; OpenStreetMap contributors"
      />
    </MapContainer>
  );
}
