import { BufferAttribute, BufferGeometry, Color, Mesh, MeshBasicMaterial } from 'three';
import { LineState, type RacingLineResult } from '../track/RacingLine';

const STATE_COLOURS: Record<number, Color> = {
  [LineState.Throttle]: new Color(0x2fd45f),
  [LineState.Lift]: new Color(0xf5c53d),
  [LineState.Brake]: new Color(0xe8402f),
  [LineState.Apex]: new Color(0x3f8cff),
};

/**
 * The ideal line drawn on the track surface as a translucent ribbon whose
 * colour says what the driver should be doing: green full throttle, yellow
 * lift, red braking, blue the minimum-speed point. Every colour comes straight
 * out of the generated velocity profile, so it stays correct for any circuit.
 */
export function buildRacingLineMesh(line: RacingLineResult, width = 1.0): Mesh {
  const n = line.n;
  const pos = new Float32Array(n * 6 * 3);
  const col = new Float32Array(n * 6 * 3);
  let p = 0, c = 0;

  const nx = new Float32Array(n), nz = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = (i - 1 + n) % n, b = (i + 1) % n;
    let dx = line.x[b] - line.x[a], dz = line.z[b] - line.z[a];
    const l = Math.hypot(dx, dz) || 1;
    dx /= l; dz /= l;
    nx[i] = -dz; nz[i] = dx;
  }

  const h = width / 2;
  const push = (x: number, y: number, z: number, colr: Color) => {
    pos[p++] = x; pos[p++] = y; pos[p++] = z;
    col[c++] = colr.r; col[c++] = colr.g; col[c++] = colr.b;
  };

  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const colour = STATE_COLOURS[line.state[i]] ?? STATE_COLOURS[LineState.Throttle];
    const y = 0.05;
    const ax = line.x[i] - nx[i] * h, az = line.z[i] - nz[i] * h, ay = line.y[i] + y;
    const bx = line.x[j] - nx[j] * h, bz = line.z[j] - nz[j] * h, by = line.y[j] + y;
    const cx = line.x[j] + nx[j] * h, cz = line.z[j] + nz[j] * h;
    const dx = line.x[i] + nx[i] * h, dz = line.z[i] + nz[i] * h;
    // Wound so the ribbon faces up; a flat strip is invisible if it is not.
    push(ax, ay, az, colour); push(dx, ay, dz, colour); push(cx, by, cz, colour);
    push(ax, ay, az, colour); push(cx, by, cz, colour); push(bx, by, bz, colour);
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(pos, 3));
  geo.setAttribute('color', new BufferAttribute(col, 3));
  geo.computeBoundingSphere();

  const mat = new MeshBasicMaterial({
    vertexColors: true, transparent: true, opacity: 0.55,
    depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  });
  const mesh = new Mesh(geo, mat);
  mesh.renderOrder = 3;
  mesh.matrixAutoUpdate = false;
  mesh.name = 'racingLine';
  return mesh;
}
