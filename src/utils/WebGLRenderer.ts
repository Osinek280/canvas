import type { DrawObject, Point } from "../types/whiteboard";

export class WebGLRenderer {
  private gl: WebGLRenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private canvas: HTMLCanvasElement | null = null;

  private vertexShaderSource = `
    attribute vec2 a_position;
    uniform vec2 u_resolution;
    uniform vec2 u_offset;
    uniform float u_zoom;
    
    void main() {
      // Apply camera transform: scale then translate
      vec2 worldPos = a_position;
      vec2 scaledPos = worldPos * u_zoom;
      vec2 translatedPos = scaledPos + u_offset;
      vec2 position = translatedPos / u_resolution * 2.0 - 1.0;
      gl_Position = vec4(position * vec2(1, -1), 0, 1);
    }
  `;

  private fragmentShaderSource = `
    precision mediump float;
    uniform vec4 u_color;
    
    void main() {
      gl_FragColor = u_color;
    }
  `;

  private createShader(
    gl: WebGLRenderingContext,
    type: number,
    source: string,
  ): WebGLShader | null {
    const shader = gl.createShader(type);
    if (!shader) return null;

    gl.shaderSource(shader, source);
    gl.compileShader(shader);

    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.error("Shader compilation error:", gl.getShaderInfoLog(shader));
      gl.deleteShader(shader);
      return null;
    }

    return shader;
  }

  private createProgram(
    gl: WebGLRenderingContext,
    vertexShader: WebGLShader,
    fragmentShader: WebGLShader,
  ): WebGLProgram | null {
    const program = gl.createProgram();
    if (!program) return null;

    gl.attachShader(program, vertexShader);
    gl.attachShader(program, fragmentShader);
    gl.linkProgram(program);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.error("Program linking error:", gl.getProgramInfoLog(program));
      gl.deleteProgram(program);
      return null;
    }

    return program;
  }

  private hexToRgba(hex: string): number[] {
    const r = parseInt(hex.slice(1, 3), 16) / 255;
    const g = parseInt(hex.slice(3, 5), 16) / 255;
    const b = parseInt(hex.slice(5, 7), 16) / 255;
    return [r, g, b, 1];
  }

  initialize(canvas: HTMLCanvasElement): boolean {
    this.canvas = canvas;
    const gl = canvas.getContext("webgl");

    if (!gl) {
      console.error("WebGL not supported");
      return false;
    }

    this.gl = gl;

    // Create shaders
    const vertexShader = this.createShader(
      gl,
      gl.VERTEX_SHADER,
      this.vertexShaderSource,
    );
    const fragmentShader = this.createShader(
      gl,
      gl.FRAGMENT_SHADER,
      this.fragmentShaderSource,
    );

    if (!vertexShader || !fragmentShader) {
      return false;
    }

    // Create program
    const program = this.createProgram(gl, vertexShader, fragmentShader);
    if (!program) {
      return false;
    }

    this.program = program;

    // Set up viewport
    this.resizeCanvas();

    return true;
  }

  resizeCanvas(): void {
    if (!this.canvas || !this.gl) return;

    const displayWidth = this.canvas.clientWidth;
    const displayHeight = this.canvas.clientHeight;

    if (
      this.canvas.width !== displayWidth ||
      this.canvas.height !== displayHeight
    ) {
      this.canvas.width = displayWidth;
      this.canvas.height = displayHeight;
      this.gl.viewport(
        0,
        0,
        this.gl.drawingBufferWidth,
        this.gl.drawingBufferHeight,
      );
    }
  }

  render(
    objects: DrawObject[],
    currentPath: Point[],
    zoom: number = 1.0,
    offsetX: number = 0,
    offsetY: number = 0,
  ): void {
    if (!this.gl || !this.program || !this.canvas) return;

    this.gl.clearColor(1, 1, 1, 1);
    this.gl.clear(this.gl.COLOR_BUFFER_BIT);

    const positionLocation = this.gl.getAttribLocation(
      this.program,
      "a_position",
    );
    const resolutionLocation = this.gl.getUniformLocation(
      this.program,
      "u_resolution",
    );
    const offsetLocation = this.gl.getUniformLocation(this.program, "u_offset");
    const colorLocation = this.gl.getUniformLocation(this.program, "u_color");
    const zoomLocation = this.gl.getUniformLocation(this.program, "u_zoom");

    this.gl.useProgram(this.program);
    this.gl.uniform2f(
      resolutionLocation,
      this.canvas.width,
      this.canvas.height,
    );
    this.gl.uniform1f(zoomLocation, zoom);
    this.gl.uniform2f(offsetLocation, offsetX, offsetY);

    // Render all objects
    const objectsToRender = [
      ...objects,
      ...(currentPath.length > 0
        ? [
            {
              id: "current",
              type: "path" as const,
              points: currentPath,
              color: "#000000",
              selected: false,
            },
          ]
        : []),
    ];

    objectsToRender.forEach((obj) => {
      if (obj.points.length < 2) return;

      const color = obj.selected ? [1, 0, 0, 1] : this.hexToRgba(obj.color);
      this.gl!.uniform4fv(colorLocation, color);

      // Create buffer
      const buffer = this.gl!.createBuffer();
      this.gl!.bindBuffer(this.gl!.ARRAY_BUFFER, buffer);

      const lineWidth = 25;
      const positions: number[] = [];

      for (let i = 0; i < obj.points.length - 1; i++) {
        const p1 = obj.points[i];
        const p2 = obj.points[i + 1];

        // normalna segmentu
        const dx = p2.y - p1.y;
        const dy = -(p2.x - p1.x);
        const len = Math.sqrt(dx * dx + dy * dy) || 1;
        const nx = ((dx / len) * lineWidth) / 2;
        const ny = ((dy / len) * lineWidth) / 2;

        // 2 trójkąty = quad
        positions.push(
          p1.x - nx,
          p1.y - ny,
          p1.x + nx,
          p1.y + ny,
          p2.x - nx,
          p2.y - ny,

          p1.x + nx,
          p1.y + ny,
          p2.x + nx,
          p2.y + ny,
          p2.x - nx,
          p2.y - ny,
        );

        // dodanie okrągłego końca na p2, jeśli jest ostatni segment lub p2 != następny p1
        if (i === obj.points.length - 2 || obj.points[i + 2]) {
          const segments = 6; // liczba trójkątów okręgu
          for (let s = 0; s < segments; s++) {
            const angle1 = (s / segments) * Math.PI * 2;
            const angle2 = ((s + 1) / segments) * Math.PI * 2;
            positions.push(
              p2.x,
              p2.y,
              p2.x + (Math.cos(angle1) * lineWidth) / 2,
              p2.y + (Math.sin(angle1) * lineWidth) / 2,
              p2.x + (Math.cos(angle2) * lineWidth) / 2,
              p2.y + (Math.sin(angle2) * lineWidth) / 2,
            );
          }
        }
      }

      this.gl!.bufferData(
        this.gl!.ARRAY_BUFFER,
        new Float32Array(positions),
        this.gl!.STATIC_DRAW,
      );

      this.gl!.enableVertexAttribArray(positionLocation);
      this.gl!.vertexAttribPointer(
        positionLocation,
        2,
        this.gl!.FLOAT,
        false,
        0,
        0,
      );

      // drawTriangles zamiast LINES
      this.gl!.drawArrays(this.gl!.TRIANGLES, 0, positions.length / 2);
    });
  }

  cleanup(): void {
    // Cleanup if needed
    this.gl = null;
    this.program = null;
    this.canvas = null;
  }
}
