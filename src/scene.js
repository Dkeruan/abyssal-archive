import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value));
const mix = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, value) => {
  const t = clamp((value - a) / Math.max(0.0001, b - a));
  return t * t * (3 - 2 * t);
};
const surfaceDaylight = (phase) => {
  const t = clamp(Math.sin(Math.PI * phase) / 0.82);
  return t * t * (3 - 2 * t);
};
const seeded = (seed) => () => {
  let value = (seed += 0x6d2b79f5);
  value = Math.imul(value ^ (value >>> 15), value | 1);
  value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
  return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
};
const vec = (array) => new THREE.Vector3(array[0], array[1], array[2]);

function createWaterDetailTexture() {
  const size = 192;
  const pixels = new Uint8Array(size * size * 4);
  const fract = (value) => value - Math.floor(value);
  const hash = (x, y, period) => {
    const wrappedX = ((x % period) + period) % period;
    const wrappedY = ((y % period) + period) % period;
    return fract(Math.sin(wrappedX * 127.1 + wrappedY * 311.7 + period * 74.7) * 43758.5453);
  };
  const periodicNoise = (u, v, cells) => {
    const x = u * cells;
    const y = v * cells;
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = fract(x);
    const fy = fract(y);
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const a = mix(hash(ix, iy, cells), hash(ix + 1, iy, cells), sx);
    const b = mix(hash(ix, iy + 1, cells), hash(ix + 1, iy + 1, cells), sx);
    return mix(a, b, sy);
  };
  const heightAt = (u, v) => (
    periodicNoise(u, v, 5) * 0.54
    + periodicNoise(u, v, 11) * 0.29
    + periodicNoise(u, v, 23) * 0.17
  );
  const epsilon = 1 / size;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const v = y / size;
      const slopeX = (heightAt(u + epsilon, v) - heightAt(u - epsilon, v)) / (2 * epsilon);
      const slopeY = (heightAt(u, v + epsilon) - heightAt(u, v - epsilon)) / (2 * epsilon);
      const index = (y * size + x) * 4;
      pixels[index] = Math.round((0.5 - clamp(slopeX * 0.055, -0.42, 0.42)) * 255);
      pixels[index + 1] = Math.round(heightAt(u, v) * 255);
      pixels[index + 2] = Math.round((0.5 - clamp(slopeY * 0.055, -0.42, 0.42)) * 255);
      pixels[index + 3] = 255;
    }
  }
  const texture = new THREE.DataTexture(pixels, size, size, THREE.RGBAFormat);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

function material(color, options = {}) {
  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.72,
    metalness: 0.06,
    ...options,
  });
  mat.userData.baseOpacity = mat.opacity;
  return mat;
}

let softGlowTexture;
function getSoftGlowTexture() {
  if (softGlowTexture) return softGlowTexture;
  const size = 64;
  const pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = (x + 0.5) / size * 2 - 1;
      const dy = (y + 0.5) / size * 2 - 1;
      const radius = Math.hypot(dx, dy);
      const falloff = Math.exp(-radius * radius * 5.8) * (1 - smoothstep(0.58, 1, radius));
      const offset = (y * size + x) * 4;
      pixels[offset] = 255;
      pixels[offset + 1] = 255;
      pixels[offset + 2] = 255;
      pixels[offset + 3] = Math.round(falloff * 255);
    }
  }
  softGlowTexture = new THREE.DataTexture(pixels, size, size, THREE.RGBAFormat);
  softGlowTexture.colorSpace = THREE.SRGBColorSpace;
  softGlowTexture.needsUpdate = true;
  return softGlowTexture;
}

function addBar(parent, start, end, radius, mat, radialSegments = 7) {
  const a = start.isVector3 ? start : vec(start);
  const b = end.isVector3 ? end : vec(end);
  const delta = new THREE.Vector3().subVectors(b, a);
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, delta.length(), radialSegments), mat);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize());
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  parent.add(mesh);
  return mesh;
}

let fishScaleTexture;
function getFishScaleTexture() {
  if (fishScaleTexture || typeof document === "undefined") return fishScaleTexture;
  const canvas = document.createElement("canvas");
  canvas.width = 384;
  canvas.height = 192;
  const context = canvas.getContext("2d");
  if (!context) return null;
  const wash = context.createLinearGradient(0, 0, 0, canvas.height);
  wash.addColorStop(0, "#dce7e1");
  wash.addColorStop(0.46, "#aebfba");
  wash.addColorStop(1, "#657c7c");
  context.fillStyle = wash;
  context.fillRect(0, 0, canvas.width, canvas.height);

  // Fine, overlapping arcs give close fish silhouettes a soft scale texture
  // without making the small scene creatures read as metallic or patterned.
  context.lineWidth = 0.75;
  for (let row = -1; row < 16; row += 1) {
    const offset = row % 2 ? 0 : 12;
    for (let column = -1; column < 26; column += 1) {
      const x = column * 16 + offset;
      const y = row * 13 + 5;
      context.strokeStyle = "rgba(232, 245, 240, 0.12)";
      context.beginPath();
      context.arc(x, y, 8.4, 0.12, Math.PI - 0.12);
      context.stroke();
      context.strokeStyle = "rgba(24, 43, 48, 0.075)";
      context.beginPath();
      context.arc(x + 1, y + 1, 8.4, Math.PI + 0.18, Math.PI * 2 - 0.18);
      context.stroke();
    }
  }
  const rand = seeded(1492);
  for (let i = 0; i < 210; i += 1) {
    const radius = 0.35 + rand() * 1.25;
    context.fillStyle = rand() > 0.5 ? "rgba(232, 245, 241, 0.045)" : "rgba(17, 33, 39, 0.04)";
    context.beginPath();
    context.ellipse(rand() * canvas.width, rand() * canvas.height, radius * 1.5, radius, rand() * Math.PI, 0, Math.PI * 2);
    context.fill();
  }
  fishScaleTexture = new THREE.CanvasTexture(canvas);
  fishScaleTexture.colorSpace = THREE.SRGBColorSpace;
  fishScaleTexture.anisotropy = 2;
  return fishScaleTexture;
}

function makeFish(scale, tint, seed, silhouette = 0) {
  const group = new THREE.Group();
  const skin = material(tint, {
    map: getFishScaleTexture(),
    roughness: 0.72,
    metalness: 0.015,
    emissive: tint,
    emissiveIntensity: 0.025,
  });
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.42, 28, 18), skin);
  const profiles = [
    [1.25, 0.47, 0.5],
    [1.52, 0.3, 0.34],
    [0.92, 0.62, 0.46],
  ];
  body.scale.set(...profiles[silhouette % profiles.length]);
  group.add(body);

  const tailShape = new THREE.Shape();
  tailShape.moveTo(0, 0);
  if (silhouette === 1) {
    tailShape.lineTo(-0.56, 0.35);
    tailShape.lineTo(-0.37, 0.04);
    tailShape.lineTo(-0.61, -0.33);
  } else if (silhouette === 2) {
    tailShape.lineTo(-0.39, 0.35);
    tailShape.lineTo(-0.49, 0);
    tailShape.lineTo(-0.39, -0.35);
  } else {
    tailShape.lineTo(-0.42, 0.29);
    tailShape.lineTo(-0.35, 0);
    tailShape.lineTo(-0.42, -0.29);
  }
  tailShape.closePath();
  const tail = new THREE.Mesh(new THREE.ExtrudeGeometry(tailShape, {
    depth: 0.045,
    bevelEnabled: true,
    bevelSegments: 2,
    bevelSize: 0.018,
    bevelThickness: 0.012,
    curveSegments: 8,
  }), material(tint, { roughness: 0.78, side: THREE.DoubleSide, emissive: tint, emissiveIntensity: 0.025 }));
  tail.position.x = silhouette === 1 ? -0.62 : -0.5;
  tail.position.z = -0.01;
  group.add(tail);

  const fin = new THREE.Mesh(new THREE.ConeGeometry(silhouette === 2 ? 0.16 : 0.12, silhouette === 1 ? 0.26 : 0.34, 3), material(tint, { side: THREE.DoubleSide }));
  fin.position.set(-0.08, silhouette === 2 ? 0.32 : 0.23, 0);
  fin.rotation.z = Math.PI;
  group.add(fin);

  const pectoralFins = [];
  const pectoralShape = new THREE.Shape();
  pectoralShape.moveTo(0.08, 0.02);
  pectoralShape.quadraticCurveTo(-0.12, -0.02, -0.34, -0.27);
  pectoralShape.quadraticCurveTo(-0.14, -0.18, 0.02, -0.1);
  pectoralShape.closePath();
  for (const side of [-1, 1]) {
    const pectoral = new THREE.Mesh(new THREE.ShapeGeometry(pectoralShape, 8), material(tint, { side: THREE.DoubleSide, transparent: true, opacity: 0.82, roughness: 0.74 }));
    pectoral.position.set(-0.02, -0.08, side * 0.19);
    pectoral.rotation.set(side * 0.28, side * 0.24, -0.16);
    pectoral.userData.baseRotationZ = -0.16;
    group.add(pectoral);
    pectoralFins.push(pectoral);

    const gillCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.19, 0.18, side * 0.18),
      new THREE.Vector3(0.13, 0.02, side * 0.205),
      new THREE.Vector3(0.18, -0.15, side * 0.18),
    ]);
    group.add(new THREE.Mesh(new THREE.TubeGeometry(gillCurve, 8, 0.009, 4, false), material(0x243d45, { roughness: 0.88 })));
  }

  const eye = new THREE.Mesh(new THREE.SphereGeometry(0.038, 8, 6), new THREE.MeshBasicMaterial({ color: 0xd8edf0 }));
  eye.position.set(0.39, 0.03, 0.18);
  group.add(eye);
  const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 6), new THREE.MeshBasicMaterial({ color: 0x071216 }));
  pupil.position.set(0.41, 0.03, 0.211);
  group.add(pupil);

  const rand = seeded(seed);
  group.scale.setScalar(scale);
  group.userData.swim = {
    phase: rand() * Math.PI * 2,
    speed: 0.13 + rand() * 0.09,
    baseX: 0,
    baseY: 0,
    travel: silhouette === 1 ? 1.85 : silhouette === 2 ? 1.1 : 1.45,
    tail,
    pectoralFins,
  };
  return group;
}

function makeLanternfish(scale = 1) {
  const group = new THREE.Group();
  const bodyMaterial = material(0x314c58, { map: getFishScaleTexture(), roughness: 0.76, metalness: 0.015, emissive: 0x123744, emissiveIntensity: 0.1 });
  const finMaterial = material(0x5c7b82, { roughness: 0.79, side: THREE.DoubleSide, emissive: 0x244b53, emissiveIntensity: 0.08 });
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.48, 28, 18), bodyMaterial);
  body.scale.set(1.42, 0.42, 0.44);
  group.add(body);

  const tailShape = new THREE.Shape();
  tailShape.moveTo(0.04, 0);
  tailShape.lineTo(-0.44, 0.28);
  tailShape.lineTo(-0.3, 0.02);
  tailShape.lineTo(-0.5, -0.27);
  tailShape.closePath();
  const tail = new THREE.Mesh(new THREE.ExtrudeGeometry(tailShape, { depth: 0.04, bevelEnabled: true, bevelSegments: 2, bevelSize: 0.016, bevelThickness: 0.01, curveSegments: 8 }), finMaterial);
  tail.position.set(-0.61, 0, -0.015);
  group.add(tail);

  for (const side of [-1, 1]) {
    const pectoral = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.34, 4), finMaterial);
    pectoral.position.set(-0.05, -0.08, side * 0.3);
    pectoral.rotation.set(side * 0.35, 0, -0.78);
    group.add(pectoral);
  }
  const dorsal = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.38, 4), finMaterial);
  dorsal.position.set(-0.22, 0.34, 0);
  dorsal.rotation.z = 0.25;
  group.add(dorsal);
  const eye = new THREE.Mesh(new THREE.SphereGeometry(0.043, 8, 6), new THREE.MeshBasicMaterial({ color: 0xc9e8e6 }));
  eye.position.set(0.49, 0.04, 0.2);
  group.add(eye);

  const photophoreMaterial = new THREE.MeshBasicMaterial({ color: 0x6cc8bd, transparent: true, opacity: 0.72, toneMapped: false });
  for (let index = 0; index < 5; index += 1) {
    const photophore = new THREE.Mesh(new THREE.SphereGeometry(index === 2 ? 0.055 : 0.035, 7, 5), photophoreMaterial);
    photophore.position.set(0.28 - index * 0.22, -0.23, 0.17);
    group.add(photophore);
  }
  group.scale.setScalar(scale);
  group.userData.swim = { phase: 1.7, speed: 0.11, baseX: 0, baseY: 0, travel: 2.15, tail };
  return group;
}

function makeAnglerfish() {
  const group = new THREE.Group();
  const bodyMat = material(0x405c66, { map: getFishScaleTexture(), roughness: 0.78, metalness: 0.01, emissive: 0x294753, emissiveIntensity: 0.22 });
  const finMat = material(0x667e86, { roughness: 0.84, side: THREE.DoubleSide, emissive: 0x34535b, emissiveIntensity: 0.14 });
  const mouthMat = material(0x151f28, { roughness: 0.9, side: THREE.DoubleSide });
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.68, 30, 20), bodyMat);
  body.scale.set(1.35, 0.82, 0.82);
  group.add(body);

  const upperMouthShape = new THREE.Shape();
  upperMouthShape.moveTo(0.24, -0.02);
  upperMouthShape.lineTo(0.91, -0.02);
  upperMouthShape.lineTo(0.68, -0.36);
  upperMouthShape.lineTo(0.28, -0.24);
  upperMouthShape.closePath();
  const upperMouth = new THREE.Mesh(new THREE.ShapeGeometry(upperMouthShape), mouthMat);
  upperMouth.position.z = 0.16;
  group.add(upperMouth);

  const tailShape = new THREE.Shape();
  tailShape.moveTo(-0.62, 0);
  tailShape.lineTo(-1.34, 0.4);
  tailShape.lineTo(-1.2, 0);
  tailShape.lineTo(-1.34, -0.4);
  tailShape.closePath();
  const tail = new THREE.Mesh(new THREE.ShapeGeometry(tailShape), finMat);
  tail.position.z = -0.01;
  group.add(tail);

  const dorsal = new THREE.Mesh(new THREE.ConeGeometry(0.29, 0.76, 4), finMat);
  dorsal.position.set(-0.14, 0.7, 0);
  dorsal.rotation.z = -0.42;
  group.add(dorsal);
  for (const side of [-1, 1]) {
    const pectoral = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.68, 4), finMat);
    pectoral.position.set(-0.24, -0.12, side * 0.52);
    pectoral.rotation.set(side * 0.62, 0, 0.66);
    group.add(pectoral);
  }

  const toothMat = material(0x7d9291, { roughness: 0.76, emissive: 0x16292c, emissiveIntensity: 0.06 });
  for (let toothIndex = 0; toothIndex < 3; toothIndex += 1) {
    const tooth = new THREE.Mesh(new THREE.ConeGeometry(0.024, 0.095, 6), toothMat);
    tooth.position.set(0.47 + toothIndex * 0.14, -0.19, 0.19);
    tooth.rotation.z = Math.PI;
    group.add(tooth);
  }

  const lureCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.3, 0.47, 0),
    new THREE.Vector3(0.46, 0.96, 0.03),
    new THREE.Vector3(0.73, 1.12, 0.06),
  ]);
  group.add(new THREE.Mesh(new THREE.TubeGeometry(lureCurve, 14, 0.018, 5, false), material(0x849ca1, { emissive: 0x294f58, emissiveIntensity: 0.36 })));
  const lure = new THREE.Mesh(new THREE.SphereGeometry(0.09, 16, 12), new THREE.MeshBasicMaterial({ color: 0x98fff1 }));
  lure.position.set(0.73, 1.12, 0.06);
  group.add(lure);
  const lureLight = new THREE.PointLight(0x72e9dc, 0.75, 4.2, 2);
  lureLight.position.copy(lure.position);
  group.add(lureLight);
  group.userData.turnPhase = 2.2;
  group.userData.swimPhase = 0.8;
  return group;
}

function makeJellyfish(scale = 1) {
  const group = new THREE.Group();
  const bellMaterial = material(0x6c9db1, { transparent: true, opacity: 0.4, emissive: 0x2a708a, emissiveIntensity: 0.36, roughness: 0.42, metalness: 0, side: THREE.DoubleSide });
  bellMaterial.depthWrite = false;
  const bell = new THREE.Mesh(new THREE.SphereGeometry(0.48, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.55), bellMaterial);
  bell.scale.y = 0.72;
  group.add(bell);

  const tentacleMaterial = material(0x9bc8d0, { transparent: true, opacity: 0.42, emissive: 0x23515e, emissiveIntensity: 0.14, roughness: 0.66 });
  tentacleMaterial.depthWrite = false;
  for (let i = 0; i < 12; i += 1) {
    const angle = (i / 12) * Math.PI * 2;
    const x = Math.cos(angle) * 0.22;
    const z = Math.sin(angle) * 0.17;
    const length = 1.02 + ((i * 7) % 5) * 0.12;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(x, -0.18, z),
      new THREE.Vector3(x + Math.sin(i * 2.1) * 0.14, -length * 0.47, z + Math.cos(i * 1.4) * 0.1),
      new THREE.Vector3(x + Math.cos(i * 1.7) * 0.23, -length, z + Math.sin(i * 1.2) * 0.14),
    ]);
    group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 18, 0.012, 5, false), tentacleMaterial));
  }
  const bellLight = new THREE.PointLight(0x67d6d1, 0.24, 5.2, 2.1);
  bellLight.position.set(0, -0.08, 0.08);
  group.add(bellLight);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: getSoftGlowTexture(), color: 0x62c9ca, transparent: true, opacity: 0.19, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  glow.position.set(0, 0, -0.24);
  glow.scale.set(2.7, 2.7, 1);
  group.add(glow);
  group.scale.setScalar(scale);
  group.userData.pulsePhase = scale * 3.4;
  group.userData.baseScale = scale;
  group.userData.bellLight = bellLight;
  group.userData.glow = glow;
  return group;
}

function makeKelpStem(parent, x, z, height, phase, rand) {
  const plant = new THREE.Group();
  plant.position.set(x, 0, z);
  const points = [];
  for (let point = 0; point <= 10; point += 1) {
    const t = point / 10;
    points.push(new THREE.Vector3(
      Math.sin(t * 2.4 + phase) * (0.08 + t * 0.24),
      t * height,
      Math.cos(t * 2.1 + phase) * 0.09,
    ));
  }
  const stalkMaterial = material(0x526a56, { roughness: 0.76, emissive: 0x17271b, emissiveIntensity: 0.12 });
  const stalk = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 28, 0.052, 6, false), stalkMaterial);
  plant.add(stalk);

  const holdfast = new THREE.Mesh(new THREE.DodecahedronGeometry(0.22 + rand() * 0.08, 1), material(0x394541, { roughness: 0.96, metalness: 0.02 }));
  holdfast.position.set(0, -0.08, 0);
  holdfast.scale.set(1.45, 0.55, 1.12);
  plant.add(holdfast);

  const bladeColors = [0x587653, 0x647d51, 0x466b55, 0x75815a];
  const blades = [];
  const bladeCount = 5 + Math.floor(rand() * 3);
  for (let index = 0; index < bladeCount; index += 1) {
    const t = 0.18 + (index / bladeCount) * 0.73;
    const anchor = points[Math.round(t * 10)];
    const side = index % 2 ? 1 : -1;
    const bladeLength = 0.62 + rand() * 0.92;
    const bladeWidth = 0.2 + rand() * 0.16;
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.bezierCurveTo(side * bladeWidth * 0.22, bladeLength * 0.26, side * bladeWidth * 0.7, bladeLength * 0.5, side * bladeWidth * 0.48, bladeLength * 0.74);
    shape.quadraticCurveTo(side * bladeWidth * 0.2, bladeLength * 0.97, 0, bladeLength);
    shape.quadraticCurveTo(-side * bladeWidth * 0.35, bladeLength * 0.85, -side * bladeWidth * 0.36, bladeLength * 0.61);
    shape.bezierCurveTo(-side * bladeWidth * 0.46, bladeLength * 0.34, -side * bladeWidth * 0.18, bladeLength * 0.14, 0, 0);
    const pivot = new THREE.Group();
    pivot.position.set(anchor.x, anchor.y, anchor.z);
    pivot.rotation.z = side * (0.34 + rand() * 0.4);
    pivot.rotation.x = side * (0.12 + rand() * 0.2);
    const blade = new THREE.Mesh(
      new THREE.ShapeGeometry(shape, 10),
      material(bladeColors[Math.floor(rand() * bladeColors.length)], {
        side: THREE.DoubleSide,
        roughness: 0.82,
        emissive: 0x16271a,
        emissiveIntensity: 0.08,
      }),
    );
    blade.position.x = side * (0.035 + rand() * 0.06);
    blade.rotation.y = (rand() - 0.5) * 0.25;
    pivot.add(blade);
    plant.add(pivot);
    blades.push({ pivot, phase: phase + index * 0.83, amplitude: 0.035 + rand() * 0.055, base: pivot.rotation.z, baseX: pivot.rotation.x });
  }
  parent.add(plant);
  return { plant, blades };
}

function makeCameraTentacle({ side, band, phase, radius, reach = 1 }) {
  const longitudinal = 34;
  const radial = 8;
  const positions = new Float32Array((longitudinal + 1) * radial * 3);
  const indices = [];
  for (let row = 0; row < longitudinal; row += 1) {
    for (let column = 0; column < radial; column += 1) {
      const a = row * radial + column;
      const b = row * radial + ((column + 1) % radial);
      const c = (row + 1) * radial + column;
      const d = (row + 1) * radial + ((column + 1) % radial);
      indices.push(a, c, b, b, c, d);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  const skin = new THREE.MeshStandardMaterial({
    color: 0x263439,
    roughness: 0.9,
    metalness: 0,
    emissive: 0x080e11,
    emissiveIntensity: 0.12,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geometry, skin);
  mesh.frustumCulled = false;

  const p0 = new THREE.Vector3();
  const p1 = new THREE.Vector3();
  const p2 = new THREE.Vector3();
  const p3 = new THREE.Vector3();
  const center = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const binormal = new THREE.Vector3();
  const helper = new THREE.Vector3();
  const smoothParameter = (value) => {
    const t = clamp(value);
    return t * t * (3 - 2 * t);
  };

  function update(progress, time) {
    const curl = smoothParameter((progress - 0.12) / 0.52);
    const drift = Math.sin(time * 0.16 + phase) * 0.11;
    p0.set(side * 5.8, band * 3.65, -14.5);
    p1.set(side * (4.9 - curl * 0.35), band * (3.2 - curl * 0.28), -10.2);
    p2.set(side * (2.8 - curl * 1.48) + drift, band * (2.0 - curl * 0.52), -6.2 + curl * 1.25);
    p3.set(side * (0.88 - curl * 0.47), band * (0.95 - curl * 0.18) + drift, -3.15 + curl * 0.45);

    for (let row = 0; row <= longitudinal; row += 1) {
      const t = row / longitudinal;
      const inverse = 1 - t;
      const inverseSquared = inverse * inverse;
      const tSquared = t * t;
      center.set(
        inverseSquared * inverse * p0.x + 3 * inverseSquared * t * p1.x + 3 * inverse * tSquared * p2.x + tSquared * t * p3.x,
        inverseSquared * inverse * p0.y + 3 * inverseSquared * t * p1.y + 3 * inverse * tSquared * p2.y + tSquared * t * p3.y,
        inverseSquared * inverse * p0.z + 3 * inverseSquared * t * p1.z + 3 * inverse * tSquared * p2.z + tSquared * t * p3.z,
      );
      tangent.set(
        3 * inverseSquared * (p1.x - p0.x) + 6 * inverse * t * (p2.x - p1.x) + 3 * tSquared * (p3.x - p2.x),
        3 * inverseSquared * (p1.y - p0.y) + 6 * inverse * t * (p2.y - p1.y) + 3 * tSquared * (p3.y - p2.y),
        3 * inverseSquared * (p1.z - p0.z) + 6 * inverse * t * (p2.z - p1.z) + 3 * tSquared * (p3.z - p2.z),
      ).normalize();
      helper.set(0, Math.abs(tangent.y) > 0.86 ? 0 : 1, Math.abs(tangent.y) > 0.86 ? 1 : 0);
      normal.crossVectors(tangent, helper).normalize();
      binormal.crossVectors(tangent, normal).normalize();
      const taperedRadius = Math.max(0.012, radius * Math.pow(1 - t, 0.74));
      for (let column = 0; column < radial; column += 1) {
        const angle = (column / radial) * Math.PI * 2;
        const radialAmount = Math.cos(angle) * taperedRadius;
        const binormalAmount = Math.sin(angle) * taperedRadius * 0.76;
        const offset = (row * radial + column) * 3;
        positions[offset] = center.x + normal.x * radialAmount + binormal.x * binormalAmount;
        positions[offset + 1] = center.y + normal.y * radialAmount + binormal.y * binormalAmount;
        positions[offset + 2] = center.z + normal.z * radialAmount + binormal.z * binormalAmount;
      }
    }
    geometry.attributes.position.needsUpdate = true;
    geometry.computeVertexNormals();
    const arrive = smoothParameter((progress - 0.045) / 0.2);
    const vanish = 1 - smoothParameter((progress - 0.55) / 0.23);
    skin.opacity = arrive * vanish * (side < 0 ? 0.76 : 0.66) * reach;
  }

  update(0, 0);
  return { mesh, update };
}

function makeDistantSquidSilhouette(scale = 1) {
  const group = new THREE.Group();
  const ink = new THREE.MeshBasicMaterial({ color: 0x12202a, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false });
  const mantle = new THREE.Mesh(new THREE.SphereGeometry(0.58, 18, 14), ink);
  mantle.scale.set(0.62, 1.38, 0.58);
  mantle.rotation.x = 0.18;
  group.add(mantle);

  const finShape = new THREE.Shape();
  finShape.moveTo(-0.26, 0.62);
  finShape.quadraticCurveTo(-0.8, 0.97, -1.12, 0.53);
  finShape.quadraticCurveTo(-0.75, 0.35, -0.32, 0.08);
  finShape.lineTo(0.32, 0.08);
  finShape.quadraticCurveTo(0.75, 0.35, 1.12, 0.53);
  finShape.quadraticCurveTo(0.8, 0.97, 0.26, 0.62);
  finShape.closePath();
  const fins = new THREE.Mesh(new THREE.ShapeGeometry(finShape, 8), ink);
  fins.position.y = 0.1;
  fins.position.z = -0.03;
  group.add(fins);

  for (let index = 0; index < 6; index += 1) {
    const spread = (index - 2.5) * 0.12;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(spread * 0.2, -0.6, 0),
      new THREE.Vector3(spread, -1.15 - (index % 2) * 0.16, -0.05),
      new THREE.Vector3(spread * 1.65, -1.8 - (index % 3) * 0.12, -0.16),
    ]);
    group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 14, 0.032, 5, false), ink));
  }
  group.scale.setScalar(scale);
  group.userData.ink = ink;
  return group;
}

function createReceiverDisplayTexture() {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 320;
  canvas.height = 192;
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.fillStyle = "#081315";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = "#102326";
  context.fillRect(12, 12, 296, 168);

  context.strokeStyle = "rgba(115, 164, 157, 0.14)";
  context.lineWidth = 1;
  for (let x = 42; x < 306; x += 44) {
    context.beginPath();
    context.moveTo(x, 38);
    context.lineTo(x, 166);
    context.stroke();
  }
  for (let y = 44; y < 176; y += 34) {
    context.beginPath();
    context.moveTo(22, y);
    context.lineTo(300, y);
    context.stroke();
  }

  context.strokeStyle = "rgba(116, 157, 144, 0.34)";
  context.lineWidth = 1.25;
  context.beginPath();
  context.arc(165, 119, 43, Math.PI * 1.08, Math.PI * 1.95);
  context.stroke();
  context.beginPath();
  context.arc(165, 119, 76, Math.PI * 1.08, Math.PI * 1.95);
  context.stroke();

  context.strokeStyle = "#88b4a3";
  context.lineWidth = 2.2;
  context.beginPath();
  context.moveTo(61, 138);
  context.lineTo(101, 117);
  context.lineTo(146, 130);
  context.lineTo(198, 80);
  context.lineTo(255, 93);
  context.stroke();
  const aircraft = [[61, 138], [101, 117], [146, 130], [198, 80], [255, 93]];
  aircraft.forEach(([x, y], index) => {
    context.fillStyle = index === aircraft.length - 1 ? "#c6a475" : "#a8c8bb";
    context.beginPath();
    context.arc(x, y, index === aircraft.length - 1 ? 4 : 2.7, 0, Math.PI * 2);
    context.fill();
  });

  context.font = "600 11px monospace";
  context.fillStyle = "#b9d0c7";
  context.fillText("1090 MHz", 20, 29);
  context.fillStyle = "rgba(185, 208, 199, 0.66)";
  context.fillText("LIVE  /  05 TRACKS", 198, 29);
  context.fillStyle = "rgba(185, 208, 199, 0.48)";
  context.fillText("ADS-B RECEIVER", 20, 174);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 2;
  return texture;
}

function createFlightArtifact() {
  const group = new THREE.Group();
  const casingMat = material(0x354548, { roughness: 0.62, metalness: 0.2, emissive: 0x111e1e, emissiveIntensity: 0.16 });
  const edgeMat = material(0x536565, { roughness: 0.48, metalness: 0.42, emissive: 0x071012, emissiveIntensity: 0.04 });
  const insetMat = material(0x091517, { roughness: 0.44, metalness: 0.16 });
  const fastenerMat = material(0x82918b, { roughness: 0.4, metalness: 0.55 });
  const casing = new THREE.Mesh(new RoundedBoxGeometry(1.56, 1.08, 0.64, 5, 0.12), casingMat);
  group.add(casing);

  // A recessed front panel and restrained live map make the form read as a
  // compact receiver instead of a floating buoy or generic beacon.
  const bezel = new THREE.Mesh(new RoundedBoxGeometry(1.02, 0.6, 0.075, 4, 0.055), edgeMat);
  bezel.position.set(-0.11, 0.13, 0.345);
  group.add(bezel);
  const display = new THREE.Mesh(new RoundedBoxGeometry(0.91, 0.49, 0.016, 4, 0.035), material(0xffffff, {
    map: createReceiverDisplayTexture(),
    roughness: 0.56,
    metalness: 0.01,
    emissive: 0x31574e,
    emissiveIntensity: 0.42,
  }));
  display.position.set(-0.11, 0.13, 0.391);
  group.add(display);

  // Three rotary controls are inset into the narrow right-hand control strip.
  const knobBase = material(0x101e21, { roughness: 0.72, metalness: 0.12 });
  const knobTop = material(0x71827e, { roughness: 0.52, metalness: 0.32 });
  for (const y of [0.27, 0.015, -0.24]) {
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.105, 0.09, 16), knobBase);
    shaft.rotation.x = Math.PI / 2;
    shaft.position.set(0.57, y, 0.355);
    group.add(shaft);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.032, 18), knobTop);
    cap.rotation.x = Math.PI / 2;
    cap.position.set(0.57, y, 0.412);
    group.add(cap);
    const indexMark = new THREE.Mesh(new RoundedBoxGeometry(0.014, 0.041, 0.006, 2, 0.003), insetMat);
    indexMark.position.set(0.57, y + 0.014, 0.432);
    group.add(indexMark);
  }

  // Small screws and top vents keep the casing mechanical without adding a
  // field of decorative greebles.
  for (const [x, y] of [[-0.69, 0.44], [0.69, 0.44], [-0.69, -0.44], [0.69, -0.44]]) {
    const screw = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.012, 12), fastenerMat);
    screw.rotation.x = Math.PI / 2;
    screw.position.set(x, y, 0.328);
    group.add(screw);
  }
  const ventMat = material(0x101a1c, { roughness: 0.86, metalness: 0.08 });
  for (let index = 0; index < 4; index += 1) {
    const vent = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.012, 0.018), ventMat);
    vent.position.set(-0.22 + index * 0.15, 0.546, -0.09);
    group.add(vent);
  }

  // A single whip antenna, ferrule, and rear SMA leads identify the RF device.
  const mount = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.12, 18), edgeMat);
  mount.position.set(-0.51, 0.59, -0.12);
  group.add(mount);
  const ferrule = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.07, 0.1, 14), fastenerMat);
  ferrule.position.set(-0.51, 0.69, -0.12);
  group.add(ferrule);
  const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.022, 0.9, 10), material(0x8c9b96, { roughness: 0.48, metalness: 0.45 }));
  antenna.position.set(-0.51, 1.18, -0.12);
  group.add(antenna);
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 8), fastenerMat);
  tip.position.set(-0.51, 1.63, -0.12);
  group.add(tip);

  for (const x of [-0.37, 0.36]) {
    const connector = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.14, 12), fastenerMat);
    connector.rotation.x = -Math.PI / 2;
    connector.position.set(x, -0.28, -0.37);
    group.add(connector);
    const insulator = new THREE.Mesh(new THREE.CylinderGeometry(0.039, 0.039, 0.04, 10), insetMat);
    insulator.rotation.x = -Math.PI / 2;
    insulator.position.set(x, -0.28, -0.46);
    group.add(insulator);
  }

  // The flight track is a thin, quiet spatial path around the receiver rather
  // than a thick luminous ring that competes with the instrument.
  const routePoints = [
    new THREE.Vector3(-1.52, -0.36, 0.58),
    new THREE.Vector3(-1.72, 0.34, 0.12),
    new THREE.Vector3(-1.13, 0.9, -0.46),
    new THREE.Vector3(-0.28, 1.3, -0.58),
    new THREE.Vector3(0.54, 1.08, -0.72),
    new THREE.Vector3(1.35, 0.68, -0.4),
    new THREE.Vector3(1.62, 0.02, 0.16),
    new THREE.Vector3(1.18, -0.42, 0.6),
  ];
  const routeMat = material(0x84aaa1, { emissive: 0x17322f, emissiveIntensity: 0.08, roughness: 0.74, metalness: 0.015 });
  group.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(routePoints), 72, 0.01, 5, false), routeMat));
  for (const [index, point] of [routePoints[1], routePoints[3], routePoints[5], routePoints[7]].entries()) {
    const beaconColor = index === 2 ? 0xb99c69 : 0x88aea3;
    const marker = new THREE.Mesh(new THREE.IcosahedronGeometry(index === 2 ? 0.047 : 0.031, 1), material(beaconColor, { emissive: beaconColor, emissiveIntensity: 0.1, roughness: 0.66, metalness: 0.06 }));
    marker.position.copy(point);
    group.add(marker);
  }
  group.scale.setScalar(0.78);
  return group;
}

function createAuxeticArtifact(reduced = false) {
  const group = new THREE.Group();
  const strut = material(0x9eaaa4, { emissive: 0x405b55, emissiveIntensity: 0.2, metalness: 0.015, roughness: 0.84 });
  const nodeMat = material(0xb8c2b9, { emissive: 0x46584f, emissiveIntensity: 0.16, roughness: 0.82 });
  const cellsX = reduced ? 3 : 4;
  const cellsY = reduced ? 3 : 4;
  const cellW = 0.72;
  const cellH = 0.64;
  const segments = [];
  const nodePositions = new Map();
  const rememberNode = (point) => nodePositions.set(`${point.x.toFixed(2)}:${point.y.toFixed(2)}:${point.z.toFixed(2)}`, point);
  const addSegment = (a, b, radius = 0.024) => segments.push({ a, b, radius });
  const pointsForCell = (cx, cy) => [
    [-cellW * 0.5, -cellH * 0.5],
    [-cellW * 0.19, 0],
    [-cellW * 0.5, cellH * 0.5],
    [cellW * 0.5, cellH * 0.5],
    [cellW * 0.19, 0],
    [cellW * 0.5, -cellH * 0.5],
  ].map(([x, y]) => new THREE.Vector3(cx + x, cy + y, 0));

  for (let row = 0; row < cellsY; row += 1) {
    for (let col = 0; col < cellsX; col += 1) {
      const cx = (col - (cellsX - 1) / 2) * cellW;
      const cy = (row - (cellsY - 1) / 2) * cellH;
      const polygon = pointsForCell(cx, cy);
      for (let edge = 0; edge < polygon.length; edge += 1) {
        const a = polygon[edge];
        const b = polygon[(edge + 1) % polygon.length];
        addSegment(a, b);
        rememberNode(a);
      }
    }
  }

  // Offset a second, shallower layer so the specimen reads as a printed 3D lattice.
  for (let row = 0; row < 3; row += 1) {
    for (let col = 0; col < 3; col += 1) {
      const x = (col - 1) * 0.72;
      const y = (row - 1) * 0.64;
      const z = -0.34;
      const points = [
        new THREE.Vector3(x - 0.26, y - 0.23, z), new THREE.Vector3(x - 0.1, y, z),
        new THREE.Vector3(x - 0.26, y + 0.23, z), new THREE.Vector3(x + 0.26, y - 0.23, z),
        new THREE.Vector3(x + 0.1, y, z), new THREE.Vector3(x + 0.26, y + 0.23, z),
      ];
      addSegment(points[0], points[1], 0.016);
      addSegment(points[1], points[2], 0.016);
      addSegment(points[3], points[4], 0.016);
      addSegment(points[4], points[5], 0.016);
      points.forEach(rememberNode);
    }
  }

  // Rounded joint spheres meet slightly inset, round-section struts so the
  // repeated re-entrant cells read as one printed polymer specimen.
  const barGeometry = new THREE.CylinderGeometry(1, 1, 1, 10, 1);
  const bars = new THREE.InstancedMesh(barGeometry, strut, segments.length);
  const transform = new THREE.Object3D();
  segments.forEach(({ a, b, radius }, index) => {
    const start = a.isVector3 ? a : vec(a);
    const end = b.isVector3 ? b : vec(b);
    const delta = new THREE.Vector3().subVectors(end, start);
    transform.position.copy(start).add(end).multiplyScalar(0.5);
    transform.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.clone().normalize());
    transform.scale.set(radius, delta.length(), radius);
    transform.updateMatrix();
    bars.setMatrixAt(index, transform.matrix);
  });
  bars.instanceMatrix.needsUpdate = true;
  group.add(bars);

  const nodeGeometry = new THREE.SphereGeometry(1, 10, 8);
  const nodes = new THREE.InstancedMesh(nodeGeometry, nodeMat, nodePositions.size);
  [...nodePositions.values()].forEach((point, index) => {
    transform.position.copy(point);
    transform.quaternion.identity();
    transform.scale.setScalar(0.035);
    transform.updateMatrix();
    nodes.setMatrixAt(index, transform.matrix);
  });
  nodes.instanceMatrix.needsUpdate = true;
  group.add(nodes);

  group.scale.setScalar(0.88);
  return group;
}

function createSentimentArtifact() {
  const group = new THREE.Group();
  const nodes = [
    [-1.15, 0.62, 0.2], [-0.78, 0.02, -0.4], [-0.62, -0.72, 0.3],
    [-0.1, 0.9, -0.4], [0.12, 0.22, 0.35], [0.2, -0.55, -0.4],
    [0.86, 0.66, 0.2], [1.02, -0.12, -0.35], [0.66, -0.82, 0.3],
  ];
  const edges = [[0, 1], [0, 3], [1, 2], [1, 3], [1, 4], [2, 4], [2, 5], [3, 4], [3, 6], [4, 5], [4, 6], [4, 7], [5, 7], [5, 8], [6, 7], [7, 8]];
  const linkMats = [
    material(0x627d80, { emissive: 0x14272a, emissiveIntensity: 0.075, roughness: 0.84, metalness: 0.015 }),
    material(0x9a8057, { emissive: 0x392d18, emissiveIntensity: 0.065, roughness: 0.82, metalness: 0.035 }),
  ];
  for (const [index, [from, to]] of edges.entries()) {
    const a = vec(nodes[from]);
    const b = vec(nodes[to]);
    const curve = new THREE.QuadraticBezierCurve3(a, new THREE.Vector3((a.x + b.x) * 0.5, (a.y + b.y) * 0.5 + 0.1 * (index % 2 ? 1 : -1), (a.z + b.z) * 0.5 + 0.18), b);
    group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 14, 0.01, 6, false), linkMats[index % 2]));
  }
  nodes.forEach((position, index) => {
    const node = new THREE.Mesh(
      index === 4 ? new THREE.IcosahedronGeometry(0.16, 1) : new THREE.SphereGeometry(0.092, 16, 12),
      material(index === 4 ? 0xb59b70 : 0x91aaab, {
        emissive: index === 4 ? 0x392e1e : 0x15292b,
        emissiveIntensity: 0.09,
        roughness: 0.78,
        metalness: index === 4 ? 0.08 : 0.015,
      }),
    );
    node.position.set(...position);
    group.add(node);
    const halo = new THREE.Mesh(new THREE.TorusGeometry(index === 4 ? 0.24 : 0.13, 0.006, 3, 24), material(0x719092, { emissive: 0x172e30, emissiveIntensity: 0.035, transparent: true, opacity: 0.16, roughness: 0.86 }));
    halo.position.set(position[0], position[1], position[2]);
    group.add(halo);
  });
  return group;
}

function buildGround(scene, reduced = false) {
  const group = new THREE.Group();
  // Keep the floor in front of the deep camera path; centered behind it, the
  // wide plane technically existed but read as an empty water column.
  group.position.set(0, -53.5, -60);
  scene.add(group);
  const geometry = new THREE.PlaneGeometry(118, 76, 42, 30);
  const positions = geometry.attributes.position;
  for (let i = 0; i < positions.count; i += 1) {
    const x = positions.getX(i);
    const z = positions.getY(i);
    const ridge = Math.sin(x * 0.085 + z * 0.04) * 0.36 + Math.sin(z * 0.14 - x * 0.023) * 0.21;
    positions.setZ(i, ridge);
  }
  geometry.computeVertexNormals();
  const ground = new THREE.Mesh(geometry, material(0x364d52, { roughness: 0.96, side: THREE.DoubleSide, emissive: 0x213f43, emissiveIntensity: 0.7 }));
  ground.rotation.x = -Math.PI / 2;
  group.add(ground);

  const rand = seeded(8216);
  const sedimentMat = material(0x465a5e, { roughness: 0.97, emissive: 0x1b3034, emissiveIntensity: 0.4 });
  for (let i = 0; i < (reduced ? 14 : 23); i += 1) {
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.34 + rand() * 0.85, 0), sedimentMat);
    rock.position.set((rand() - 0.5) * 42, 0.4 + rand() * 0.32, 12 - rand() * 23);
    rock.scale.y = 0.24 + rand() * 0.4;
    rock.rotation.set(rand(), rand(), rand());
    group.add(rock);
  }

  const seaPenMat = material(0x4f828a, { emissive: 0x24515a, emissiveIntensity: 0.5, roughness: 0.72 });
  const seaPenAccent = material(0x91c7c7, { emissive: 0x4b8489, emissiveIntensity: 0.72 });
  for (let plant = 0; plant < (reduced ? 3 : 5); plant += 1) {
    const x = (rand() - 0.5) * 36;
    const z = 10 - rand() * 18;
    const height = 2.2 + rand() * 2.1;
    addBar(group, [x, 0.25, z], [x + (rand() - 0.5) * 0.25, 0.25 + height, z], 0.026, seaPenMat, 6);
    for (let branch = 0; branch < 4; branch += 1) {
      const y = 0.25 + (branch + 1) * (height / 5);
      const side = branch % 2 ? -1 : 1;
      addBar(group, [x, y, z], [x + side * 0.22, y + 0.09, z], 0.013, seaPenAccent, 5);
    }
  }

  const cucumber = new THREE.Group();
  const cucumberBodyMat = material(0x648487, { roughness: 0.86, emissive: 0x1d4145, emissiveIntensity: 0.42 });
  const papillaMat = material(0x92abad, { roughness: 0.76, emissive: 0x326267, emissiveIntensity: 0.5 });
  const cucumberBody = new THREE.Mesh(new THREE.SphereGeometry(0.42, 18, 12), cucumberBodyMat);
  cucumberBody.scale.set(1.75, 0.52, 0.62);
  cucumberBody.position.y = 0.45;
  cucumber.add(cucumberBody);
  for (let node = 0; node < 9; node += 1) {
    const x = (node - 4) * 0.145;
    const papilla = new THREE.Mesh(new THREE.SphereGeometry(0.075, 7, 5), papillaMat);
    papilla.position.set(x, 0.45 + Math.sin((node / 8) * Math.PI) * 0.13, 0);
    cucumber.add(papilla);
  }
  cucumber.position.set(1.25, 0.05, -7);
  group.add(cucumber);
  return group;
}

function makeDepthBackdrop(canvas) {
  canvas?.classList.add("scene-fallback");
  document.documentElement.classList.add("scene-fallback-active");
}

function createStaticSceneController() {
  return { setArtifactFocus() {}, setArtifactPointer() {}, setSurfaceTime() {}, dispose() {} };
}

export function createOceanScene(canvas, { onChapterChange } = {}) {
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  if (!canvas || reducedMotion.matches) {
    makeDepthBackdrop(canvas);
    return createStaticSceneController();
  }

  const coarsePointer = window.matchMedia("(hover: none), (pointer: coarse)").matches;
  const mobile = window.innerWidth < 760 || coarsePointer;
  const basePixelRatio = Math.min(window.devicePixelRatio || 1, mobile ? 1 : 1.35);
  const quality = {
    pixelRatio: basePixelRatio,
    basePixelRatio,
    minPixelRatio: mobile ? 0.7 : 0.9,
    particleCount: mobile ? 460 : 1160,
  };

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: !mobile, powerPreference: "low-power", depth: true, stencil: false });
  } catch {
    makeDepthBackdrop(canvas);
    return createStaticSceneController();
  }
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(quality.pixelRatio);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x06151d, 0.018);
  const camera = new THREE.PerspectiveCamera(52, 1, 0.1, 230);
  let surfaceDayTarget = 5 / 6;
  let surfaceDayCurrent = surfaceDayTarget;
  let lastSceneUpdateAt = 0;
  const dawnLightColor = new THREE.Color(0xffa675);
  const middayLightColor = new THREE.Color(0xe5f1f5);
  const dawnAmbientColor = new THREE.Color(0x9a8279);
  const middayAmbientColor = new THREE.Color(0x91bac2);
  const surfaceSunDirection = new THREE.Vector3();
  const getSurfaceSunDirection = (phase, target = new THREE.Vector3()) => {
    const azimuth = mix(-0.42, 0.42, phase);
    const daylight = Math.sin(Math.PI * phase);
    const elevation = 0.08 + daylight * 0.5;
    return target.set(
      Math.sin(azimuth) * Math.cos(elevation),
      Math.sin(elevation),
      -Math.cos(azimuth) * Math.cos(elevation),
    ).normalize();
  };
  const skyRadianceGlsl = `
    const float PI = 3.14159265;
    float skyHash21(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }
    float skyNoise(vec2 p) {
      vec2 cell = floor(p);
      vec2 local = fract(p);
      local = local * local * (3.0 - 2.0 * local);
      return mix(
        mix(skyHash21(cell), skyHash21(cell + vec2(1.0, 0.0)), local.x),
        mix(skyHash21(cell + vec2(0.0, 1.0)), skyHash21(cell + vec2(1.0, 1.0)), local.x),
        local.y
      );
    }
    vec3 surfaceSunDirection(float dayPhase) {
      float phase = clamp(dayPhase, 0.0, 1.0);
      float azimuth = mix(-0.42, 0.42, phase);
      float daylight = sin(PI * phase);
      float elevation = 0.08 + daylight * 0.5;
      return normalize(vec3(sin(azimuth) * cos(elevation), sin(elevation), -cos(azimuth) * cos(elevation)));
    }
    float surfaceDaylight(float dayPhase) {
      float sunHeight = sin(PI * clamp(dayPhase, 0.0, 1.0));
      return smoothstep(0.0, 0.82, sunHeight);
    }
    vec3 sampleSkyRadiance(vec3 direction, float time, float dayPhase) {
      direction = normalize(direction);
      float height = clamp(direction.y, -1.0, 1.0);
      float daylight = surfaceDaylight(dayPhase);
      float twilight = pow(max(0.0, 1.0 - daylight), 1.15);
      vec3 horizon = mix(vec3(0.15, 0.3, 0.37), vec3(0.4, 0.22, 0.17), twilight);
      vec3 zenith = mix(vec3(0.025, 0.076, 0.12), vec3(0.08, 0.065, 0.094), twilight);
      vec3 sky = mix(horizon, zenith, pow(max(height, 0.0), 0.62));
      vec3 deepHorizon = mix(vec3(0.012, 0.045, 0.058), vec3(0.035, 0.034, 0.048), twilight);
      vec3 belowHorizon = mix(horizon, deepHorizon, smoothstep(0.0, 1.0, -height));
      sky = mix(belowHorizon, sky, smoothstep(-0.035, 0.035, height));
      sky += mix(vec3(0.19, 0.19, 0.16), vec3(0.38, 0.22, 0.16), twilight) * exp(-abs(height) * 20.0) * 0.17;

      vec2 cloudUv = vec2(atan(direction.z, direction.x) * 7.2 + time * 0.018, height * 20.0);
      float cloudWarp = skyNoise(cloudUv * 0.58 + vec2(2.3, -time * 0.004)) - 0.5;
      vec2 warpedCloudUv = cloudUv + vec2(cloudWarp * 0.58, cloudWarp * 0.24);
      float cloudBase = skyNoise(warpedCloudUv * vec2(0.82, 1.0));
      float cloudDetail = skyNoise(warpedCloudUv * vec2(2.1, 1.6) + vec2(4.1, 8.7));
      float cloudNoise = cloudBase * 0.72 + cloudDetail * 0.28;
      float cloudBand = smoothstep(0.48, 0.7, cloudNoise)
        * smoothstep(0.035, 0.14, height)
        * (1.0 - smoothstep(0.42, 0.76, height));
      float cloudUnderside = smoothstep(0.44, 0.53, cloudNoise) * (1.0 - smoothstep(0.57, 0.7, cloudNoise));
      vec3 cloudLight = mix(vec3(0.44, 0.55, 0.59), vec3(0.6, 0.39, 0.32), twilight);
      sky = mix(sky, cloudLight, cloudBand * 0.28);
      sky -= vec3(0.055, 0.06, 0.052) * cloudUnderside * cloudBand * 0.34;

      vec3 sunDirection = surfaceSunDirection(dayPhase);
      float sunAlignment = max(dot(direction, sunDirection), 0.0);
      vec3 sunColor = mix(vec3(0.82, 0.53, 0.37), vec3(0.92, 0.94, 0.9), 1.0 - twilight);
      float sunHalo = pow(sunAlignment, mix(290.0, 170.0, twilight)) * mix(0.055, 0.1, twilight);
      float sunEdge = mix(0.99992, 0.99972, twilight);
      float sunDisk = smoothstep(sunEdge, min(0.99998, sunEdge + 0.00006), sunAlignment) * mix(0.32, 0.46, twilight);
      sky += sunColor * sunHalo + sunColor * sunDisk;
      return sky;
    }
  `;
  const skyUniforms = { uTime: { value: 0 }, uAlpha: { value: 1 }, uDayPhase: { value: surfaceDayCurrent } };
  const surfaceSky = new THREE.Mesh(
    new THREE.SphereGeometry(180, 40, 24, 0, Math.PI * 2, 0, Math.PI),
    new THREE.ShaderMaterial({
      uniforms: skyUniforms,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      vertexShader: `
        varying vec3 vDirection;
        void main() {
          vDirection = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uAlpha;
        uniform float uDayPhase;
        varying vec3 vDirection;
        ${skyRadianceGlsl}
        void main() {
          vec3 sky = sampleSkyRadiance(vDirection, uTime, uDayPhase);
          gl_FragColor = vec4(sky, uAlpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    }),
  );
  surfaceSky.renderOrder = -2;
  scene.add(surfaceSky);
  const oceanAmbient = new THREE.HemisphereLight(0x91bac2, 0x061116, 1.02);
  scene.add(oceanAmbient);
  const surfaceLight = new THREE.DirectionalLight(0xd7d2bd, 2.05);
  surfaceLight.position.copy(getSurfaceSunDirection(surfaceDayCurrent, surfaceSunDirection).multiplyScalar(10));
  scene.add(surfaceLight.target);
  scene.add(surfaceLight);
  const floorFill = new THREE.PointLight(0x4b8b91, 1.5, 34, 2);
  floorFill.position.set(0, -51, -60);
  scene.add(floorFill);
  const diverLightTarget = new THREE.Object3D();
  const flashlightWorldTarget = new THREE.Vector3();
  diverLightTarget.position.set(0, 0, -12);
  const diverLight = new THREE.SpotLight(0xd9f2ee, 0, 20, Math.PI / 5.8, 0.78, 2);
  diverLight.position.set(0, 0, 0);
  diverLight.target = diverLightTarget;
  camera.add(diverLight);
  camera.add(diverLightTarget);
  const waterUniforms = {
    uTime: { value: 0 },
    uDepth: { value: 0 },
    uSurfaceAlpha: { value: 1 },
    uDayPhase: { value: surfaceDayCurrent },
    uWaterDetail: { value: createWaterDetailTexture() },
  };
  const surfaceWaves = [
    { direction: [0.94, 0.34], k: 0.092, amplitude: 0.64, speed: 0.37, horizontalRatio: 0.34, phase: 0.73 },
    { direction: [0.71, 0.7], k: 0.137, amplitude: 0.2, speed: -0.29, horizontalRatio: 0.47, phase: 2.31 },
    { direction: [-0.38, 0.92], k: 0.063, amplitude: 0.06, speed: 0.23, horizontalRatio: 0.22, phase: 4.17 },
    { direction: [-0.78, 0.63], k: 0.213, amplitude: 0.05, speed: -0.51, horizontalRatio: 0.54, phase: 1.46 },
    { direction: [0.29, -0.96], k: 0.291, amplitude: 0.03, speed: 0.63, horizontalRatio: 0.42, phase: 5.12 },
    { direction: [-0.91, -0.41], k: 0.417, amplitude: 0.018, speed: -0.77, horizontalRatio: 0.31, phase: 3.37 },
    { direction: [0.96, -0.27], k: 0.537, amplitude: 0.02, speed: 0.89, horizontalRatio: 0.24, phase: 0.19 },
    { direction: [0.82, 0.57], k: 0.326, amplitude: 0.042, speed: -0.33, horizontalRatio: 0.28, phase: 2.86 },
    { direction: [-0.72, 0.69], k: 0.68, amplitude: 0.01, speed: 0.58, horizontalRatio: 0.3, phase: 1.11 },
    { direction: [0.47, -0.88], k: 0.81, amplitude: 0.009, speed: -0.67, horizontalRatio: 0.25, phase: 5.32 },
  ];
  const surfaceWaveVertex = surfaceWaves.map((wave, index) => {
    const [directionX, directionY] = wave.direction;
    return `
        vec2 waveDir${index} = normalize(vec2(${directionX}, ${directionY}));
        float wavePhase${index} = dot(basePosition, waveDir${index}) * ${wave.k} + uTime * ${wave.speed} + ${wave.phase};
        float waveSin${index} = sin(wavePhase${index});
        float waveCos${index} = cos(wavePhase${index});
        float waveHorizontalSlope${index} = ${wave.amplitude * wave.horizontalRatio * wave.k} * waveSin${index};
        float waveVerticalSlope${index} = ${wave.amplitude * wave.k} * waveCos${index};
        displaced += waveDir${index} * (${wave.amplitude * wave.horizontalRatio}) * waveCos${index};
        height += ${wave.amplitude} * waveSin${index};
        tangentX.x -= waveHorizontalSlope${index} * waveDir${index}.x * waveDir${index}.x;
        tangentX.y -= waveHorizontalSlope${index} * waveDir${index}.x * waveDir${index}.y;
        tangentY.x -= waveHorizontalSlope${index} * waveDir${index}.x * waveDir${index}.y;
        tangentY.y -= waveHorizontalSlope${index} * waveDir${index}.y * waveDir${index}.y;
        tangentX.z += waveVerticalSlope${index} * waveDir${index}.x;
        tangentY.z += waveVerticalSlope${index} * waveDir${index}.y;
    `;
  }).join("\n");
  const waterMaterial = new THREE.ShaderMaterial({
    uniforms: waterUniforms,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.94,
    depthWrite: false,
    vertexShader: `
      uniform float uTime;
      varying vec3 vWorld;
      varying float vWave;
      varying vec3 vNormal;
      void main() {
        vec3 p = position;
        vec2 basePosition = position.xy;
        vec2 displaced = basePosition;
        float height = position.z;
        vec3 tangentX = vec3(1.0, 0.0, 0.0);
        vec3 tangentY = vec3(0.0, 1.0, 0.0);
        ${surfaceWaveVertex}
        p.xy = displaced;
        p.z = height;
        vWave = height - position.z;
        vNormal = normalize(mat3(modelMatrix) * normalize(cross(tangentX, tangentY)));
        vec4 world = modelMatrix * vec4(p, 1.0);
        vWorld = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uDepth;
      uniform float uSurfaceAlpha;
      uniform float uDayPhase;
      uniform sampler2D uWaterDetail;
      varying vec3 vWorld;
      varying float vWave;
      varying vec3 vNormal;
      ${skyRadianceGlsl}
      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }
      float valueNoise(vec2 p) {
        vec2 cell = floor(p);
        vec2 local = fract(p);
        local = local * local * (3.0 - 2.0 * local);
        return mix(
          mix(hash21(cell), hash21(cell + vec2(1.0, 0.0)), local.x),
          mix(hash21(cell + vec2(0.0, 1.0)), hash21(cell + vec2(1.0, 1.0)), local.x),
          local.y
        );
      }
      void main() {
        float depth = clamp(uDepth, 0.0, 1.0);
        float daylight = surfaceDaylight(uDayPhase);
        float twilight = pow(max(0.0, 1.0 - daylight), 1.15);
        vec3 surface = mix(vec3(0.026, 0.069, 0.094), vec3(0.091, 0.064, 0.071), twilight);
        vec3 shelf = mix(vec3(0.038, 0.106, 0.14), vec3(0.11, 0.08, 0.087), twilight);
        vec3 twilightWater = vec3(0.016, 0.063, 0.091);
        vec3 midnight = vec3(0.006, 0.023, 0.038);
        vec3 abyss = vec3(0.018, 0.045, 0.053);
        vec3 base = mix(surface, shelf, smoothstep(0.0, 0.19, depth));
        base = mix(base, twilightWater, smoothstep(0.2, 0.52, depth));
        base = mix(base, midnight, smoothstep(0.48, 0.78, depth));
        base = mix(base, abyss, smoothstep(0.82, 1.0, depth) * 0.58);
        vec3 viewDirection = normalize(cameraPosition - vWorld);
        float surfaceGlint = 1.0 - smoothstep(0.04, 0.4, depth);
        vec2 windAxis = normalize(vec2(0.94, 0.34));
        vec2 crossAxis = vec2(-windAxis.y, windAxis.x);
        vec2 waterFlow = vec2(dot(vWorld.xz, windAxis), dot(vWorld.xz, crossAxis));
        vec2 broadUv = waterFlow * vec2(0.09, 0.16) + vec2(uTime * 0.014, -uTime * 0.02);
        vec2 fineUv = waterFlow * vec2(0.21, 0.39) + vec2(-uTime * 0.027, uTime * 0.034);
        float broadReflection = valueNoise(broadUv);
        float brokenReflection = valueNoise(fineUv);
        // Two independent, tileable normal scales replace three coherent
        // micro-sines that formed visibly repeated ripples in the hero view.
        vec2 waterUvA = vWorld.xz * vec2(0.061, 0.047) + vec2(uTime * 0.006, -uTime * 0.008);
        vec2 waterUvB = mat2(0.79, -0.61, 0.61, 0.79) * (vWorld.xz * 0.115) + vec2(-uTime * 0.011, uTime * 0.007);
        vec3 normalA = texture2D(uWaterDetail, waterUvA).rgb * 2.0 - 1.0;
        vec3 normalB = texture2D(uWaterDetail, waterUvB).rgb * 2.0 - 1.0;
        vec2 fineSlope = normalA.rb * 0.19 + normalB.rb * 0.085;
        // Stretched noise breaks highlight silhouettes into irregular glints,
        // while the detail normals provide the smaller cross-wave texture.
        float reflectionBreakup = valueNoise(vec2(
          waterFlow.x * 0.075 + uTime * 0.006,
          waterFlow.y * 0.27 - uTime * 0.013
        ));
        float fineLuma = texture2D(uWaterDetail, waterUvB).g;
        vec3 detailNormal = normalize(vNormal + vec3(-fineSlope.x, 0.0, -fineSlope.y));
        float facing = clamp(abs(dot(detailNormal, viewDirection)), 0.0, 1.0);
        float fresnel = 0.02 + 0.98 * pow(1.0 - facing, 5.0);
        vec3 reflectedDirection = normalize(reflect(-viewDirection, detailNormal));
        vec3 reflectedSky = sampleSkyRadiance(reflectedDirection, uTime, uDayPhase);
        float crest = smoothstep(0.02, 0.5, vWave + (broadReflection - 0.5) * 0.34);
        float glintVariation = reflectionBreakup * 0.47 + brokenReflection * 0.27 + fineLuma * 0.26;
        float glintMask = mix(0.08, 0.88, smoothstep(0.18, 0.82, glintVariation));
        vec3 lightDirection = surfaceSunDirection(uDayPhase);
        vec3 halfVector = normalize(lightDirection + viewDirection);
        float specular = pow(max(dot(detailNormal, halfVector), 0.0), 42.0) * glintMask;
        float trough = 1.0 - smoothstep(-0.36, 0.1, vWave);
        float broadLight = (broadReflection - 0.48) * 0.12 + (vWave * 0.1);
        vec3 color = base + vec3(broadLight * 0.58, broadLight, broadLight * 1.05) * (1.0 - depth * 0.72);
        color *= 1.0 - trough * 0.3;
        color = mix(color, reflectedSky, (0.075 + fresnel * 0.68) * surfaceGlint);
        vec3 sunTint = mix(vec3(1.0, 0.61, 0.42), vec3(0.78, 0.89, 0.96), 1.0 - twilight);
        color += sunTint * specular * surfaceGlint * 0.78;
        color += mix(vec3(0.23, 0.16, 0.15), vec3(0.19, 0.27, 0.25), 1.0 - twilight) * glintMask * crest * surfaceGlint * 0.42;
        color += vec3(0.045, 0.09, 0.095) * fresnel * surfaceGlint;
        float farWater = 1.0 - smoothstep(-108.0, -14.0, vWorld.z);
        color = mix(color, vec3(0.012, 0.034, 0.049), farWater * 0.42 * surfaceGlint);
        if (!gl_FrontFacing) color *= 0.48;
        gl_FragColor = vec4(color, 0.91 * uSurfaceAlpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const water = new THREE.Mesh(new THREE.PlaneGeometry(240, 240, 128, 128), waterMaterial);
  water.rotation.x = -Math.PI / 2;
  water.position.set(0, 0, 0);
  scene.add(water);

  const rand = seeded(31026);
  const particlePositions = new Float32Array(quality.particleCount * 3);
  for (let i = 0; i < quality.particleCount; i += 1) {
    particlePositions[i * 3] = (rand() - 0.5) * 48;
    particlePositions[i * 3 + 1] = -0.4 - rand() * 49;
    particlePositions[i * 3 + 2] = 8 - rand() * 76;
  }
  const particleGeometry = new THREE.BufferGeometry();
  particleGeometry.setAttribute("position", new THREE.BufferAttribute(particlePositions, 3));
  const flashlightUniforms = {
    uFlashPosition: { value: new THREE.Vector3() },
    uFlashDirection: { value: new THREE.Vector3(0, 0, -1) },
    uFlashStrength: { value: 0 },
  };
  const particleMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uTime: waterUniforms.uTime,
      uDepth: waterUniforms.uDepth,
      ...flashlightUniforms,
    },
    transparent: true,
    depthWrite: false,
    vertexShader: `
      uniform float uTime;
      uniform float uDepth;
      uniform vec3 uFlashPosition;
      uniform vec3 uFlashDirection;
      uniform float uFlashStrength;
      varying float vAlpha;
      varying float vFlash;
      void main() {
        vec3 p = position;
        p.x += sin(uTime * 0.21 + position.z * 0.3 + position.y) * 0.12;
        p.y += cos(uTime * 0.16 + position.x * 0.24) * 0.075;
        vec3 beamDelta = p - uFlashPosition;
        float alongBeam = dot(beamDelta, uFlashDirection);
        float distanceFromBeam = length(beamDelta - uFlashDirection * alongBeam);
        float beamWidth = mix(0.28, 4.4, clamp(alongBeam / 24.0, 0.0, 1.0));
        float beamRange = 1.0 - smoothstep(17.0, 31.0, alongBeam);
        vFlash = beamRange * (1.0 - smoothstep(beamWidth * 0.28, beamWidth, distanceFromBeam)) * uFlashStrength;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(2.0 * (38.0 / max(1.0, -mv.z)), 0.6, 1.8);
        float depthFade = smoothstep(0.02, 0.24, uDepth) * 0.58 + 0.13;
        float twinkle = 0.42 + 0.58 * (sin(position.x * 1.7 + position.z * 0.42) * sin(position.y * 2.0 + 1.6) * 0.5 + 0.5);
        float baseline = depthFade * (0.16 + 0.56 * twinkle);
        vAlpha = min(0.3, baseline * 0.64);
      }
    `,
    fragmentShader: `
      varying float vAlpha;
      varying float vFlash;
      void main() {
        vec2 p = gl_PointCoord - vec2(0.5);
        float r = length(p);
        if (r > 0.5) discard;
        float edge = 1.0 - smoothstep(0.05, 0.5, r);
        vec3 particleColor = mix(vec3(0.54, 0.75, 0.82), vec3(0.88, 0.98, 0.96), clamp(vFlash, 0.0, 1.0));
        gl_FragColor = vec4(particleColor, clamp(vAlpha + vFlash * 0.2, 0.025, 0.3) * edge);
      }
    `,
  });
  const marineSnow = new THREE.Points(particleGeometry, particleMaterial);
  scene.add(marineSnow);

  const shelfGround = new THREE.Group();
  shelfGround.position.set(0, -13.42, -11);
  const shelfFloorGeometry = new THREE.PlaneGeometry(72, 64, 30, 28);
  const shelfFloorPositions = shelfFloorGeometry.attributes.position;
  for (let index = 0; index < shelfFloorPositions.count; index += 1) {
    const x = shelfFloorPositions.getX(index);
    const y = shelfFloorPositions.getY(index);
    shelfFloorPositions.setZ(index, Math.sin(x * 0.18 + y * 0.06) * 0.18 + Math.cos(y * 0.21 - x * 0.08) * 0.14);
  }
  shelfFloorGeometry.computeVertexNormals();
  shelfFloorGeometry.rotateX(-Math.PI / 2);
  const shelfFloor = new THREE.Mesh(shelfFloorGeometry, material(0x33403c, { roughness: 0.96, metalness: 0.01, emissive: 0x080e0c, emissiveIntensity: 0.08, side: THREE.DoubleSide }));
  shelfGround.add(shelfFloor);
  const shelfRockRand = seeded(8402);
  for (let index = 0; index < (mobile ? 9 : 15); index += 1) {
    const rock = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.42 + shelfRockRand() * 0.62, 1),
      material(index % 3 === 0 ? 0x46544c : 0x394943, { roughness: 0.97, metalness: 0.015 }),
    );
    rock.position.set((shelfRockRand() - 0.5) * 16, 0.16 + shelfRockRand() * 0.2, (shelfRockRand() - 0.5) * 17);
    rock.scale.set(1.3 + shelfRockRand() * 0.8, 0.52 + shelfRockRand() * 0.4, 0.9 + shelfRockRand() * 0.6);
    shelfGround.add(rock);
  }
  const shelfCaustics = new THREE.Mesh(
    new THREE.PlaneGeometry(72, 64),
    new THREE.ShaderMaterial({
      uniforms: { uTime: waterUniforms.uTime, uStrength: { value: 0 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uStrength;
        varying vec2 vUv;
        void main() {
          vec2 p = vUv * vec2(22.0, 18.0);
          float t = uTime * 0.11;
          vec2 warp = vec2(sin(p.y * 0.62 + t), sin(p.x * 0.56 - t * 0.83)) * 0.72;
          float web = abs(sin(p.x + warp.x) * sin(p.y + warp.y));
          float caustic = pow(max(0.0, 1.0 - web), 14.0);
          caustic *= 0.72 + 0.28 * sin(p.x * 0.19 + p.y * 0.23 + t);
          gl_FragColor = vec4(0.58, 0.83, 0.78, caustic * 0.12 * uStrength);
        }
      `,
      side: THREE.DoubleSide,
    }),
  );
  shelfCaustics.rotation.x = -Math.PI / 2;
  shelfCaustics.position.y = 0.018;
  shelfGround.add(shelfCaustics);
  scene.add(shelfGround);

  const kelpGroup = new THREE.Group();
  kelpGroup.position.set(0, -13.22, -11);
  const kelpRand = seeded(441);
  const kelpBlades = [];
  for (let stem = 0; stem < (mobile ? 8 : 13); stem += 1) {
    const side = stem % 2 ? 1 : -1;
    const x = side * (2.8 + Math.floor(stem / 2) * 1.05);
    const z = 4 - (stem % 4) * 2.5;
    const stalk = makeKelpStem(kelpGroup, x, z, 3.7 + kelpRand() * 2.3, kelpRand() * Math.PI * 2, kelpRand);
    kelpBlades.push(...stalk.blades);
  }
  scene.add(kelpGroup);

  const fauna = [];
  const shoalCount = mobile ? 7 : 11;
  for (let i = 0; i < shoalCount; i += 1) {
    const silhouette = i % 3;
    const fish = makeFish(0.36 + rand() * 0.4, i % 3 ? 0x547d87 : 0x8faeac, 800 + i, silhouette);
    const shoalArc = Math.sin((i / shoalCount) * Math.PI * 2);
    fish.position.set(shoalArc * (2.6 + rand() * 2.5), -4.4 - rand() * 3.1, -2 - rand() * 14);
    fish.userData.swim.baseX = fish.position.x;
    fish.userData.swim.baseY = fish.position.y;
    scene.add(fish);
    fauna.push({ object: fish, kind: "fish", baseOpacity: 0.66 });
  }

  const lanternfish = makeLanternfish(mobile ? 0.8 : 0.94);
  lanternfish.position.set(-4.1, -23.4, -31.5);
  lanternfish.userData.swim.baseX = lanternfish.position.x;
  lanternfish.userData.swim.baseY = lanternfish.position.y;
  scene.add(lanternfish);
  fauna.push({ object: lanternfish, kind: "lantern", baseOpacity: 0.82 });

  for (let i = 0; i < (mobile ? 2 : 4); i += 1) {
    const jelly = makeJellyfish(1.55 + rand() * 0.48);
    jelly.position.set((rand() - 0.5) * 8, -15 - rand() * 8, -16 - rand() * 18);
    jelly.userData.driftBase = jelly.position.clone();
    scene.add(jelly);
    fauna.push({ object: jelly, kind: "jelly", baseOpacity: 0.78 });
  }

  const angler = makeAnglerfish();
  angler.position.set(2.2, -50, -56);
  angler.scale.setScalar(1.02);
  scene.add(angler);
  fauna.push({ object: angler, kind: "angler", baseOpacity: 0.9 });


  const groundGroup = buildGround(scene, mobile);
  const cameraTentacles = [
    makeCameraTentacle({ side: -1, band: 1, phase: 0.35, radius: 0.28, reach: 0.84 }),
    makeCameraTentacle({ side: 1, band: -1, phase: 1.8, radius: 0.34, reach: 1 }),
    makeCameraTentacle({ side: -1, band: -1, phase: 2.9, radius: 0.22, reach: 0.66 }),
    makeCameraTentacle({ side: 1, band: 1, phase: 4.1, radius: 0.25, reach: 0.78 }),
  ];
  const tentacleFrame = new THREE.Group();
  cameraTentacles.forEach(({ mesh }) => tentacleFrame.add(mesh));
  camera.add(tentacleFrame);
  const abyssSilhouettes = [
    makeDistantSquidSilhouette(1.25),
    makeDistantSquidSilhouette(0.82),
    makeDistantSquidSilhouette(1.05),
  ];
  abyssSilhouettes.forEach((silhouette, index) => {
    silhouette.userData.base = new THREE.Vector3([-9, 4.5, 11][index], [-59, -62.5, -57.5][index], [-116, -122, -128][index]);
    silhouette.userData.phase = index * 2.15 + 0.6;
    silhouette.rotation.y = index === 1 ? Math.PI : 0;
    scene.add(silhouette);
  });

  const artifactSpecs = [
    { id: "flight", create: createFlightArtifact, target: "#flight-tracker" },
    { id: "auxetic", create: () => createAuxeticArtifact(mobile), target: "#auxetic-materials" },
    { id: "sentiment", create: createSentimentArtifact, target: "#sentiment-analysis" },
  ];
  const artifacts = artifactSpecs.map((spec, index) => {
    const object = spec.create();
    // A localized exhibit key keeps the sculpted silhouettes readable in deep
    // water without lifting the overall abyss lighting or washing out the scene.
    const exhibitLight = new THREE.PointLight(0xa4d8d4, mobile ? 5.2 : 7.2, 12.4, 2);
    exhibitLight.position.set(-1.65, 1.85, 2.6);
    object.add(exhibitLight);
    object.userData.articleId = spec.target;
    object.userData.turnPhase = index * 1.7;
    scene.add(object);
    object.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(object);
    const baseBounds = bounds.getSize(new THREE.Vector3());
    const baseBoundsCenter = bounds.getCenter(new THREE.Vector3());
    const haloMaterial = new THREE.SpriteMaterial({
      map: getSoftGlowTexture(),
      color: 0x8fcac6,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const halo = new THREE.Sprite(haloMaterial);
    halo.position.set(0, 0, -0.6);
    halo.scale.set(4.1, 4.1, 1);
    halo.renderOrder = -1;
    object.add(halo);
    return { id: spec.id, object, halo, element: document.querySelector(spec.target), baseScale: object.scale.clone(), baseBounds, baseBoundsCenter, homePosition: new THREE.Vector3(), restScale: new THREE.Vector3(), progress: 0, index };
  });
  const artifactFocusValues = artifacts.map(() => 0);

  const bubbleEventCounts = mobile ? [7, 5, 6, 6, 6] : [11, 7, 9, 9, 9];
  const bubbleCount = bubbleEventCounts.reduce((sum, count) => sum + count, 0);
  const bubbleRand = seeded(77821);
  const bubblePositions = new Float32Array(bubbleCount * 3);
  const bubblePhases = new Float32Array(bubbleCount);
  const bubbleSizes = new Float32Array(bubbleCount);
  const bubbleRises = new Float32Array(bubbleCount);
  const bubbleStarts = new Float32Array(bubbleCount);
  const bubbleDurations = new Float32Array(bubbleCount);
  const bubbleOffsets = [];
  const bubbleEventStarts = new Float32Array(5);
  const bubbleEventDurations = new Float32Array([0.085, 0.075, 0.072, 0.072, 0.072]);
  let bubbleIndex = 0;
  bubbleEventCounts.forEach((count, eventIndex) => {
    for (let index = 0; index < count; index += 1) {
      const angle = bubbleRand() * Math.PI * 2;
      const radius = 0.25 + bubbleRand() * 1.6;
      bubbleOffsets.push({ eventIndex, x: Math.cos(angle) * radius, z: Math.sin(angle) * radius, y: (bubbleRand() - 0.5) * 1.15 });
      bubblePhases[bubbleIndex] = bubbleRand() * Math.PI * 2;
      bubbleSizes[bubbleIndex] = 5 + bubbleRand() * 7;
      bubbleRises[bubbleIndex] = 1.1 + bubbleRand() * 1.65;
      bubbleIndex += 1;
    }
  });
  const bubbleGeometry = new THREE.BufferGeometry();
  bubbleGeometry.setAttribute("position", new THREE.BufferAttribute(bubblePositions, 3));
  bubbleGeometry.setAttribute("aStart", new THREE.BufferAttribute(bubbleStarts, 1));
  bubbleGeometry.setAttribute("aDuration", new THREE.BufferAttribute(bubbleDurations, 1));
  bubbleGeometry.setAttribute("aPhase", new THREE.BufferAttribute(bubblePhases, 1));
  bubbleGeometry.setAttribute("aSize", new THREE.BufferAttribute(bubbleSizes, 1));
  bubbleGeometry.setAttribute("aRise", new THREE.BufferAttribute(bubbleRises, 1));
  const bubbleMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uTime: waterUniforms.uTime,
      uProgress: { value: 0 },
    },
    transparent: true,
    depthWrite: false,
    vertexShader: `
      uniform float uTime;
      uniform float uProgress;
      attribute float aPhase;
      attribute float aSize;
      attribute float aRise;
      attribute float aStart;
      attribute float aDuration;
      varying float vAlpha;
      varying float vPhase;
      void main() {
        float local = clamp((uProgress - aStart) / max(0.001, aDuration), 0.0, 1.0);
        float envelope = sin(local * 3.14159265);
        vec3 p = position;
        p.y += local * aRise;
        p.x += sin(local * 5.2 + aPhase) * 0.14;
        p.z += cos(local * 4.3 + aPhase) * 0.12;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(aSize * (48.0 / max(1.0, -mv.z)), 3.2, 13.5);
        vAlpha = envelope * (0.5 + 0.16 * sin(uTime * 0.7 + aPhase));
        vPhase = aPhase;
      }
    `,
    fragmentShader: `
      varying float vAlpha;
      varying float vPhase;
      void main() {
        vec2 p = gl_PointCoord - vec2(0.5);
        float r = length(p);
        if (r > 0.5) discard;
        float body = 1.0 - smoothstep(0.28, 0.49, r);
        float rim = smoothstep(0.34, 0.44, r) * (1.0 - smoothstep(0.46, 0.5, r));
        vec2 highlightOffset = p - vec2(-0.13, 0.15);
        float highlight = exp(-dot(highlightOffset, highlightOffset) * 235.0);
        float alpha = vAlpha * (body * 0.12 + rim * 0.7 + highlight * 0.68);
        vec3 bubbleColor = mix(vec3(0.13, 0.32, 0.35), vec3(0.52, 0.78, 0.78), clamp(highlight + rim, 0.0, 1.0));
        gl_FragColor = vec4(bubbleColor, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const bubbleField = new THREE.Points(bubbleGeometry, bubbleMaterial);
  bubbleField.frustumCulled = false;
  scene.add(bubbleField);

  // A low-density water-column field keeps bubbles present between the few
  // stronger scroll cues. Sampling is biased toward the surface and fades
  // gently with depth so the abyss remains quiet.
  const ambientBubbleCount = mobile ? 88 : 160;
  const ambientRand = seeded(39147);
  const ambientPositions = new Float32Array(ambientBubbleCount * 3);
  const ambientPhases = new Float32Array(ambientBubbleCount);
  const ambientSizes = new Float32Array(ambientBubbleCount);
  const ambientSpeeds = new Float32Array(ambientBubbleCount);
  const ambientDepths = new Float32Array(ambientBubbleCount);
  for (let index = 0; index < ambientBubbleCount; index += 1) {
    const depth = Math.pow(ambientRand(), 1.8);
    ambientPositions[index * 3] = (ambientRand() - 0.5) * (mobile ? 10 : 14);
    // Keep the uppermost particles safely underwater even at the surface pose.
    ambientPositions[index * 3 + 1] = -3.3 - depth * 48.8;
    ambientPositions[index * 3 + 2] = -68 + ambientRand() * 84;
    ambientPhases[index] = ambientRand();
    ambientSizes[index] = 8 + ambientRand() * 5.2;
    ambientSpeeds[index] = 0.11 + ambientRand() * 0.11;
    ambientDepths[index] = depth;
  }
  const ambientBubbleGeometry = new THREE.BufferGeometry();
  ambientBubbleGeometry.setAttribute("position", new THREE.BufferAttribute(ambientPositions, 3));
  ambientBubbleGeometry.setAttribute("aPhase", new THREE.BufferAttribute(ambientPhases, 1));
  ambientBubbleGeometry.setAttribute("aSize", new THREE.BufferAttribute(ambientSizes, 1));
  ambientBubbleGeometry.setAttribute("aSpeed", new THREE.BufferAttribute(ambientSpeeds, 1));
  ambientBubbleGeometry.setAttribute("aDepth", new THREE.BufferAttribute(ambientDepths, 1));
  const ambientBubbleMaterial = new THREE.ShaderMaterial({
    uniforms: { uTime: waterUniforms.uTime },
    transparent: true,
    depthWrite: false,
    vertexShader: `
      uniform float uTime;
      attribute float aPhase;
      attribute float aSize;
      attribute float aSpeed;
      attribute float aDepth;
      varying float vAlpha;
      varying float vPhase;
      void main() {
        float rise = fract(aPhase + uTime * aSpeed);
        vec3 p = position;
        float riseDistance = min(4.8, max(0.0, -position.y - 1.1));
        p.y += rise * riseDistance;
        p.x += sin(uTime * 0.2 + aPhase * 6.28318) * 0.12;
        p.z += cos(uTime * 0.17 + aPhase * 5.1) * 0.1;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(aSize * (48.0 / max(1.0, -mv.z)), 3.0, 12.5);
        float fadeIn = smoothstep(0.02, 0.17, rise);
        float fadeOut = 1.0 - smoothstep(0.82, 0.99, rise);
        float waterlineFade = 1.0 - smoothstep(-2.0, -1.05, p.y);
        vAlpha = fadeIn * fadeOut * waterlineFade * mix(0.5, 0.16, aDepth) * (0.84 + 0.16 * sin(uTime * 0.45 + aPhase * 6.28318));
        vPhase = aPhase;
      }
    `,
    fragmentShader: `
      varying float vAlpha;
      varying float vPhase;
      void main() {
        vec2 p = gl_PointCoord - vec2(0.5);
        float r = length(p);
        if (r > 0.5) discard;
        float body = 1.0 - smoothstep(0.26, 0.49, r);
        float rim = smoothstep(0.33, 0.43, r) * (1.0 - smoothstep(0.46, 0.5, r));
        vec2 highlightOffset = p - vec2(-0.14, 0.15);
        float highlight = exp(-dot(highlightOffset, highlightOffset) * 230.0);
        float innerShade = smoothstep(0.08, 0.46, r);
        vec3 color = mix(vec3(0.09, 0.2, 0.23), vec3(0.58, 0.82, 0.81), clamp(highlight + rim, 0.0, 1.0));
        color *= 0.78 + innerShade * 0.22;
        float alpha = vAlpha * (body * 0.13 + rim * 0.86 + highlight * 0.74);
        gl_FragColor = vec4(color, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const ambientBubbleField = new THREE.Points(ambientBubbleGeometry, ambientBubbleMaterial);
  ambientBubbleField.frustumCulled = false;
  scene.add(ambientBubbleField);

  const opacityMaterials = new WeakMap();
  function cacheOpacityMaterials(object) {
    const unique = new Set();
    object.traverse((child) => {
      const materials = child.material ? (Array.isArray(child.material) ? child.material : [child.material]) : [];
      materials.forEach((mat) => unique.add(mat));
    });
    const cached = [...unique];
    for (const mat of cached) {
      if (mat.userData.baseOpacity === undefined) mat.userData.baseOpacity = mat.opacity;
      mat.transparent = true;
      mat.depthWrite = false;
    }
    opacityMaterials.set(object, cached);
  }
  [shelfGround, groundGroup, kelpGroup, ...fauna.map(({ object }) => object), ...artifacts.map(({ object }) => object)].forEach(cacheOpacityMaterials);

  scene.add(camera);
  const underwaterCursorGlow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: getSoftGlowTexture(),
    color: 0x9acfd8,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  }));
  underwaterCursorGlow.scale.set(3.2, 3.2, 1);
  underwaterCursorGlow.visible = false;
  camera.add(underwaterCursorGlow);

  const chapterNames = [
    ["#surface", "Surface"],
    ["#descent", "Sunlit shelf"],
    ["#about", "Bio"],
    ["#projects", "Projects"],
    ["#blog", "Blogs"],
    ["#interests", "Interests"],
    ["#surface-return", "Abyss"],
  ];
  const returnCopy = document.querySelector("[data-return-copy]");
  const surfacePose = { position: new THREE.Vector3(0, 3, 16), target: new THREE.Vector3(0, 1.6, -22), roll: 0 };
  const deepPose = { position: new THREE.Vector3(0, -50.5, -50), target: new THREE.Vector3(0, -53.5, -60), roll: 0 };
  let anchors = [];
  let lastChapter = "";
  let running = true;
  const fieldDialog = document.querySelector("#field-dialog");
  let pageVisible = !document.hidden && !fieldDialog?.open;
  let maxScroll = 1;
  let projectStartProgress = 0;
  let blogProgress = 1;
  let descentStartProgress = 0;
  let midwaterProgress = 0;
  let returnStartProgress = 0;
  let pointerActive = false;
  let pointerGlowOpacity = 0;
  const pointerTarget = new THREE.Vector2(0.5, 0.5);
  const pointerCurrent = new THREE.Vector2(0.5, 0.5);
  let artifactFocusKey = "";
  let artifactPointerKey = "";
  const artifactPointerTarget = new THREE.Vector2();
  const artifactPointerCurrent = new THREE.Vector2();
  let lastFrameAt = 0;
  let frameAverage = 16.7;
  let frameSampleCount = 0;
  let slowWindows = 0;
  let stableWindows = 0;
  let layoutObserver = null;
  let dialogObserver = null;
  let renderFrame = 0;
  let nowTime = 0;

  function sectionProgress(element) {
    if (!element) return 0;
    const rect = element.getBoundingClientRect();
    const documentY = window.scrollY + rect.top + rect.height * 0.5;
    // Anchors describe the moment a chapter center reaches the viewport
    // center, while the live progress is based on scrollTop. Convert between
    // those coordinate systems here so artifacts and chapters actually land
    // on the camera's optical axis at their visual scroll center.
    return clamp((documentY - window.innerHeight * 0.5) / maxScroll);
  }

  function sectionStartProgress(element) {
    if (!element) return 0;
    const rect = element.getBoundingClientRect();
    return clamp((window.scrollY + rect.top) / maxScroll);
  }

  function makeAnchor(element, position, target, roll = 0) {
    return { progress: sectionProgress(element), position: vec(position), target: vec(target), roll };
  }

  function measureTimeline() {
    maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const hero = document.querySelector("#surface");
    const descent = document.querySelector("#descent");
    const projectsSection = document.querySelector("#projects");
    const projectCards = ["#flight-tracker", "#auxetic-materials", "#sentiment-analysis"].map((selector) => document.querySelector(selector));
    const blog = document.querySelector("#blog");
    const bio = document.querySelector("#about");
    const interests = document.querySelector("#interests");
    const returnSection = document.querySelector("#surface-return");
    projectStartProgress = projectsSection ? sectionStartProgress(projectsSection) : sectionProgress(descent);
    blogProgress = sectionProgress(blog);
    const descentStart = sectionStartProgress(descent);
    descentStartProgress = descentStart;
    midwaterProgress = mix(sectionProgress(bio), sectionProgress(projectCards[0]), 0.55);
    const returnStart = sectionStartProgress(returnSection);
    returnStartProgress = returnStart;
    const returnTurn = mix(returnStart, 1, 0.14);
    const returnCoil = mix(returnStart, 1, 0.36);
    const returnDraw = mix(returnStart, 1, 0.59);
    const returnSettle = mix(returnStart, 1, 0.8);
    const bioBeforeProjects = Boolean(bio && projectsSection && sectionStartProgress(bio) < sectionStartProgress(projectsSection));
    const points = [
      { progress: 0, ...surfacePose },
      makeAnchor(hero, [0, 3, 16], [0, 1.6, -22]),
      // Cross the waterline early, then keep the camera's aim below its path so
      // the visitor feels a downward descent rather than a long forward glide.
      { progress: descentStart, position: new THREE.Vector3(-0.1, -3.6, 8.2), target: new THREE.Vector3(-0.25, -7.5, 0.3), roll: 0 },
      makeAnchor(descent, [-0.16, -7.8, 6], [-0.3, -11.8, -2.5]),
      // Bio is a quiet landing at the end of the shelf/descent, before the
      // project encounters. Keep the legacy DOM order readable during the move.
      makeAnchor(bio, bioBeforeProjects ? [0.12, -10, -2] : [0.12, -50.5, -50], bioBeforeProjects ? [0.04, -12.5, -10] : [0.04, -53.5, -60]),
      makeAnchor(projectCards[0], [-0.34, -16, -10], [-0.45, -20, -19]),
      makeAnchor(projectCards[1], [0.42, -28, -22], [0.55, -32, -31], -0.008),
      makeAnchor(projectCards[2], [-0.25, -39, -34], [-0.35, -43, -44], 0.008),
      makeAnchor(blog, [-0.15, -45, -44], [-0.05, -48, -54]),
      ...(interests ? [makeAnchor(interests, [0.12, -50.5, -50], [0.04, -53.5, -60])] : []),
      { progress: returnStart, position: new THREE.Vector3(0.02, -51.4, -52), target: new THREE.Vector3(0.04, -54.2, -61), roll: 0 },
      // Final coda: descend away from the last reading chapter, pass the lens
      // through a quiet tentacle encounter, then settle facing open dark water.
      { progress: returnTurn, position: new THREE.Vector3(-0.04, -54.5, -57), target: new THREE.Vector3(-0.02, -57.2, -66), roll: -0.002 },
      { progress: returnCoil, position: new THREE.Vector3(-0.12, -61.5, -69), target: new THREE.Vector3(-0.04, -62.5, -80), roll: -0.012 },
      { progress: returnDraw, position: new THREE.Vector3(0.12, -68.5, -82), target: new THREE.Vector3(0.08, -69, -95), roll: 0.008 },
      { progress: returnSettle, position: new THREE.Vector3(0.03, -72, -97), target: new THREE.Vector3(0.01, -72, -110), roll: 0 },
      { progress: 1, position: new THREE.Vector3(-0.02, -72, -101), target: new THREE.Vector3(0, -72, -116), roll: 0 },
    ].sort((a, b) => a.progress - b.progress);
    anchors = points;

    for (const { object, element, baseScale, baseBounds, index } of artifacts) {
      const progress = sectionProgress(element);
      const pose = poseAt(progress);
      // Center each specimen on the camera's optical axis. Fit its widest bounds
      // inside the current frustum; the caption stays in the lower margin.
      const forward = pose.target.clone().sub(pose.position).normalize();
      const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
      const up = new THREE.Vector3().crossVectors(right, forward).normalize();
      const scaleFactor = index === 0 ? 1.1 : index === 1 ? 1.07 : 1.05;
      const deviceScale = mobile ? 0.86 : 1;
      object.scale.copy(baseScale).multiplyScalar(scaleFactor * deviceScale);
      const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
      const frameFraction = 0.9;
      const fitByWidth = baseBounds.x * scaleFactor * deviceScale / (2 * tanHalfFov * Math.max(camera.aspect, 0.01) * frameFraction);
      const fitByHeight = baseBounds.y * scaleFactor * deviceScale / (2 * tanHalfFov * frameFraction);
      // Keep specimens close enough to read as sculptural forms. Their measured
      // bounds still control fit on narrow screens and for unusually wide meshes.
      const depthOffset = Math.max(mobile ? 7 : 6.4, fitByWidth * 1.12, fitByHeight * 1.12);
      const verticalOffset = mobile ? 0.08 : 0.04;
      object.position.copy(pose.position)
        .addScaledVector(forward, depthOffset)
        .addScaledVector(up, verticalOffset);
      object.rotation.set(0.02, 0.06, 0);
      artifacts[index].homePosition.copy(object.position);
      artifacts[index].restScale.copy(object.scale);
      artifacts[index].progress = progress;
    }

    const fishPose = poseAt(midwaterProgress);
    const fishDirection = fishPose.target.clone().sub(fishPose.position).normalize();
    const bubbleCenters = [
      new THREE.Vector3(0, -2.9, 1.4),
      fishPose.position.clone().addScaledVector(fishDirection, 4.4),
      ...artifacts.map(({ homePosition }) => homePosition.clone().add(new THREE.Vector3(0, -0.7, 0))),
    ];
    bubbleEventStarts.set([
      descentStart + 0.006,
      midwaterProgress - 0.018,
      ...artifacts.map(({ progress }) => progress - 0.032),
    ]);
    const bubblePositionArray = bubbleGeometry.attributes.position.array;
    bubbleOffsets.forEach((offset, index) => {
      const center = bubbleCenters[offset.eventIndex];
      bubblePositionArray[index * 3] = center.x + offset.x;
      bubblePositionArray[index * 3 + 1] = center.y + offset.y;
      bubblePositionArray[index * 3 + 2] = center.z + offset.z;
      bubbleStarts[index] = bubbleEventStarts[offset.eventIndex];
      bubbleDurations[index] = bubbleEventDurations[offset.eventIndex];
    });
    bubbleGeometry.attributes.position.needsUpdate = true;
    bubbleGeometry.attributes.aStart.needsUpdate = true;
    bubbleGeometry.attributes.aDuration.needsUpdate = true;
  }

  function poseAt(progress) {
    if (!anchors.length) return surfacePose;
    if (progress >= 1) return anchors[anchors.length - 1];
    if (progress <= anchors[0].progress) return anchors[0];
    for (let i = 0; i < anchors.length - 1; i += 1) {
      const left = anchors[i];
      const right = anchors[i + 1];
      if (progress > right.progress) continue;
      const t = smoothstep(0, 1, (progress - left.progress) / Math.max(0.0001, right.progress - left.progress));
      return {
        position: left.position.clone().lerp(right.position, t),
        target: left.target.clone().lerp(right.target, t),
        roll: mix(left.roll || 0, right.roll || 0, t),
      };
    }
    return anchors[anchors.length - 1];
  }

  function updateStatus(progress) {
    let active = chapterNames[0];
    for (const [selector, name] of chapterNames) {
      const element = document.querySelector(selector);
      if (element && window.scrollY + window.innerHeight * 0.52 >= element.offsetTop) active = [selector, name];
    }
    if (active[1] !== lastChapter) {
      lastChapter = active[1];
      onChapterChange?.(active[1], progress);
    }
  }

  function updateOpacity(object, alpha) {
    const cached = opacityMaterials.get(object);
    if (!cached) return;
    for (const mat of cached) {
      mat.opacity = mat.userData.baseOpacity * alpha;
    }
  }

  function updateScene(now) {
    nowTime = now * 0.001;
    const frameDelta = lastSceneUpdateAt ? Math.min(0.1, Math.max(0, (now - lastSceneUpdateAt) * 0.001)) : 1 / 60;
    lastSceneUpdateAt = now;
    surfaceDayCurrent = mix(surfaceDayCurrent, surfaceDayTarget, 1 - Math.exp(-frameDelta * 4.8));
    const progress = clamp(window.scrollY / maxScroll);
    const codaProgress = clamp((progress - returnStartProgress) / Math.max(0.001, 1 - returnStartProgress));
    const pose = poseAt(progress);
    camera.position.copy(pose.position);
    camera.lookAt(pose.target);
    camera.rotation.z = pose.roll;
    artifactPointerCurrent.lerp(artifactPointerTarget, 0.13);
    pointerCurrent.lerp(pointerTarget, 0.16);
    const depth = clamp((surfacePose.position.y - pose.position.y) / (surfacePose.position.y - deepPose.position.y));
    const daylight = surfaceDaylight(surfaceDayCurrent);
    const sunHeight = Math.sin(Math.PI * surfaceDayCurrent);
    const twilight = Math.pow(Math.max(0, 1 - daylight), 1.15);
    const pointerSignal = pointerActive ? 1 : coarsePointer ? 0.24 : 0;
    const cursorReveal = pointerSignal * smoothstep(0.08, 0.22, depth);
    const flashlightCodaFade = 1 - smoothstep(0.12, 0.72, codaProgress);
    pointerGlowOpacity = mix(pointerGlowOpacity, cursorReveal * 0.28 * flashlightCodaFade, 1 - Math.exp(-frameDelta * 5.2));
    const cursorDepth = 7.5;
    const viewHeightAtCursor = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5)) * cursorDepth;
    const cursorX = (pointerCurrent.x * 2 - 1) * viewHeightAtCursor * camera.aspect * 0.5;
    const cursorY = (pointerCurrent.y * 2 - 1) * viewHeightAtCursor * 0.5;
    underwaterCursorGlow.position.set(
      cursorX,
      cursorY,
      -cursorDepth,
    );
    underwaterCursorGlow.material.opacity = pointerGlowOpacity;
    underwaterCursorGlow.visible = pointerGlowOpacity > 0.003;
    diverLightTarget.position.set(cursorX * (18 / cursorDepth), cursorY * (18 / cursorDepth), -18);
    diverLight.intensity = pointerGlowOpacity * 360;
    diverLight.visible = diverLight.intensity > 0.04;
    camera.updateMatrixWorld(true);
    diverLight.getWorldPosition(flashlightUniforms.uFlashPosition.value);
    diverLightTarget.getWorldPosition(flashlightWorldTarget);
    flashlightUniforms.uFlashDirection.value.copy(flashlightWorldTarget).sub(flashlightUniforms.uFlashPosition.value).normalize();
    flashlightUniforms.uFlashStrength.value = pointerGlowOpacity;
    const shelfZone = smoothstep(0.035, 0.12, depth) * (1 - smoothstep(0.3, 0.44, depth));
    const shoalZone = 1 - smoothstep(0.22, 0.56, depth);
    const twilightZone = smoothstep(0.18, 0.38, depth) * (1 - smoothstep(0.58, 0.78, depth));
    const midnightZone = smoothstep(0.5, 0.68, depth) * (1 - smoothstep(0.84, 0.96, depth));
    const abyssZone = smoothstep(0.76, 0.94, depth);
    waterUniforms.uTime.value = nowTime;
    waterUniforms.uDepth.value = depth;
    waterUniforms.uDayPhase.value = surfaceDayCurrent;
    skyUniforms.uTime.value = nowTime;
    skyUniforms.uDayPhase.value = surfaceDayCurrent;
    skyUniforms.uAlpha.value = 1 - smoothstep(0.018, 0.14, depth);
    // The horizontal sheet represents the waterline. Once the camera descends,
    // fade it away so it cannot read as a flat ceiling across the underwater view.
    waterUniforms.uSurfaceAlpha.value = 1 - smoothstep(0.045, 0.11, depth);
    bubbleMaterial.uniforms.uProgress.value = progress;
    const shelfFade = smoothstep(0.08, 0.3, depth);
    const twilightFade = smoothstep(0.28, 0.58, depth);
    const midnightFade = smoothstep(0.57, 0.83, depth);
    const abyssFade = smoothstep(0.82, 1, depth) * 0.58;
    const fogSurfaceR = mix(0.055, 0.034, shelfFade);
    const fogSurfaceG = mix(0.105, 0.079, shelfFade);
    const fogSurfaceB = mix(0.125, 0.105, shelfFade);
    const fogTwilightR = mix(fogSurfaceR, 0.016, twilightFade);
    const fogTwilightG = mix(fogSurfaceG, 0.047, twilightFade);
    const fogTwilightB = mix(fogSurfaceB, 0.071, twilightFade);
    const fogMidnightR = mix(fogTwilightR, 0.006, midnightFade);
    const fogMidnightG = mix(fogTwilightG, 0.022, midnightFade);
    const fogMidnightB = mix(fogTwilightB, 0.039, midnightFade);
    const codaDarkness = smoothstep(0.3, 0.82, codaProgress);
    scene.fog.color.setRGB(
      mix(mix(fogMidnightR, 0.018, abyssFade), 0.002, codaDarkness),
      mix(mix(fogMidnightG, 0.044, abyssFade), 0.006, codaDarkness),
      mix(mix(fogMidnightB, 0.052, abyssFade), 0.012, codaDarkness),
    );
    scene.fog.density = mix(0.012, 0.034, smoothstep(0.05, 0.74, depth)) * (1 - abyssZone * 0.28) + codaDarkness * 0.009;
    getSurfaceSunDirection(surfaceDayCurrent, surfaceSunDirection);
    surfaceLight.position.copy(surfaceSunDirection).multiplyScalar(10);
    surfaceLight.color.copy(dawnLightColor).lerp(middayLightColor, daylight);
    oceanAmbient.color.copy(middayAmbientColor).lerp(dawnAmbientColor, twilight * (1 - smoothstep(0.12, 0.65, depth)));
    oceanAmbient.intensity = (mix(1.08, 0.34, smoothstep(0.03, 0.82, depth)) + abyssZone * 0.12) * mix(1, 0.34, codaDarkness);
    surfaceLight.intensity = mix(1.08, 2.3, sunHeight) * (1 - smoothstep(0.05, 0.72, depth));
    floorFill.intensity = 1.5 * abyssZone * (1 - codaDarkness * 0.82);
    const shelfDistance = shelfGround.position.distanceTo(camera.position);
    const shelfRange = 1 - smoothstep(7, 28, shelfDistance);
    const shelfVisibility = shelfRange * shelfZone;
    updateOpacity(shelfGround, shelfVisibility * 0.9);
    shelfGround.visible = shelfVisibility > 0.008;
    shelfCaustics.material.uniforms.uStrength.value = daylight * sunHeight * shelfVisibility * 0.8;
    kelpGroup.visible = shelfZone > 0.015;
    const groundDistance = groundGroup.position.distanceTo(camera.position);
    const groundZone = abyssZone;
    const groundRange = 1 - smoothstep(8, 31, groundDistance);
    updateOpacity(groundGroup, groundRange * groundZone * 0.68);
    groundGroup.visible = groundRange * groundZone > 0.01;

    const kelpDistance = kelpGroup.position.distanceTo(camera.position);
    const kelpZone = shelfZone;
    const kelpRange = 1 - smoothstep(7, 27, kelpDistance);
    updateOpacity(kelpGroup, kelpRange * kelpZone * 0.56);
    kelpGroup.visible = kelpZone > 0.015;
    kelpGroup.rotation.z = Math.sin(nowTime * 0.15) * 0.006;
    kelpBlades.forEach(({ pivot, phase, amplitude, base, baseX }) => {
      pivot.rotation.z = base + Math.sin(nowTime * 0.22 + phase) * amplitude;
      pivot.rotation.x = baseX + Math.sin(nowTime * 0.17 + phase * 0.7) * 0.018;
    });

    if (codaProgress < 0.001) {
      cameraTentacles.forEach(({ mesh }) => { mesh.material.opacity = 0; });
    } else if (codaProgress < 0.9) {
      cameraTentacles.forEach(({ update }) => update(codaProgress, nowTime));
    }
    const codaStable = smoothstep(0.65, 0.88, codaProgress);
    abyssSilhouettes.forEach((silhouette, index) => {
      const phase = silhouette.userData.phase;
      const base = silhouette.userData.base;
      silhouette.position.set(
        base.x + Math.sin(nowTime * 0.055 + phase) * 1.3,
        base.y + Math.sin(nowTime * 0.09 + phase) * 0.45,
        base.z + Math.cos(nowTime * 0.04 + phase) * 1.1,
      );
      silhouette.rotation.y = (index === 1 ? Math.PI : 0) + Math.sin(nowTime * 0.035 + phase) * 0.08;
      silhouette.userData.ink.opacity = codaStable * [0.32, 0.24, 0.28][index];
      silhouette.visible = codaStable > 0.01;
    });
    if (returnCopy) {
      const reveal = returnCopy.contains(document.activeElement) ? 1 : smoothstep(0.8, 0.96, codaProgress);
      returnCopy.style.opacity = reveal.toFixed(3);
      returnCopy.style.transform = `translate3d(0, ${(1 - reveal) * 10}px, 0)`;
      returnCopy.style.pointerEvents = reveal > 0.01 ? "auto" : "none";
    }

    fauna.forEach(({ object, kind, baseOpacity }) => {
      const distance = object.position.distanceTo(camera.position);
      const proximity = 1 - smoothstep(4.5, kind === "fish" ? 18 : 24, distance);
      const zone = kind === "fish" ? shoalZone : kind === "lantern" || kind === "jelly" ? twilightZone : Math.max(midnightZone, abyssZone * 0.78);
      const ambientReveal = kind === "jelly" ? 0.58 : kind === "fish" ? 0.6 : kind === "lantern" ? 0.72 : 0.62;
      const reveal = clamp(proximity * zone * ambientReveal);
      updateOpacity(object, reveal * baseOpacity);
      object.visible = reveal > 0.012;
    });

    artifacts.forEach(({ id, object, halo, baseScale, baseBoundsCenter, progress: encounterProgress, index }) => {
      const distance = object.position.distanceTo(camera.position);
      const previousProgress = index === 0 ? projectStartProgress : artifacts[index - 1].progress;
      const nextProgress = index === artifacts.length - 1 ? blogProgress : artifacts[index + 1].progress;
      const encounter = smoothstep(previousProgress, encounterProgress, progress) * (1 - smoothstep(encounterProgress, nextProgress, progress));
      const proximity = 1 - smoothstep(7.2, 16, distance);
      const approachStart = mix(previousProgress, encounterProgress, 0.69);
      const rise = smoothstep(approachStart, encounterProgress, progress);
      const settleEnd = Math.min(nextProgress, encounterProgress + 0.032);
      const settle = smoothstep(encounterProgress, settleEnd, progress);
      artifactFocusValues[index] = mix(artifactFocusValues[index], artifactFocusKey === id ? 1 : 0, 0.14);
      const focus = artifactFocusValues[index];
      object.scale.copy(artifacts[index].restScale).multiplyScalar(0.93 + settle * 0.07 + focus * 0.026);
      const alpha = encounter * proximity * 0.96;
      updateOpacity(object, alpha);
      halo.material.opacity = alpha * (0.16 + focus * 0.23);
      object.visible = alpha > 0.012;
      const cursorX = artifactPointerKey === id ? artifactPointerCurrent.x : 0;
      const cursorY = artifactPointerKey === id ? artifactPointerCurrent.y : 0;
      object.rotation.y = 0.06 + Math.sin(nowTime * 0.14 + object.userData.turnPhase) * 0.022 + focus * cursorX * 0.17;
      object.rotation.x = focus * (0.018 - cursorY * 0.085);
      object.rotation.z = Math.sin(nowTime * 0.11 + object.userData.turnPhase) * 0.005 + focus * cursorX * 0.026;
      object.position.copy(artifacts[index].homePosition);
      object.position.y -= (1 - rise) * 0.86;
      const centerOffset = baseBoundsCenter.clone()
        .multiplyScalar(object.scale.x / Math.max(0.001, baseScale.x))
        .applyEuler(object.rotation);
      object.position.sub(centerOffset);
    });

    fauna.forEach(({ object, kind }) => {
      if (kind === "fish" || kind === "lantern") {
        const { phase, speed, baseX, baseY } = object.userData.swim;
        const schoolDriftX = kind === "fish" ? Math.sin(nowTime * 0.085 + 0.7) * 1.15 : 0;
        const schoolDriftY = kind === "fish" ? Math.sin(nowTime * 0.12 + 0.3) * 0.22 : 0;
        const localTravel = kind === "lantern" ? object.userData.swim.travel : 0.62;
        object.position.x = baseX + schoolDriftX + Math.sin(nowTime * speed + phase) * localTravel;
        object.position.y = baseY + schoolDriftY + Math.sin(nowTime * speed * 1.24 + phase) * (kind === "lantern" ? 0.24 : 0.11);
        object.rotation.z = Math.sin(nowTime * speed + phase) * (kind === "lantern" ? 0.035 : 0.026);
        object.userData.swim.tail.rotation.z = Math.sin(nowTime * speed * 2.2 + phase) * 0.18;
        if (kind === "fish") {
          object.userData.swim.pectoralFins.forEach((fin, index) => {
            fin.rotation.z = fin.userData.baseRotationZ + Math.sin(nowTime * speed * 2 + phase + index * Math.PI) * 0.075;
          });
        }
      } else if (kind === "jelly") {
        object.position.x = object.userData.driftBase.x + Math.sin(nowTime * 0.2 + object.userData.pulsePhase) * 0.3;
        object.position.y = object.userData.driftBase.y + Math.sin(nowTime * 0.5 + object.userData.pulsePhase) * 0.18;
        const pulse = 1 + Math.sin(nowTime * 0.82 + object.userData.pulsePhase) * 0.026;
        object.scale.setScalar(pulse * object.userData.baseScale);
        object.userData.bellLight.intensity = 0.22 + (pulse - 0.974) * 1.05;
        object.rotation.z = Math.sin(nowTime * 0.18 + object.userData.pulsePhase) * 0.035;
      } else if (kind === "angler") {
        object.position.x = 2.2 + Math.sin(nowTime * 0.12) * 0.14;
        object.position.y = -50 + Math.sin(nowTime * 0.21 + object.userData.swimPhase) * 0.12;
        object.rotation.z = Math.sin(nowTime * 0.1 + object.userData.turnPhase) * 0.03;
      }
    });
    updateStatus(progress);
  }

  function resize() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    renderer.setPixelRatio(quality.pixelRatio);
    renderer.setSize(width, height, false);
    camera.aspect = width / Math.max(1, height);
    camera.updateProjectionMatrix();
    measureTimeline();
    updateScene(performance.now());
    if (pageVisible) renderer.render(scene, camera);
  }

  function scheduleRender() {
    if (!running || !pageVisible || renderFrame) return;
    renderFrame = requestAnimationFrame((now) => {
      renderFrame = 0;
      render(now);
    });
  }

  function render(now) {
    if (!running || !pageVisible) return;
    if (lastFrameAt) {
      const frameTime = Math.min(80, Math.max(0, now - lastFrameAt));
      frameAverage = mix(frameAverage, frameTime, 0.06);
      frameSampleCount += 1;
      if (frameSampleCount >= 90) {
        if (frameAverage > 21.5) {
          slowWindows += 1;
          stableWindows = 0;
        } else if (frameAverage < 17) {
          stableWindows += 1;
          slowWindows = 0;
        } else {
          slowWindows = 0;
          stableWindows = 0;
        }
        let nextRatio = quality.pixelRatio;
        if (slowWindows >= 2) {
          nextRatio = Math.max(quality.minPixelRatio, quality.pixelRatio - 0.12);
          slowWindows = 0;
        } else if (stableWindows >= 5 && quality.pixelRatio < quality.basePixelRatio) {
          nextRatio = Math.min(quality.basePixelRatio, quality.pixelRatio + 0.06);
          stableWindows = 0;
        }
        if (nextRatio !== quality.pixelRatio) {
          quality.pixelRatio = nextRatio;
          renderer.setPixelRatio(nextRatio);
          renderer.setSize(window.innerWidth, window.innerHeight, false);
        }
        frameSampleCount = 0;
      }
    }
    lastFrameAt = now;
    updateScene(now);
    renderer.render(scene, camera);
    scheduleRender();
  }

  const onPointerMove = (event) => {
    if (coarsePointer || event.pointerType === "touch") return;
    const x = clamp(event.clientX / Math.max(1, window.innerWidth));
    const y = clamp(1 - event.clientY / Math.max(1, window.innerHeight));
    pointerTarget.set(x, y);
    pointerActive = true;
    scheduleRender();
  };
  const onPointerLeave = () => {
    pointerActive = false;
  };
  const onVisibility = () => {
    pageVisible = !document.hidden && !fieldDialog?.open;
    if (pageVisible) scheduleRender();
  };
  const onDialogChange = () => {
    pageVisible = !document.hidden && !fieldDialog?.open;
    if (pageVisible) scheduleRender();
  };
  const onScrollOrResize = () => measureTimeline();
  const onContextLost = (event) => {
    event.preventDefault();
    running = false;
    makeDepthBackdrop(canvas);
  };
  const onContextRestored = () => {
    running = true;
    canvas.classList.remove("scene-fallback");
    document.documentElement.classList.remove("scene-fallback-active");
    scheduleRender();
  };

  canvas.addEventListener("webglcontextlost", onContextLost, false);
  canvas.addEventListener("webglcontextrestored", onContextRestored, false);
  document.addEventListener("visibilitychange", onVisibility);
  fieldDialog?.addEventListener("close", onDialogChange);
  fieldDialog?.addEventListener("cancel", onDialogChange);
  if (fieldDialog && "MutationObserver" in window) {
    dialogObserver = new MutationObserver(onDialogChange);
    dialogObserver.observe(fieldDialog, { attributes: true, attributeFilter: ["open"] });
  }
  window.addEventListener("pointermove", onPointerMove, { passive: true });
  window.addEventListener("pointerleave", onPointerLeave, { passive: true });
  window.addEventListener("resize", resize, { passive: true });
  if ("ResizeObserver" in window) {
    layoutObserver = new ResizeObserver(onScrollOrResize);
    layoutObserver.observe(document.documentElement);
    document.querySelectorAll("img").forEach((image) => layoutObserver.observe(image));
  }

  measureTimeline();
  resize();
  scheduleRender();

  return {
    setArtifactFocus(key) {
      artifactFocusKey = key || "";
      scheduleRender();
    },
    setArtifactPointer(key, x = 0, y = 0) {
      artifactPointerKey = key || "";
      artifactPointerTarget.set(artifactPointerKey ? clamp(x, -1, 1) : 0, artifactPointerKey ? clamp(y, -1, 1) : 0);
      scheduleRender();
    },
    setSurfaceTime(phase) {
      surfaceDayTarget = clamp(phase);
      scheduleRender();
    },
    dispose() {
      running = false;
      if (renderFrame) cancelAnimationFrame(renderFrame);
      document.removeEventListener("visibilitychange", onVisibility);
      fieldDialog?.removeEventListener("close", onDialogChange);
      fieldDialog?.removeEventListener("cancel", onDialogChange);
      dialogObserver?.disconnect();
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerleave", onPointerLeave);
      window.removeEventListener("resize", resize);
      canvas.removeEventListener("webglcontextlost", onContextLost);
      canvas.removeEventListener("webglcontextrestored", onContextRestored);
      layoutObserver?.disconnect();
      const geometries = new Set();
      const materials = new Set();
      const textures = new Set();
      scene.traverse((child) => {
        if (child.geometry) geometries.add(child.geometry);
        const childMaterials = child.material ? (Array.isArray(child.material) ? child.material : [child.material]) : [];
        childMaterials.forEach((mat) => {
          materials.add(mat);
          if (mat.map) textures.add(mat.map);
        });
      });
      geometries.forEach((geometry) => geometry.dispose());
      textures.add(waterUniforms.uWaterDetail.value);
      textures.forEach((texture) => texture.dispose());
      materials.forEach((mat) => mat.dispose());
      renderer.dispose();
    },
  };
}
