// filters.js — DSP Filters
// params and currentFilter are defined in app.js (loaded before this file)

const clamp = v => Math.min(255, Math.max(0, v));

// ── 1. Grayscale ──
function grayscale(d) {
  for (let i = 0; i < d.data.length; i += 4) {
    const g = 0.299*d.data[i] + 0.587*d.data[i+1] + 0.114*d.data[i+2];
    d.data[i] = d.data[i+1] = d.data[i+2] = g;
  }
  return d;
}

// ── 2. Sepia ──
function sepia(d) {
  for (let i = 0; i < d.data.length; i += 4) {
    const r=d.data[i], g=d.data[i+1], b=d.data[i+2];
    d.data[i]   = clamp(r*.393 + g*.769 + b*.189);
    d.data[i+1] = clamp(r*.349 + g*.686 + b*.168);
    d.data[i+2] = clamp(r*.272 + g*.534 + b*.131);
  }
  return d;
}

// ── 3. Blur — Fast Box Blur (3 passes) ──
function blur(imageData) {
  const radius = Math.max(1, Math.round(params.blurRadius || 2));
  const { width: w, height: h } = imageData;
  const src = imageData.data;
  const tmp = new Uint8ClampedArray(src.length);

  // Horizontal pass
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r=0, g=0, b=0, count=0;
      for (let kx = -radius; kx <= radius; kx++) {
        const sx = Math.min(w-1, Math.max(0, x+kx));
        const idx = (y*w+sx)*4;
        r += src[idx]; g += src[idx+1]; b += src[idx+2]; count++;
      }
      const di = (y*w+x)*4;
      tmp[di]=r/count; tmp[di+1]=g/count; tmp[di+2]=b/count; tmp[di+3]=src[di+3];
    }
  }
  // Vertical pass
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r=0, g=0, b=0, count=0;
      for (let ky = -radius; ky <= radius; ky++) {
        const sy = Math.min(h-1, Math.max(0, y+ky));
        const idx = (sy*w+x)*4;
        r += tmp[idx]; g += tmp[idx+1]; b += tmp[idx+2]; count++;
      }
      const di = (y*w+x)*4;
      src[di]=r/count; src[di+1]=g/count; src[di+2]=b/count;
    }
  }
  return imageData;
}

// ── 4. Sharpen ──
function sharpen(imageData) {
  const { width: w, height: h } = imageData;
  const src = new Uint8ClampedArray(imageData.data), dst = imageData.data;
  const K = [0,-1,0,-1,5,-1,0,-1,0];
  for (let y = 1; y < h-1; y++) for (let x = 1; x < w-1; x++) {
    let r=0, g=0, b=0;
    for (let ky=-1; ky<=1; ky++) for (let kx=-1; kx<=1; kx++) {
      const idx = ((y+ky)*w+(x+kx))*4, kv = K[(ky+1)*3+(kx+1)];
      r+=src[idx]*kv; g+=src[idx+1]*kv; b+=src[idx+2]*kv;
    }
    const di = (y*w+x)*4;
    dst[di]=clamp(r); dst[di+1]=clamp(g); dst[di+2]=clamp(b);
  }
  return imageData;
}

// ── 5. Brightness ──
function brightnessFilter(d) {
  const b = params.brightness;
  for (let i = 0; i < d.data.length; i += 4) {
    d.data[i]  =clamp(d.data[i]  +b);
    d.data[i+1]=clamp(d.data[i+1]+b);
    d.data[i+2]=clamp(d.data[i+2]+b);
  }
  return d;
}

// ── 6. Contrast ──
function contrastFilter(d) {
  const c = params.contrast;
  for (let i = 0; i < d.data.length; i += 4) {
    d.data[i]  =clamp((d.data[i]  -128)*c+128);
    d.data[i+1]=clamp((d.data[i+1]-128)*c+128);
    d.data[i+2]=clamp((d.data[i+2]-128)*c+128);
  }
  return d;
}

// ── 7. Invert ──
function invert(d) {
  for (let i = 0; i < d.data.length; i += 4) {
    d.data[i]=255-d.data[i]; d.data[i+1]=255-d.data[i+1]; d.data[i+2]=255-d.data[i+2];
  }
  return d;
}

// ── 8. RGB Glitch ──
function rgbGlitch(imageData) {
  const { width: w, height: h } = imageData;
  const src = new Uint8ClampedArray(imageData.data), dst = imageData.data;
  const off = params.glitchOffset || 8;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const di = (y*w+x)*4;
    dst[di]   = src[(y*w + Math.min(w-1, x+off))*4];
    dst[di+1] = src[di+1];
    dst[di+2] = src[(y*w + Math.max(0, x-off))*4+2];
    dst[di+3] = 255;
  }
  return imageData;
}

// ── 9. Edge Detection — Sobel ──
function edgeDetect(imageData) {
  const { width: w, height: h } = imageData;
  const src = new Uint8ClampedArray(imageData.data), dst = imageData.data;
  const Kx = [-1,0,1,-2,0,2,-1,0,1];
  const Ky = [-1,-2,-1,0,0,0,1,2,1];
  for (let y = 1; y < h-1; y++) for (let x = 1; x < w-1; x++) {
    let gxR=0,gyR=0,gxG=0,gyG=0,gxB=0,gyB=0;
    for (let ky=-1; ky<=1; ky++) for (let kx=-1; kx<=1; kx++) {
      const idx = ((y+ky)*w+(x+kx))*4, ki = (ky+1)*3+(kx+1);
      gxR+=src[idx]*Kx[ki];   gyR+=src[idx]*Ky[ki];
      gxG+=src[idx+1]*Kx[ki]; gyG+=src[idx+1]*Ky[ki];
      gxB+=src[idx+2]*Kx[ki]; gyB+=src[idx+2]*Ky[ki];
    }
    const di = (y*w+x)*4;
    dst[di]  =clamp(Math.sqrt(gxR*gxR+gyR*gyR));
    dst[di+1]=clamp(Math.sqrt(gxG*gxG+gyG*gyG));
    dst[di+2]=clamp(Math.sqrt(gxB*gxB+gyB*gyB));
  }
  return imageData;
}

// ── 10. Emboss ──
function emboss(imageData) {
  const { width: w, height: h } = imageData;
  const src = new Uint8ClampedArray(imageData.data), dst = imageData.data;
  const K = [-2,-1,0,-1,1,1,0,1,2];
  for (let y = 1; y < h-1; y++) for (let x = 1; x < w-1; x++) {
    let r=0, g=0, b=0;
    for (let ky=-1; ky<=1; ky++) for (let kx=-1; kx<=1; kx++) {
      const idx = ((y+ky)*w+(x+kx))*4, kv = K[(ky+1)*3+(kx+1)];
      r+=src[idx]*kv; g+=src[idx+1]*kv; b+=src[idx+2]*kv;
    }
    const di = (y*w+x)*4;
    dst[di]=clamp(r+128); dst[di+1]=clamp(g+128); dst[di+2]=clamp(b+128);
  }
  return imageData;
}

// ── 11. Pixelate ──
function pixelate(imageData) {
  const { width: w, height: h } = imageData;
  const dst = imageData.data;
  const size = params.pixelSize || 10;
  for (let y = 0; y < h; y += size) for (let x = 0; x < w; x += size) {
    let r=0, g=0, b=0, count=0;
    for (let dy=0; dy<size && y+dy<h; dy++) for (let dx=0; dx<size && x+dx<w; dx++) {
      const idx = ((y+dy)*w+(x+dx))*4;
      r+=dst[idx]; g+=dst[idx+1]; b+=dst[idx+2]; count++;
    }
    r/=count; g/=count; b/=count;
    for (let dy=0; dy<size && y+dy<h; dy++) for (let dx=0; dx<size && x+dx<w; dx++) {
      const idx = ((y+dy)*w+(x+dx))*4;
      dst[idx]=r; dst[idx+1]=g; dst[idx+2]=b;
    }
  }
  return imageData;
}

// ── 12. Vignette ──
function vignette(imageData) {
  const { width: w, height: h } = imageData;
  const dst = imageData.data;
  const cx=w/2, cy=h/2, maxDist=Math.sqrt(cx*cx+cy*cy);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx=x-cx, dy=y-cy;
    const factor = Math.max(0, 1 - Math.sqrt(dx*dx+dy*dy)/maxDist*1.5);
    const idx = (y*w+x)*4;
    dst[idx]  =clamp(dst[idx]  *factor);
    dst[idx+1]=clamp(dst[idx+1]*factor);
    dst[idx+2]=clamp(dst[idx+2]*factor);
  }
  return imageData;
}

// ── 13. Noise ──
function noiseFilter(imageData) {
  const dst = imageData.data;
  const amount = params.noiseAmount || 30;
  for (let i = 0; i < dst.length; i += 4) {
    const n = (Math.random()-0.5)*amount*2;
    dst[i]  =clamp(dst[i]  +n);
    dst[i+1]=clamp(dst[i+1]+n);
    dst[i+2]=clamp(dst[i+2]+n);
  }
  return imageData;
}

// ── Dispatcher ──
function applyFilter(imageData) {
  const filters = {
    grayscale,
    sepia,
    blur,
    sharpen,
    brightness: brightnessFilter,
    contrast:   contrastFilter,
    invert,
    glitch:     rgbGlitch,
    edge:       edgeDetect,
    emboss,
    pixelate,
    vignette,
    noise:      noiseFilter,
  };
  const fn = filters[currentFilter];
  return fn ? fn(imageData) : imageData;
}
