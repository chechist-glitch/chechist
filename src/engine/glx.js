// AZAHAR engine - glx: the small WebGL2 toolbox every pass is built from.
//
//   const glx = createGLX(gl);
//   const prog = glx.program('name', vertexSource, fragmentSource, ['DEFINE_A']);   // cached, errors show the source line
//   prog.use(); prog.f4('u_cam', x, y, s, d); prog.i1('u_mode', 2);                   // setters ignore unknown uniforms
//   const rt = glx.createTarget('sceneHDR', [{ format: 'rgba16f', filter: 'linear' }]); rt.resize(w, h);
//   glx.bindTarget(rt);  glx.bindTex(0, rt.tex[0]);  glx.drawFullscreen();
//
// Shader sources are written WITHOUT the "#version" line and precision statements: glx prepends them
// (see GLSL_HEADER) together with the requested #defines.

/** Prepended to every vertex and fragment shader. */
export const GLSL_HEADER = '#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp sampler2D;\n';

/**
 * Vertex shader of a fullscreen pass (one oversized triangle, no vertex buffers). v_uv is 0..1 over the target.
 * Draw it with glx.drawFullscreen().
 */
export const FULLSCREEN_VS = `
out vec2 v_uv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  v_uv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

function describeShaderError(label, src, log) {
  const lines = src.split('\n');
  const out = [];
  const seen = new Set();
  const re = /ERROR:\s*\d+:(\d+):\s*([^\n]*)/g;
  let m;
  while ((m = re.exec(log)) && out.length < 6) {
    const n = Number(m[1]);
    if (seen.has(n)) { out.push(`  line ${n}: ${m[2]}`); continue; }
    seen.add(n);
    let block = `  line ${n}: ${m[2]}\n`;
    for (let k = Math.max(1, n - 2); k <= Math.min(lines.length, n + 1); k++) {
      block += `   ${k === n ? '>' : ' '} ${String(k).padStart(4)} | ${lines[k - 1]}\n`;
    }
    out.push(block);
  }
  return `[glx] ${label}\n${out.length ? out.join('\n') : log}`;
}

/**
 * A linked GLSL program with cached uniform locations. All setters silently ignore uniforms that do not exist
 * (or were optimised away), so shared "set the frame uniforms" helpers can be used with any program.
 */
export class Program {
  /**
   * @param {WebGL2RenderingContext} gl
   * @param {string} name   label used in error messages
   * @param {string} vsFull complete vertex source (header included)
   * @param {string} fsFull complete fragment source (header included)
   */
  constructor(gl, name, vsFull, fsFull) {
    this.gl = gl;
    this.name = name;
    const compile = (type, src, kind) => {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS) && !gl.isContextLost()) {
        const log = gl.getShaderInfoLog(sh) || 'unknown error';
        gl.deleteShader(sh);
        throw new Error(describeShaderError(`${kind} shader of program "${name}" failed to compile:`, src, log));
      }
      return sh;
    };
    const vs = compile(gl.VERTEX_SHADER, vsFull, 'vertex');
    const fs = compile(gl.FRAGMENT_SHADER, fsFull, 'fragment');
    const handle = gl.createProgram();
    gl.attachShader(handle, vs);
    gl.attachShader(handle, fs);
    gl.linkProgram(handle);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(handle, gl.LINK_STATUS) && !gl.isContextLost()) {
      const log = gl.getProgramInfoLog(handle) || 'unknown error';
      throw new Error(`[glx] program "${name}" failed to link:\n${log}`);
    }
    /** @type {WebGLProgram} */
    this.handle = handle;
    /** uniform name -> location (array uniforms are stored without the "[0]" suffix) */
    this.loc = Object.create(null);
    const n = gl.getProgramParameter(handle, gl.ACTIVE_UNIFORMS) || 0;
    for (let i = 0; i < n; i++) {
      const info = gl.getActiveUniform(handle, i);
      if (!info) continue;
      const base = info.name.replace(/\[0\]$/, '');
      this.loc[base] = gl.getUniformLocation(handle, info.name);
    }
  }

  /** Make this the current program. */
  use() { this.gl.useProgram(this.handle); return this; }
  /** @param {string} n uniform name */
  has(n) { return this.loc[n] !== undefined; }
  i1(n, x) { const l = this.loc[n]; if (l !== undefined) this.gl.uniform1i(l, x); }
  f1(n, x) { const l = this.loc[n]; if (l !== undefined) this.gl.uniform1f(l, x); }
  f2(n, x, y) { const l = this.loc[n]; if (l !== undefined) this.gl.uniform2f(l, x, y); }
  f3(n, x, y, z) { const l = this.loc[n]; if (l !== undefined) this.gl.uniform3f(l, x, y, z); }
  f4(n, x, y, z, w) { const l = this.loc[n]; if (l !== undefined) this.gl.uniform4f(l, x, y, z, w); }
  /** Set a vec3 from an array-like [r, g, b] times an optional scalar. */
  v3(n, a, k = 1) { const l = this.loc[n]; if (l !== undefined) this.gl.uniform3f(l, a[0] * k, a[1] * k, a[2] * k); }
  /** Set a float / vec array uniform from a Float32Array (size = components per element: 1..4). */
  fv(n, size, arr) {
    const l = this.loc[n];
    if (l === undefined) return;
    const gl = this.gl;
    if (size === 1) gl.uniform1fv(l, arr); else if (size === 2) gl.uniform2fv(l, arr);
    else if (size === 3) gl.uniform3fv(l, arr); else gl.uniform4fv(l, arr);
  }
  /**
   * Bind sampler uniforms to texture units once (the program must be in use).
   * @param {Object<string, number>} map  e.g. { u_albedo: 0, u_normal: 1 }
   */
  samplers(map) { for (const k in map) this.i1(k, map[k]); return this; }
}

/**
 * @typedef {Object} AttachmentSpec
 * @property {'rgba8'|'rgba16f'|'rg16f'|'r16f'|'r8'} format
 * @property {'nearest'|'linear'} [filter]   default 'nearest'
 * @property {boolean} [mips]                allocate for mipmapping (min filter LINEAR_MIPMAP_LINEAR; call target.generateMips())
 * @property {'clamp'|'repeat'} [wrap]       default 'clamp'
 */

/**
 * @typedef {Object} Target  a framebuffer with 1..n colour textures of the same size (no depth).
 * @property {string} name
 * @property {number} w
 * @property {number} h
 * @property {WebGLFramebuffer} fbo
 * @property {WebGLTexture[]} tex   one per attachment
 * @property {(w:number, h:number) => boolean} resize  reallocates when the size changed; returns true if it did
 * @property {() => void} generateMips  regenerate mipmaps of attachment 0
 * @property {() => void} rebuild  recreate the GL objects (after a context restore)
 */

/**
 * Create the toolbox for a context.
 * @param {WebGL2RenderingContext} gl
 */
export function createGLX(gl) {
  const programs = new Map();
  /** @type {Target[]} */
  const targets = [];
  let fsVao = gl.createVertexArray();

  const FORMATS = {
    rgba8: [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE],
    rgba16f: [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT],
    rg16f: [gl.RG16F, gl.RG, gl.HALF_FLOAT],
    r16f: [gl.R16F, gl.RED, gl.HALF_FLOAT],
    r8: [gl.R8, gl.RED, gl.UNSIGNED_BYTE],
  };

  const glx = {
    gl,
    programs,
    targets,
    /** number of draw calls issued through glx.draw* since the counter was last reset (renderer resets it per frame) */
    drawCalls: 0,

    /**
     * Compile + link (or fetch from the cache) a program. Sources come without "#version" / precision lines.
     * Throws an Error whose message contains the failing source lines.
     * @param {string} name      cache key and error label
     * @param {string} vs        vertex shader body
     * @param {string} fs        fragment shader body
     * @param {string[]} [defines]  each becomes "#define NAME" in both shaders (they are part of the cache key)
     * @returns {Program}
     */
    program(name, vs, fs, defines) {
      const key = defines && defines.length ? name + '|' + defines.join(',') : name;
      let p = programs.get(key);
      if (!p) {
        const defs = defines && defines.length ? defines.map((d) => `#define ${d}\n`).join('') : '';
        p = new Program(gl, key, GLSL_HEADER + defs + vs, GLSL_HEADER + defs + fs);
        programs.set(key, p);
      }
      return p;
    },

    /**
     * Create a render target. It has no storage until target.resize(w, h) is called.
     * @param {string} name
     * @param {AttachmentSpec[]} specs
     * @returns {Target}
     */
    createTarget(name, specs) {
      const t = { name, w: 0, h: 0, fbo: null, tex: [], specs, resize: null, generateMips: null, rebuild: null };
      const build = () => {
        t.fbo = gl.createFramebuffer();
        t.tex = specs.map((s) => {
          const tex = gl.createTexture();
          gl.bindTexture(gl.TEXTURE_2D, tex);
          const lin = s.filter === 'linear';
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, s.mips ? gl.LINEAR_MIPMAP_LINEAR : (lin ? gl.LINEAR : gl.NEAREST));
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, lin || s.mips ? gl.LINEAR : gl.NEAREST);
          const wrap = s.wrap === 'repeat' ? gl.REPEAT : gl.CLAMP_TO_EDGE;
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
          return tex;
        });
        t.w = 0; t.h = 0;
      };
      t.resize = (w, h) => {
        w = Math.max(1, w | 0); h = Math.max(1, h | 0);
        if (w === t.w && h === t.h) return false;
        t.w = w; t.h = h;
        gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
        const bufs = [];
        specs.forEach((s, i) => {
          const f = FORMATS[s.format];
          if (!f) throw new Error(`[glx] target "${name}": unknown format ${s.format}`);
          gl.bindTexture(gl.TEXTURE_2D, t.tex[i]);
          gl.texImage2D(gl.TEXTURE_2D, 0, f[0], w, h, 0, f[1], f[2], null);
          if (s.mips) gl.generateMipmap(gl.TEXTURE_2D);
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t.tex[i], 0);
          bufs.push(gl.COLOR_ATTACHMENT0 + i);
        });
        gl.drawBuffers(bufs);
        const st = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
        if (st !== gl.FRAMEBUFFER_COMPLETE && !gl.isContextLost()) {
          throw new Error(`[glx] target "${name}" (${w}x${h}) is incomplete: 0x${st.toString(16)}`);
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        return true;
      };
      t.generateMips = () => { gl.bindTexture(gl.TEXTURE_2D, t.tex[0]); gl.generateMipmap(gl.TEXTURE_2D); };
      t.rebuild = () => { const w = t.w, h = t.h; build(); if (w && h) t.resize(w, h); };
      build();
      targets.push(t);
      return t;
    },

    /**
     * Bind a target (or the canvas with null) for drawing and set the viewport to its full size.
     * @param {Target|null} t
     */
    bindTarget(t) {
      if (t) { gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo); gl.viewport(0, 0, t.w, t.h); }
      else { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight); }
    },

    /**
     * Bind a 2D texture to a texture unit (optionally with a sampler object; null = the texture's own parameters).
     * @param {number} unit
     * @param {WebGLTexture} tex
     * @param {WebGLSampler|null} [sampler]
     */
    bindTex(unit, tex, sampler = null) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.bindSampler(unit, sampler);
    },

    /** Draw the fullscreen triangle with the current program (its vertex shader must be FULLSCREEN_VS). */
    drawFullscreen() {
      gl.bindVertexArray(fsVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      glx.drawCalls++;
    },

    /** Forget every GL object after a context loss and recreate programs lazily / targets immediately. */
    restore() {
      programs.clear();
      fsVao = gl.createVertexArray();
      for (const t of targets) t.rebuild();
    },
  };
  return glx;
}
