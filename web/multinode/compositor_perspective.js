// Shared by the editor and its document preview. Each caller owns its renderer.
export function invertMat3(m) {
  const a00 = m[0], a01 = m[1], a02 = m[2];
  const a10 = m[3], a11 = m[4], a12 = m[5];
  const a20 = m[6], a21 = m[7], a22 = m[8];
  const b01 = a22 * a11 - a12 * a21;
  const b11 = -a22 * a10 + a12 * a20;
  const b21 = a21 * a10 - a11 * a20;
  const det = a00 * b01 + a01 * b11 + a02 * b21;
  if (Math.abs(det) < 0.00001) return null;
  const invDet = 1 / det;
  return new Float32Array([
    b01 * invDet,
    (-a22 * a01 + a02 * a21) * invDet,
    (a12 * a01 - a02 * a11) * invDet,
    b11 * invDet,
    (a22 * a00 - a02 * a20) * invDet,
    (-a12 * a00 + a02 * a10) * invDet,
    b21 * invDet,
    (-a21 * a00 + a01 * a20) * invDet,
    (a11 * a00 - a01 * a10) * invDet,
  ]);
}

export function inverseHomographyFromUnitSquare(pts) {
  const [p0, p1, p2, p3] = pts;
  const x0 = p0.x, y0 = p0.y;
  const x1 = p1.x, y1 = p1.y;
  const x2 = p2.x, y2 = p2.y;
  const x3 = p3.x, y3 = p3.y;
  const dx1 = x1 - x2;
  const dy1 = y1 - y2;
  const dx2 = x3 - x2;
  const dy2 = y3 - y2;
  const dx3 = x0 - x1 + x2 - x3;
  const dy3 = y0 - y1 + y2 - y3;
  const det = dx1 * dy2 - dx2 * dy1;
  if (Math.abs(det) < 0.00001) return null;
  const g = (dx3 * dy2 - dx2 * dy3) / det;
  const h = (dx1 * dy3 - dx3 * dy1) / det;
  const a = x1 - x0 + g * x1;
  const b = x3 - x0 + h * x3;
  const c = x0;
  const d = y1 - y0 + g * y1;
  const e = y3 - y0 + h * y3;
  const f = y0;
  return invertMat3([
    a, d, g,
    b, e, h,
    c, f, 1,
  ]);
}

export function createPerspectiveRenderer() {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true });
    if (!gl) return null;
    const compile = (type, src) => {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, src);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        console.warn("[RMS Compositor] shader compile failed:", gl.getShaderInfoLog(shader));
        gl.deleteShader(shader);
        return null;
      }
      return shader;
    };
    const vs = compile(gl.VERTEX_SHADER, `
      attribute vec2 a_position;
      void main() {
        gl_Position = vec4(a_position, 0.0, 1.0);
      }
    `);
    const fs = compile(gl.FRAGMENT_SHADER, `
      precision mediump float;
      uniform sampler2D u_image;
      uniform mat3 u_invH;
      uniform vec2 u_resolution;
      void main() {
        vec2 canvasPos = vec2(gl_FragCoord.x, u_resolution.y - gl_FragCoord.y);
        vec3 mapped = u_invH * vec3(canvasPos, 1.0);
        vec2 uv = mapped.xy / mapped.z;
        if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) discard;
        gl_FragColor = texture2D(u_image, uv);
      }
    `);
    if (!vs || !fs) {
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
      return null;
    }
    const program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    // The linked program owns its compiled executable; release shader handles.
    gl.detachShader(program, vs);
    gl.detachShader(program, fs);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.warn("[RMS Compositor] program link failed:", gl.getProgramInfoLog(program));
      gl.deleteProgram(program);
      return null;
    }
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    const renderer = {
      canvas,
      gl,
      program,
      positionBuffer: gl.createBuffer(),
      texture,
      aPosition: gl.getAttribLocation(program, "a_position"),
      uImage: gl.getUniformLocation(program, "u_image"),
      uResolution: gl.getUniformLocation(program, "u_resolution"),
      uInverse: gl.getUniformLocation(program, "u_invH"),
    };
    return renderer;
  }

export function renderPerspectiveWebGL(source, points, docW, docH, renderer) {
  if (!renderer || !Array.isArray(points) || points.length !== 4) return null;
  const { canvas, gl, program, positionBuffer, texture } = renderer;
  if (canvas.width !== docW || canvas.height !== docH) {
    canvas.width = docW;
    canvas.height = docH;
  }
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  const positions = new Float32Array([
    points[0].x / docW * 2 - 1, 1 - points[0].y / docH * 2,
    points[1].x / docW * 2 - 1, 1 - points[1].y / docH * 2,
    points[2].x / docW * 2 - 1, 1 - points[2].y / docH * 2,
    points[0].x / docW * 2 - 1, 1 - points[0].y / docH * 2,
    points[2].x / docW * 2 - 1, 1 - points[2].y / docH * 2,
    points[3].x / docW * 2 - 1, 1 - points[3].y / docH * 2,
  ]);
  const invH = inverseHomographyFromUnitSquare(points);
  if (!invH) return null;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, positions, gl.STREAM_DRAW);
  const aPosition = renderer.aPosition;
  gl.enableVertexAttribArray(aPosition);
  gl.vertexAttribPointer(aPosition, 2, gl.FLOAT, false, 0, 0);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  try {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  } catch (err) {
    console.warn("[RMS Compositor] WebGL perspective render failed:", err);
    return null;
  }
  gl.uniform1i(renderer.uImage, 0);
  gl.uniform2f(renderer.uResolution, docW, docH);
  gl.uniformMatrix3fv(renderer.uInverse, false, invH);
  gl.drawArrays(gl.TRIANGLES, 0, 6);
  gl.flush();
  return canvas;
}
