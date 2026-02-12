import fs from "fs/promises";
import path from "path";
import { NextResponse } from "next/server";

export async function GET() {
  try {
    const filePath = path.join(process.cwd(), "data/gtfs/gtfs.json");
    const fileContent = await fs.readFile(filePath, "utf-8");
    const gtfs = JSON.parse(fileContent);

    return NextResponse.json(gtfs);
  } catch (error) {
    console.error("No se pudo leer data/gtfs/gtfs.json", error);
    return NextResponse.json(
      { error: "No se pudo cargar GTFS de bus" },
      { status: 500 },
    );
  }
}
