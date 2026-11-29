import { rasterizeBrushSegment, hardRoundBrushCoverage } from './brush_math.js';

// Live brushes use the same nearest-segment/falloff/max-union as the CPU
// rasterizer. Hard round edges use exact scanline coverage. No GPU readback
// takes place while the pointer moves. The canvas
// remains a normal drawImage source for masks, composition and PNG export.
export class LiveBrushRaster {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.canvas.height = 1;
    this.segments = [];
    try {
      const gl = this.gl = this.canvas.getContext('webgl2', {
        alpha: true, premultipliedAlpha: true, antialias: false,
        depth: false, stencil: false, preserveDrawingBuffer: true,
      });
      if (!gl) return;
      const shader = (type, source) => {
        const s = gl.createShader(type); gl.shaderSource(s, source); gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { gl.deleteShader(s); throw new Error('Brush shader unavailable'); }
        return s;
      };
      const vertex = shader(gl.VERTEX_SHADER, `#version 300 es
        void main() {
          vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
          gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
        }`);
      const fragment = shader(gl.FRAGMENT_SHADER, `#version 300 es
        precision highp float;
        uniform vec2 size, start, end, stampOrigin, stampSize;
        uniform float radius, softness, opacity;
        uniform bool square;
        uniform int seed;
        uniform vec3 color;
        uniform sampler2D base, manualMask, protection;
        out vec4 pixel;
        void main() {
          vec2 p = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y);
          float alpha;
          if (seed == 4) {
            alpha = texture(base,(p-stampOrigin)/stampSize).r * floor(opacity*255.0+0.5)/255.0;
          } else if (seed == 3) {
            vec2 uv = p/size;
            float automatic = floor(texture(base,uv).a*(1.0-texture(protection,uv).a)*255.0+0.5)/255.0;
            alpha = max(automatic,texture(manualMask,uv).r);
          } else if (seed != 0) {
            vec4 texel = texture(base, p / size);
            alpha = seed == 2 ? floor(dot(texel.rgb,vec3(1.0/3.0))*255.0+0.5)/255.0 : texel.a;
          } else {
            vec2 delta = end - start;
            float len = dot(delta, delta);
            float t = len < 0.0001 ? 0.0 : clamp(dot(p-start, delta)/len, 0.0, 1.0);
            vec2 d = p - (start + t * delta);
            float dist = square ? max(abs(d.x), abs(d.y)) : length(d);
            if (dist > radius) discard;
            float hard = radius * (1.0-softness);
            float q = clamp((dist-hard)/max(0.0001,radius-hard),0.0,1.0);
            float falloff = softness <= 0.001 ? 1.0 : 1.0-q*q*q*(q*(q*6.0-15.0)+10.0);
            alpha = floor(clamp(falloff*opacity,0.0,1.0)*255.0+0.5)/255.0;
          }
          pixel = vec4(color * alpha, alpha);
        }`);
      const program = this.program = gl.createProgram();
      gl.attachShader(program, vertex); gl.attachShader(program, fragment); gl.linkProgram(program);
      gl.deleteShader(vertex); gl.deleteShader(fragment);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('Brush program unavailable');
      this.uniforms = Object.fromEntries(['size','start','end','stampOrigin','stampSize','radius','softness','opacity','square','seed','color','base','manualMask','protection'].map(n=>[n,gl.getUniformLocation(program,n)]));
      this.texture = gl.createTexture();
      this.textures = [this.texture];
      this.textureSources = [];
      gl.bindTexture(gl.TEXTURE_2D,this.texture);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4));
      gl.disable(gl.DITHER);
      this.ready = true;
      // ANGLE may defer native shader compilation until its first draw. Pay
      // that cost when the editor is created, never on the first brush mark.
      gl.useProgram(program);
      gl.uniform2f(this.uniforms.size,1,1); gl.uniform1f(this.uniforms.radius,1);
      gl.uniform1f(this.uniforms.opacity,1); gl.uniform3f(this.uniforms.color,1,1,1);
      gl.enable(gl.BLEND); gl.blendEquation(gl.MAX);
      gl.drawArrays(gl.TRIANGLES,0,3);
      gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4));
      this.maxSize = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    } catch {
      this.ready = false;
    }
    this.canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); this.ready = false; });
  }

  begin(width, height, source = null, color = [255,255,255]) {
    this.segments = []; this.cpu = null; this.color = color;
    this.width = width; this.height = height;
    this.base = null;
    if (source) {
      this.base = document.createElement('canvas');
      this.base.width = width; this.base.height = height;
      this.base.getContext('2d').drawImage(source,0,0);
    }
    const gl = this.gl;
    if (!this.ready || gl.isContextLost() || Math.max(width,height)>this.maxSize) return this.fallback();
    this.prepare(width, height);
    gl.viewport(0,0,width,height); gl.disable(gl.SCISSOR_TEST); gl.disable(gl.BLEND);
    gl.clearColor(0,0,0,0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.program);
    const u = this.uniforms;
    gl.uniform2f(u.size,width,height); gl.uniform3f(u.color,...color.map(v=>v/255));
    if (source) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D,this.texture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source);
      gl.uniform1i(u.base,0); gl.uniform1i(u.seed,1); gl.drawArrays(gl.TRIANGLES,0,3);
      this.textureSources[0] = source;
    }
    gl.uniform1i(u.seed,0); gl.enable(gl.BLEND);
    return this.canvas;
  }

  prepare(width, height) {
    if (!this.ready || Math.max(width,height)>this.maxSize) return;
    if (this.canvas.width !== width) this.canvas.width = width;
    if (this.canvas.height !== height) this.canvas.height = height;
  }

  convertMask(source, width, height, target = null, region = null) {
    return this.maskPass([source],width,height,target,region,[255,255,255]);
  }

  composeMaskPreview(automatic, manual, protection, width, height, target, region, color) {
    return this.maskPass([automatic,manual,protection],width,height,target,region,color);
  }

  beginMaskAccumulation(width, height) {
    const gl = this.gl;
    if (!this.ready || gl.isContextLost() || Math.max(width,height)>this.maxSize) return false;
    this.prepare(width,height);
    gl.viewport(0,0,width,height); gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(0,0,0,0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.program); gl.enable(gl.BLEND);
    gl.uniform2f(this.uniforms.size,width,height);
    gl.uniform3f(this.uniforms.color,1,1,1);
    gl.uniform1i(this.uniforms.base,0); gl.uniform1i(this.uniforms.seed,1);
    return true;
  }

  accumulateMask(source, include, occlude = true) {
    const gl = this.gl;
    this.uploadTexture(0,source);
    // Bottom to top: attenuate the existing maximum by the next layer, then
    // include this layer. max(a,b)*(1-c) == max(a*(1-c),b*(1-c)), including
    // monotone 8-bit rounding, so no pairwise layer scan is necessary.
    if (occlude) {
      gl.blendEquation(gl.FUNC_ADD); gl.blendFunc(gl.ZERO,gl.ONE_MINUS_SRC_ALPHA);
      gl.drawArrays(gl.TRIANGLES,0,3);
    }
    if (include) { gl.blendEquation(gl.MAX); gl.drawArrays(gl.TRIANGLES,0,3); }
  }

  uploadTexture(index, source, unchanged = false) {
    const gl=this.gl;
    gl.activeTexture(gl.TEXTURE0+index);
    if (!this.textures[index]) {
      this.textures[index]=gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D,this.textures[index]);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    } else gl.bindTexture(gl.TEXTURE_2D,this.textures[index]);
    if (unchanged && this.textureSources[index] === source) return;
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);
    if (source) gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source);
    else gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4));
    this.textureSources[index]=source;
  }

  maskPass(sources, width, height, target, region, color) {
    const gl = this.gl;
    if (!this.ready || gl.isContextLost() || Math.max(width,height)>this.maxSize) return null;
    this.prepare(width,height);
    target ||= document.createElement('canvas');
    if (target.width !== width) target.width=width;
    if (target.height !== height) target.height=height;
    const {x,y,width:w,height:h}=region || {x:0,y:0,width,height};
    gl.viewport(0,0,width,height); gl.enable(gl.SCISSOR_TEST); gl.scissor(x,height-y-h,w,h);
    gl.disable(gl.BLEND); gl.useProgram(this.program);
    sources.forEach((source,i)=>this.uploadTexture(i,source,sources.length===3&&i!==1));
    gl.uniform2f(this.uniforms.size,width,height); gl.uniform3f(this.uniforms.color,...color.map(v=>v/255));
    gl.uniform1i(this.uniforms.base,0); gl.uniform1i(this.uniforms.seed,sources.length===3?3:2);
    gl.uniform1i(this.uniforms.manualMask,1); gl.uniform1i(this.uniforms.protection,2);
    gl.drawArrays(gl.TRIANGLES,0,3);
    const ctx=target.getContext('2d');
    ctx.clearRect(x,y,w,h); ctx.drawImage(this.canvas,x,y,w,h,x,y,w,h);
    return target;
  }

  fallback() {
    if (this.cpu) return this.cpu;
    this.cpu = document.createElement('canvas');
    this.cpu.width = this.width; this.cpu.height = this.height;
    const ctx = this.cpu.getContext('2d',{willReadFrequently:true});
    if (this.base) ctx.drawImage(this.base,0,0);
    for (const args of this.segments) rasterizeBrushSegment(ctx,...args,this.color);
    return this.cpu;
  }

  segment(start,end,radius,softness,opacity=1,shape='round',erase=false) {
    const args = [{...start},{...end},radius,softness,opacity,shape,erase];
    const gl = this.gl;
    // Hard round coverage is computed as exact scanline spans and blended on
    // the GPU. Square hard brushes retain the original CPU implementation.
    if ((softness <= .001 && shape === 'square') || !this.ready || this.cpu || gl.isContextLost()) {
      const canvas = this.fallback();
      rasterizeBrushSegment(canvas.getContext('2d'),...args,this.color);
      return canvas;
    }
    this.segments.push(args);
    const x=Math.max(0,Math.floor(Math.min(start.x,end.x)-radius-1));
    const y=Math.max(0,Math.floor(Math.min(start.y,end.y)-radius-1));
    const right=Math.min(this.width,Math.ceil(Math.max(start.x,end.x)+radius+1));
    const bottom=Math.min(this.height,Math.ceil(Math.max(start.y,end.y)+radius+1));
    if (right<=x || bottom<=y) return this.canvas;
    gl.enable(gl.SCISSOR_TEST); gl.scissor(x,this.height-bottom,right-x,bottom-y);
    gl.useProgram(this.program);
    gl.blendEquation(erase ? gl.FUNC_ADD : gl.MAX);
    gl.blendFunc(gl.ZERO,gl.ONE_MINUS_SRC_ALPHA);
    const u=this.uniforms;
    gl.uniform1i(u.seed,0);
    if (softness <= .001) {
      const width=right-x,height=bottom-y;
      this.hardPixels=hardRoundBrushCoverage(start,end,radius,{x,y,width,height},this.hardPixels);
      gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,this.texture);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,width,height,0,gl.RGBA,gl.UNSIGNED_BYTE,
        new Uint8Array(this.hardPixels.buffer,this.hardPixels.byteOffset,width*height*4));
      this.textureSources[0]=null;
      gl.uniform1i(u.base,0);gl.uniform1i(u.seed,4);
      gl.uniform2f(u.stampOrigin,x,y);gl.uniform2f(u.stampSize,width,height);
    }
    gl.uniform2f(u.start,start.x,start.y); gl.uniform2f(u.end,end.x,end.y);
    gl.uniform1f(u.radius,radius); gl.uniform1f(u.softness,softness); gl.uniform1f(u.opacity,opacity); gl.uniform1i(u.square,shape==='square');
    gl.drawArrays(gl.TRIANGLES,0,3);
    return this.canvas;
  }

  end() { this.segments=[]; this.base=null; this.cpu=null; }
  source() { return this.ready && !this.cpu && !this.gl.isContextLost() ? this.canvas : this.fallback(); }
  dispose() {
    this.end();
    this.textureSources = [];
    this.hardPixels = null;
    if (this.gl) {
      for (const texture of this.textures || []) this.gl.deleteTexture(texture);
      this.gl.deleteProgram(this.program);
      this.gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
    this.canvas.width=this.canvas.height=1; this.ready=false;
  }
}
