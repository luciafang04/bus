import { NextRequest, NextResponse } from "next/server";
import { parseShapeForLine } from "../../../../lib/gtfsShapes";

export function GET(request: NextRequest) {
  const line = request.nextUrl.searchParams.get("line") ?? "H12";
  const points = parseShapeForLine(line);

  if (points.length === 0) {
    return NextResponse.json(
      { error: `No se encontró shape para la línea ${line}` },
      { status: 404 },
    );
  }

  return NextResponse.json({
    line,
    points,
  });
}
