import type { Camera, DrawObject, Point } from "../types/whiteboard";

export function screenToWorld(
  screenX: number,
  screenY: number,
  canvas: HTMLCanvasElement,
  camera: Camera,
): Point {
  const rect = canvas.getBoundingClientRect();

  // Screen point relative to canvas
  const screenPointX = screenX - rect.left;
  const screenPointY = screenY - rect.top;

  // Convert to world coordinates: world = (screen - offset) / zoom
  return {
    x: (screenPointX - camera.offsetX) / camera.zoom,
    y: (screenPointY - camera.offsetY) / camera.zoom,
  };
}

export function worldToScreen(
  worldX: number,
  worldY: number,
  canvas: HTMLCanvasElement,
  camera: Camera,
): Point {
  const rect = canvas.getBoundingClientRect();

  // screen = world * zoom + offset
  const screenPointX = worldX * camera.zoom + camera.offsetX;
  const screenPointY = worldY * camera.zoom + camera.offsetY;

  return {
    x: screenPointX + rect.left,
    y: screenPointY + rect.top,
  };
}

export function getCanvasPoint(
  e: React.MouseEvent<HTMLCanvasElement> | MouseEvent,
  canvas: HTMLCanvasElement,
  camera: Camera,
): Point {
  return screenToWorld(e.clientX, e.clientY, canvas, camera);
}

export function isPointOnPath(
  point: Point,
  path: Point[],
  threshold: number = 5,
): boolean {
  for (let i = 0; i < path.length - 1; i++) {
    const p1 = path[i];
    const p2 = path[i + 1];

    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const length = Math.sqrt(dx * dx + dy * dy);

    if (length === 0) continue;

    const t = Math.max(
      0,
      Math.min(
        1,
        ((point.x - p1.x) * dx + (point.y - p1.y) * dy) / (length * length),
      ),
    );
    const proj = {
      x: p1.x + t * dx,
      y: p1.y + t * dy,
    };

    const dist = Math.sqrt((point.x - proj.x) ** 2 + (point.y - proj.y) ** 2);
    if (dist < threshold) return true;
  }
  return false;
}

export function findObjectAtPoint(
  point: Point,
  objects: DrawObject[],
): DrawObject | null {
  for (let i = objects.length - 1; i >= 0; i--) {
    if (isPointOnPath(point, objects[i].points)) {
      return objects[i];
    }
  }
  return null;
}

export function isObjectInSelectionBox(
  obj: DrawObject,
  boxStart: Point,
  boxEnd: Point,
): boolean {
  const minX = Math.min(boxStart.x, boxEnd.x);
  const maxX = Math.max(boxStart.x, boxEnd.x);
  const minY = Math.min(boxStart.y, boxEnd.y);
  const maxY = Math.max(boxStart.y, boxEnd.y);

  return obj.points.some(
    (p) => p.x >= minX && p.x <= maxX && p.y >= minY && p.y <= maxY,
  );
}

export function getBoundingBox(points: Point[]) {
  if (!points || points.length === 0) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  }

  let minX = points[0].x;
  let minY = points[0].y;
  let maxX = points[0].x;
  let maxY = points[0].y;

  for (let i = 1; i < points.length; i++) {
    const p = points[i];
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }

  return { minX, minY, maxX, maxY };
}

export function isPointInBoundingBox(
  point: Point,
  box: { minX: number; minY: number; maxX: number; maxY: number },
) {
  return (
    point.x >= box.minX &&
    point.x <= box.maxX &&
    point.y >= box.minY &&
    point.y <= box.maxY
  );
}

export function getBoundingBoxCenter(points: Point[]) {
  const box = getBoundingBox(points);
  return { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 };
}

export function transformPoints(
  points: Point[],
  scale: number = 1,
  rotationDeg: number = 0,
  center?: Point,
): Point[] {
  if (!points || points.length === 0) return [];

  const c = center ?? getBoundingBoxCenter(points);
  const rad = (rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  return points.map((p) => {
    // Translate to origin (center)
    const tx = p.x - c.x;
    const ty = p.y - c.y;

    // Scale
    const sx = tx * scale;
    const sy = ty * scale;

    // Rotate
    const rx = sx * cos - sy * sin;
    const ry = sx * sin + sy * cos;

    // Translate back
    return { x: rx + c.x, y: ry + c.y };
  });
}
