// Trace the union of the selected meshes, including concave edges and holes.
export function selectionMaskPath(pixels, width, height, scaleX = 1, scaleY = 1) {
    const edges = new Map(), stride = width + 1;
    const filled = (x, y) => x >= 0 && y >= 0 && x < width && y < height && pixels[((height - 1 - y) * width + x) * 4 + 3] > 127;
    const add = (x, y, nx, ny) => {
        const from = y * stride + x, to = ny * stride + nx;
        const list = edges.get(from);
        if (list) list.push(to); else edges.set(from, [to]);
    };
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        if (!filled(x, y)) continue;
        if (!filled(x, y - 1)) add(x, y, x + 1, y);
        if (!filled(x + 1, y)) add(x + 1, y, x + 1, y + 1);
        if (!filled(x, y + 1)) add(x + 1, y + 1, x, y + 1);
        if (!filled(x - 1, y)) add(x, y + 1, x, y);
    }
    const paths = [];
    while (edges.size) {
        const start = edges.keys().next().value, points = [];
        let current = start;
        do {
            points.push([current % stride, Math.floor(current / stride)]);
            const next = edges.get(current);
            const previous = current;
            current = next.pop();
            if (!next.length) edges.delete(previous);
        } while (current !== start);
        points.push(points[0]);
        // Smooth raster stairs without rounding the object's larger corners.
        const keep = new Set([0, points.length - 1]), pending = [[0, points.length - 1]];
        while (pending.length) {
            const [a, b] = pending.pop(), [ax, ay] = points[a], [bx, by] = points[b];
            const dx = bx - ax, dy = by - ay, length = dx * dx + dy * dy;
            let distance = 1.44, split = -1;
            for (let i = a + 1; i < b; i++) {
                const [x, y] = points[i], t = length ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / length)) : 0;
                const d = (x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2;
                if (d > distance) { distance = d; split = i; }
            }
            if (split !== -1) { keep.add(split); pending.push([a, split], [split, b]); }
        }
        const contour = [...keep].sort((a, b) => a - b).slice(0, -1);
        if (contour.length < 3) continue;
        const point = i => `${(points[i][0] * scaleX).toFixed(2)} ${(points[i][1] * scaleY).toFixed(2)}`;
        let path = "", pen = false, clipped = false;
        for (let i = 0; i < contour.length; i++) {
            const a = contour[i], b = contour[(i + 1) % contour.length];
            const [ax, ay] = points[a], [bx, by] = points[b];
            // The viewport edge is a crop, not part of the object's silhouette.
            if ((ax === bx && (ax === 0 || ax === width)) || (ay === by && (ay === 0 || ay === height))) {
                pen = false; clipped = true; continue;
            }
            if (!pen) path += "M" + point(a);
            path += "L" + point(b); pen = true;
        }
        if (path) paths.push(path + (clipped ? "" : "Z"));
    }
    return paths.join("");
}

export class RoomSelectionOutline {
    constructor(T) {
        this.scene = new T.Scene();
        this.root = new T.Group();
        this.root.matrixAutoUpdate = false;
        this.scene.add(this.root);
        this.material = new T.MeshBasicMaterial({color: 0xffffff, side: T.DoubleSide, depthTest: false, depthWrite: false, toneMapped: false});
        this.target = new T.WebGLRenderTarget(1, 1, {depthBuffer: false, stencilBuffer: false});
        this.viewport = new T.Vector4(); this.scissor = new T.Vector4(); this.clearColor = new T.Color();
        this.ownedGeometry = new Set();
        this.key = ""; this.path = "";
    }

    clear() {
        this.root.clear();
        this.root.matrix.identity();
        for (const geometry of this.ownedGeometry) geometry.dispose();
        this.ownedGeometry.clear();
        this.key = ""; this.path = "";
    }

    draw(renderer, camera, matrix, width, height) {
        const key = [width, height, ...matrix.elements, ...camera.matrixWorldInverse.elements, ...camera.projectionMatrix.elements].join(",");
        if (key === this.key) return this.path;
        const scale = Math.min(1, 1024 / Math.max(width, height));
        const w = Math.max(1, Math.ceil(width * scale)), h = Math.max(1, Math.ceil(height * scale));
        if (this.target.width !== w || this.target.height !== h) {
            this.target.setSize(w, h);
            this.pixels = new Uint8Array(w * h * 4);
        }
        if (!this.pixels) this.pixels = new Uint8Array(w * h * 4);
        this.root.matrix.copy(matrix);
        const target = renderer.getRenderTarget(), scissorTest = renderer.getScissorTest(), alpha = renderer.getClearAlpha();
        renderer.getViewport(this.viewport); renderer.getScissor(this.scissor); renderer.getClearColor(this.clearColor);
        try {
            renderer.setRenderTarget(this.target);
            renderer.setScissorTest(false);
            renderer.setClearColor(0x000000, 0);
            renderer.clear(true, false, false);
            renderer.render(this.scene, camera);
            renderer.readRenderTargetPixels(this.target, 0, 0, w, h, this.pixels);
        } finally {
            renderer.setRenderTarget(target);
            renderer.setViewport(this.viewport); renderer.setScissor(this.scissor); renderer.setScissorTest(scissorTest);
            renderer.setClearColor(this.clearColor, alpha);
        }
        this.path = selectionMaskPath(this.pixels, w, h, width / w, height / h);
        this.key = key;
        return this.path;
    }

    dispose() {
        this.clear();
        this.target.dispose(); this.material.dispose(); this.pixels = null;
    }
}
