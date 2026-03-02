import { useEffect, useRef, useState, useCallback } from "react";
import { WebGLRenderer } from "../utils/WebGLRenderer";

interface Point {
  x: number;
  y: number;
}

interface DrawObject {
  id: string;
  type: "path";
  points: Point[];
  color: string;
  selected: boolean;
}

interface Camera {
  zoom: number;
  offsetX: number;
  offsetY: number;
}

export default function Whiteboard() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<WebGLRenderer | null>(null);
  const [objects, setObjects] = useState<DrawObject[]>([]);
  const [currentPath, setCurrentPath] = useState<Point[]>([]);
  const [isDrawing, setIsDrawing] = useState(false);
  const [selectedObjectId, setSelectedObjectId] = useState<string | null>(null);
  const [isMoving, setIsMoving] = useState(false);
  const lastMousePosRef = useRef<Point>({ x: 0, y: 0 });
  const [mode, setMode] = useState<"draw" | "select">("draw");
  const [selectionBox, setSelectionBox] = useState<{
    start: Point;
    end: Point;
  } | null>(null);

  // Camera state - use refs for high-frequency updates, state for UI display
  const cameraRef = useRef<Camera>({ zoom: 1.0, offsetX: 0, offsetY: 0 });
  const targetCameraRef = useRef<Camera>({ zoom: 1.0, offsetX: 0, offsetY: 0 });
  const [displayZoom, setDisplayZoom] = useState<number>(1.0);
  const animationFrameRef = useRef<number | null>(null);

  // Deselect all objects when mode changes to draw
  useEffect(() => {
    if (mode === "draw") {
      setObjects((prev) => prev.map((o) => ({ ...o, selected: false })));
      setSelectedObjectId(null);
    }
  }, [mode]);

  // Initialize WebGL
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const renderer = new WebGLRenderer();
    if (!renderer.initialize(canvas)) {
      return;
    }

    rendererRef.current = renderer;

    // Set up resize handler
    const resizeCanvas = () => {
      renderer.resizeCanvas();
    };

    resizeCanvas();
    window.addEventListener("resize", resizeCanvas);

    return () => {
      window.removeEventListener("resize", resizeCanvas);
      renderer.cleanup();
    };
  }, []);

  // Smooth camera interpolation (zoom + offset together)
  // Use refs to store latest objects/currentPath for animation loop
  const objectsRef = useRef(objects);
  const currentPathRef = useRef(currentPath);
  const animateCameraRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    objectsRef.current = objects;
    currentPathRef.current = currentPath;
  }, [objects, currentPath]);

  // Define animation function using ref pattern to avoid circular dependency
  useEffect(() => {
    animateCameraRef.current = () => {
      const camera = cameraRef.current;
      const target = targetCameraRef.current;
      const LERP_SPEED = 0.35; // Higher = faster interpolation

      const zoomDiff = Math.abs(camera.zoom - target.zoom);
      const offsetDiff =
        Math.abs(camera.offsetX - target.offsetX) +
        Math.abs(camera.offsetY - target.offsetY);
      const threshold = 0.001;

      if (zoomDiff > threshold || offsetDiff > threshold) {
        // Lerp camera toward target
        camera.zoom += (target.zoom - camera.zoom) * LERP_SPEED;
        camera.offsetX += (target.offsetX - camera.offsetX) * LERP_SPEED;
        camera.offsetY += (target.offsetY - camera.offsetY) * LERP_SPEED;

        // Update display zoom (rounded for UI)
        setDisplayZoom(Math.round(camera.zoom * 100) / 100);

        // Trigger render with latest objects/currentPath from refs
        if (rendererRef.current) {
          rendererRef.current.render(
            objectsRef.current,
            currentPathRef.current,
            camera.zoom,
            camera.offsetX,
            camera.offsetY,
          );
        }

        if (animateCameraRef.current) {
          animationFrameRef.current = requestAnimationFrame(
            animateCameraRef.current,
          );
        }
      } else {
        // Snap to target when close enough
        camera.zoom = target.zoom;
        camera.offsetX = target.offsetX;
        camera.offsetY = target.offsetY;
        setDisplayZoom(Math.round(camera.zoom * 100) / 100);
        animationFrameRef.current = null;

        if (rendererRef.current) {
          rendererRef.current.render(
            objectsRef.current,
            currentPathRef.current,
            camera.zoom,
            camera.offsetX,
            camera.offsetY,
          );
        }
      }
    };
  }, []); // Only set up once

  const animateCamera = useCallback(() => {
    if (animateCameraRef.current) {
      animateCameraRef.current();
    }
  }, []);

  // Render function
  const render = useCallback(() => {
    if (!rendererRef.current) return;
    const camera = cameraRef.current;
    rendererRef.current.render(
      objects,
      currentPath,
      camera.zoom,
      camera.offsetX,
      camera.offsetY,
    );
  }, [objects, currentPath]);

  // Render on changes
  useEffect(() => {
    render();
  }, [render]);

  // Start animation loop if needed
  useEffect(() => {
    if (animationFrameRef.current === null) {
      const camera = cameraRef.current;
      const target = targetCameraRef.current;
      const zoomDiff = Math.abs(camera.zoom - target.zoom);
      const offsetDiff =
        Math.abs(camera.offsetX - target.offsetX) +
        Math.abs(camera.offsetY - target.offsetY);

      if (zoomDiff > 0.001 || offsetDiff > 0.001) {
        animationFrameRef.current = requestAnimationFrame(animateCamera);
      }
    }

    return () => {
      if (animationFrameRef.current !== null) {
        cancelAnimationFrame(animationFrameRef.current);
        animationFrameRef.current = null;
      }
    };
  }, [animateCamera]);

  // Convert screen coordinates to world coordinates
  function screenToWorld(screenX: number, screenY: number): Point {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };

    const rect = canvas.getBoundingClientRect();
    const camera = cameraRef.current;

    // Screen point relative to canvas
    const screenPointX = screenX - rect.left;
    const screenPointY = screenY - rect.top;

    // Convert to world coordinates: world = (screen - offset) / zoom
    return {
      x: (screenPointX - camera.offsetX) / camera.zoom,
      y: (screenPointY - camera.offsetY) / camera.zoom,
    };
  }

  // Convert world coordinates to screen coordinates
  function worldToScreen(worldX: number, worldY: number): Point {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };

    const rect = canvas.getBoundingClientRect();
    const camera = cameraRef.current;

    // screen = world * zoom + offset
    const screenPointX = worldX * camera.zoom + camera.offsetX;
    const screenPointY = worldY * camera.zoom + camera.offsetY;

    return {
      x: screenPointX + rect.left,
      y: screenPointY + rect.top,
    };
  }

  function getCanvasPoint(
    e: React.MouseEvent<HTMLCanvasElement> | MouseEvent,
  ): Point {
    return screenToWorld(e.clientX, e.clientY);
  }

  function isPointOnPath(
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

  function findObjectAtPoint(point: Point): DrawObject | null {
    for (let i = objects.length - 1; i >= 0; i--) {
      if (isPointOnPath(point, objects[i].points)) {
        return objects[i];
      }
    }
    return null;
  }

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const point = getCanvasPoint(e);

    console.log("jebać żydów");

    if (mode === "select") {
      const obj = findObjectAtPoint(point);
      if (obj) {
        // If object is already selected, just start moving without resetting selection
        if (!obj.selected) {
          // If object is not selected, select it (and deselect others)
          setSelectedObjectId(obj.id);
          setObjects((prev) =>
            prev.map((o) => ({ ...o, selected: o.id === obj.id })),
          );
        }
        setIsMoving(true);

        // Store the current mouse position for delta calculation
        lastMousePosRef.current = point;
      } else {
        // Start box selection
        setSelectionBox({ start: point, end: point });
        setSelectedObjectId(null);
        setObjects((prev) => prev.map((o) => ({ ...o, selected: false })));
      }
    } else {
      setIsDrawing(true);
      setCurrentPath([point]);
    }
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const point = getCanvasPoint(e);

    if (selectionBox) {
      // Update selection box as we drag
      setSelectionBox({ ...selectionBox, end: point });
    } else if (isMoving) {
      // Calculate delta from last mouse position
      const dx = point.x - lastMousePosRef.current.x;
      const dy = point.y - lastMousePosRef.current.y;

      // Move all selected objects by delta
      setObjects((prev) =>
        prev.map((o) =>
          o.selected
            ? {
                ...o,
                points: o.points.map((p) => ({
                  x: p.x + dx,
                  y: p.y + dy,
                })),
              }
            : o,
        ),
      );

      // Update last mouse position for next frame
      lastMousePosRef.current = point;
    } else if (isDrawing) {
      setCurrentPath((prev) => {
        if (prev.length === 0) return [point];

        const last = prev[prev.length - 1];
        const dx = point.x - last.x;
        const dy = point.y - last.y;
        const distance = Math.sqrt(dx * dx + dy * dy);

        const newPoints = [];
        const steps = Math.floor(distance / 2); // 1 punkt co 2px
        for (let i = 1; i <= steps; i++) {
          newPoints.push({
            x: last.x + (dx * i) / steps,
            y: last.y + (dy * i) / steps,
          });
        }

        return [...prev, ...newPoints];
      });
    }
  };

  const handleMouseUp = () => {
    if (selectionBox) {
      // Finalize box selection
      const box = selectionBox;
      const minX = Math.min(box.start.x, box.end.x);
      const maxX = Math.max(box.start.x, box.end.x);
      const minY = Math.min(box.start.y, box.end.y);
      const maxY = Math.max(box.start.y, box.end.y);

      // Find all objects that have any point within the selection box
      const selectedObjects = objects.filter((obj) =>
        obj.points.some(
          (p) => p.x >= minX && p.x <= maxX && p.y >= minY && p.y <= maxY,
        ),
      );

      // Update objects with selection state
      setObjects((prev) =>
        prev.map((o) => ({
          ...o,
          selected: selectedObjects.some((s) => s.id === o.id),
        })),
      );

      if (selectedObjects.length > 0) {
        setSelectedObjectId(selectedObjects[0].id);
      }

      setSelectionBox(null);
    } else if (isDrawing && currentPath.length > 0) {
      setObjects((prev) => [
        ...prev,
        {
          id: Date.now().toString(),
          type: "path",
          points: currentPath,
          color: "#000000",
          selected: false,
        },
      ]);
      setCurrentPath([]);
    }
    setIsDrawing(false);
    setIsMoving(false);
  };

  // Zoom toward a specific screen point (cursor position)
  // Updates target camera, which will be smoothly interpolated
  const zoomTowardPoint = useCallback(
    (
      screenX: number,
      screenY: number,
      newZoom: number,
      immediate: boolean = false,
    ) => {
      const canvas = canvasRef.current;
      if (!canvas) return;

      const rect = canvas.getBoundingClientRect();
      const camera = cameraRef.current;

      // Screen point relative to canvas
      const screenPointX = screenX - rect.left;
      const screenPointY = screenY - rect.top;

      // Calculate world point under cursor before zoom
      const worldPointX = (screenPointX - camera.offsetX) / camera.zoom;
      const worldPointY = (screenPointY - camera.offsetY) / camera.zoom;

      // Calculate new offset so the same world point maps to the same screen point
      // screen = world * zoom + offset
      // offset = screen - world * zoom
      const newOffsetX = screenPointX - worldPointX * newZoom;
      const newOffsetY = screenPointY - worldPointY * newZoom;

      if (immediate) {
        // Immediate update (for button clicks, can be smooth too)
        camera.zoom = newZoom;
        camera.offsetX = newOffsetX;
        camera.offsetY = newOffsetY;
        targetCameraRef.current = {
          zoom: newZoom,
          offsetX: newOffsetX,
          offsetY: newOffsetY,
        };
        setDisplayZoom(Math.round(newZoom * 100) / 100);
        render();
      } else {
        // Update target for smooth interpolation
        targetCameraRef.current = {
          zoom: newZoom,
          offsetX: newOffsetX,
          offsetY: newOffsetY,
        };

        // Start animation if not already running
        if (animationFrameRef.current === null) {
          animationFrameRef.current = requestAnimationFrame(animateCamera);
        }
      }
    },
    [render, animateCamera],
  );

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    e.stopPropagation();

    const camera = cameraRef.current;
    const currentZoom = camera.zoom;

    // Normalize wheel delta (handle both trackpad and mouse wheel)
    // Trackpad typically has smaller deltas, mouse wheel has larger ones
    const delta = e.deltaY;
    const isTrackpad = Math.abs(delta) < 50; // Heuristic: trackpad deltas are smaller

    // Exponential zoom: multiply/divide instead of add/subtract
    // This gives more natural feeling zoom
    // Use smaller factors for smoother, more continuous feeling
    const zoomFactor = isTrackpad ? 1.02 : 1.15; // Very small steps for trackpad, moderate for mouse
    const zoomMultiplier = delta > 0 ? 1 / zoomFactor : zoomFactor;

    // Calculate new zoom
    let newZoom = currentZoom * zoomMultiplier;

    // Clamp to range
    newZoom = Math.max(0.01, Math.min(4.0, newZoom));

    // Only update if zoom actually changed
    if (Math.abs(newZoom - currentZoom) > 0.0001) {
      // Zoom toward cursor position (smooth interpolation)
      zoomTowardPoint(e.clientX, e.clientY, newZoom, false);
    }
  };

  const handleZoomIn = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const rect = canvas.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;

    const camera = cameraRef.current;
    const newZoom = Math.min(4.0, camera.zoom * 1.2);
    zoomTowardPoint(centerX, centerY, newZoom, false); // Smooth zoom for buttons too
  };

  const handleZoomOut = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const rect = canvas.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;

    const camera = cameraRef.current;
    const newZoom = Math.max(0.01, camera.zoom / 1.2);
    zoomTowardPoint(centerX, centerY, newZoom, false);
  };

  const handleZoomReset = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const rect = canvas.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;

    zoomTowardPoint(centerX, centerY, 1.0, false);
  };

  return (
    <div className="w-full h-full relative bg-gray-100">
      <div className="absolute top-4 left-4 z-10 flex gap-2 flex-wrap">
        <button
          onClick={() => setMode("draw")}
          className={`px-4 py-2 rounded ${mode === "draw" ? "bg-blue-500 text-white" : "bg-white text-gray-700"}`}
        >
          Draw
        </button>
        <button
          onClick={() => setMode("select")}
          className={`px-4 py-2 rounded ${mode === "select" ? "bg-blue-500 text-white" : "bg-white text-gray-700"}`}
        >
          Select
        </button>
        {selectedObjectId && (
          <button
            onClick={() => {
              setObjects((prev) =>
                prev.filter((o) => o.id !== selectedObjectId),
              );
              setSelectedObjectId(null);
            }}
            className="px-4 py-2 rounded bg-red-500 text-white"
          >
            Delete
          </button>
        )}
      </div>
      <div className="absolute top-4 right-4 z-10 flex gap-2 items-center bg-white rounded shadow-lg px-3 py-2">
        <button
          onClick={handleZoomOut}
          disabled={displayZoom <= 0.01}
          className="px-3 py-1 rounded bg-gray-200 text-gray-700 disabled:opacity-50 disabled:cursor-not-allowed hover:bg-gray-300"
        >
          −
        </button>
        <span className="px-3 py-1 text-sm font-medium text-gray-700 min-w-[60px] text-center">
          {Math.round(displayZoom * 100)}%
        </span>
        <button
          onClick={handleZoomIn}
          disabled={displayZoom >= 4.0}
          className="px-3 py-1 rounded bg-gray-200 text-gray-700 disabled:opacity-50 disabled:cursor-not-allowed hover:bg-gray-300"
        >
          +
        </button>
        <button
          onClick={handleZoomReset}
          className="px-3 py-1 rounded bg-gray-200 text-gray-700 hover:bg-gray-300 text-xs"
        >
          Reset
        </button>
      </div>
      {selectionBox && (
        <div
          style={{
            position: "fixed",
            left: Math.min(
              worldToScreen(selectionBox.start.x, selectionBox.start.y).x,
              worldToScreen(selectionBox.end.x, selectionBox.end.y).x,
            ),
            top: Math.min(
              worldToScreen(selectionBox.start.x, selectionBox.start.y).y,
              worldToScreen(selectionBox.end.x, selectionBox.end.y).y,
            ),
            width: Math.abs(
              worldToScreen(selectionBox.end.x, selectionBox.end.y).x -
                worldToScreen(selectionBox.start.x, selectionBox.start.y).x,
            ),
            height: Math.abs(
              worldToScreen(selectionBox.end.x, selectionBox.end.y).y -
                worldToScreen(selectionBox.start.x, selectionBox.start.y).y,
            ),
            border: "2px solid #3b82f6",
            backgroundColor: "rgba(59, 130, 246, 0.1)",
            pointerEvents: "none",
            zIndex: 5,
          }}
        />
      )}
      <canvas
        ref={canvasRef}
        className="w-full h-full cursor-crosshair"
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onWheel={handleWheel}
        style={{ touchAction: "none" }}
      />
    </div>
  );
}
