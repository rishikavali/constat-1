import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import type { GraphicKind } from "@/lib/motion-graphic-identity";

export function createMotionArtwork(kind: GraphicKind, scene: THREE.Scene) {
  const root = new THREE.Group();
  scene.add(root);

  const graphite = new THREE.MeshPhysicalMaterial({ color: 0x4a4e53, metalness: 0.86, roughness: 0.29, clearcoat: 0.2 });
  const silver = new THREE.MeshPhysicalMaterial({ color: 0xa8acb1, metalness: 0.82, roughness: 0.25, clearcoat: 0.24 });
  const black = new THREE.MeshPhysicalMaterial({ color: 0x25282c, metalness: 0.72, roughness: 0.34 });
  const pale = new THREE.MeshPhysicalMaterial({ color: 0xd4d6d9, metalness: 0.67, roughness: 0.29 });
  const gearFace = new THREE.MeshPhysicalMaterial({ color: 0x565b62, metalness: 0.91, roughness: 0.28, clearcoat: 0.16 });
  const gearEdge = new THREE.MeshPhysicalMaterial({ color: 0x8d9299, metalness: 0.9, roughness: 0.25, clearcoat: 0.2 });
  const materials = [graphite, silver, black, pale, gearFace, gearEdge];
  const geometries: THREE.BufferGeometry[] = [];

  function box(parent: THREE.Group, width: number, height: number, depth: number,
    x: number, y: number, z: number, material: THREE.Material, radius = 0.035) {
    const geometry = new RoundedBoxGeometry(width, height, depth, 3, Math.min(radius, width / 3, height / 3, depth / 3));
    geometries.push(geometry);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  function line(parent: THREE.Group, x1: number, y1: number, x2: number, y2: number,
    z: number, thickness: number, material: THREE.Material) {
    const length = Math.hypot(x2 - x1, y2 - y1);
    const mesh = box(parent, thickness, length, thickness, (x1 + x2) / 2, (y1 + y2) / 2, z, material, thickness * 0.32);
    mesh.rotation.z = -Math.atan2(x2 - x1, y2 - y1);
    return mesh;
  }

  function ring(parent: THREE.Group, radius: number, tube: number, x: number, y: number, z: number, material: THREE.Material) {
    const geometry = new THREE.TorusGeometry(radius, tube, 8, 32);
    geometries.push(geometry);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  function disc(parent: THREE.Group, radius: number, depth: number, x: number, y: number, z: number, material: THREE.Material) {
    const geometry = new THREE.CylinderGeometry(radius, radius, depth, 40);
    geometries.push(geometry);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.rotation.x = Math.PI / 2;
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  let updateDetail: (phase: number) => void = () => {};

  if (kind === "attendance") {
    // A bound calendar tile with an inset check-in panel, not a date or a count.
    box(root, 2.45, 1.89, 0.23, 0, -0.08, 0, black, 0.12);
    box(root, 2.35, 1.79, 0.065, 0, -0.08, 0.15, silver, 0.105);
    box(root, 2.23, 1.67, 0.038, 0, -0.08, 0.205, graphite, 0.08);
    box(root, 2.23, 0.34, 0.055, 0, 0.58, 0.24, black, 0.055);
    for (const x of [-0.68, 0.68]) {
      box(root, 0.14, 0.4, 0.16, x, 0.94, 0.2, pale, 0.05);
      disc(root, 0.085, 0.03, x, 0.86, 0.3, black);
    }
    for (const y of [0.17, -0.17, -0.51]) {
      box(root, 0.14, 0.14, 0.045, -0.8, y, 0.255, silver, 0.025);
      box(root, 0.76, 0.065, 0.03, -0.28, y, 0.25, pale, 0.018);
    }
    box(root, 0.88, 0.88, 0.095, 0.62, -0.19, 0.29, black, 0.095);
    box(root, 0.74, 0.74, 0.036, 0.62, -0.19, 0.355, graphite, 0.075);
    const check = new THREE.Group();
    check.position.set(0.62, -0.21, 0.395);
    root.add(check);
    line(check, -0.23, 0.00, -0.055, -0.17, 0, 0.12, pale);
    line(check, -0.055, -0.17, 0.27, 0.19, 0, 0.12, pale);
    updateDetail = (phase) => {
      check.position.z = 0.395 + 0.032 * Math.sin(phase - 0.4);
      const scale = 1 + 0.028 * Math.sin(phase - 0.4);
      check.scale.setScalar(scale);
    };
  } else if (kind === "machinery") {
    // Interlocking gear teeth and shafts describe motion without naming a machine.
    box(root, 2.65, 1.95, 0.2, 0, 0, -0.17, black, 0.16);
    box(root, 2.52, 1.82, 0.05, 0, 0, -0.03, graphite, 0.12);
    for (const x of [-1.05, 1.05]) for (const y of [-0.68, 0.68]) {
      disc(root, 0.065, 0.05, x, y, 0.045, silver);
    }
    function gear(x: number, y: number, innerRadius: number, outerRadius: number, teeth: number) {
      const shape = new THREE.Shape();
      for (let index = 0; index < teeth * 4; index++) {
        const angle = (index / (teeth * 4)) * Math.PI * 2;
        const radius = index % 4 === 1 || index % 4 === 2 ? outerRadius : innerRadius;
        const px = Math.cos(angle) * radius;
        const py = Math.sin(angle) * radius;
        if (index === 0) shape.moveTo(px, py);
        else shape.lineTo(px, py);
      }
      shape.closePath();
      const geometry = new THREE.ExtrudeGeometry(shape, {
        depth: 0.17, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.022,
        bevelSegments: 2, curveSegments: 3,
      });
      geometries.push(geometry);
      const group = new THREE.Group();
      group.position.set(x, y, 0.12);
      root.add(group);
      // Extrusion material 0 is the broad face; material 1 catches a narrow
      // highlight along the bevel and teeth as the key light passes.
      group.add(new THREE.Mesh(geometry, [gearFace, gearEdge]));
      const glintGeometry = new THREE.TorusGeometry(innerRadius * 0.77, 0.009, 4, 14, 0.5);
      geometries.push(glintGeometry);
      const glint = new THREE.Mesh(glintGeometry, pale);
      glint.position.z = 0.32;
      glint.rotation.z = 0.5;
      group.add(glint);
      disc(group, innerRadius * 0.35, 0.22, 0, 0, 0.17, black);
      ring(group, innerRadius * 0.23, 0.028, 0, 0, 0.31, pale);
      return group;
    }
    const primary = gear(-0.43, 0.04, 0.62, 0.76, 12);
    const secondary = gear(0.72, -0.19, 0.37, 0.48, 9);
    updateDetail = (phase) => {
      // One tooth per loop: the identical teeth hide the repeat boundary.
      primary.rotation.z = phase / 12;
      secondary.rotation.z = -phase / 9;
    };
  } else {
    // Three layered record surfaces are deliberately neutral: this one artwork
    // suits materials, user-defined activities and every custom metric/group.
    const back = new THREE.Group();
    const middle = new THREE.Group();
    const front = new THREE.Group();
    root.add(back, middle, front);
    box(back, 1.8, 2.12, 0.12, 0, 0, 0, black, 0.11);
    box(back, 1.62, 0.09, 0.03, 0, 0.55, 0.078, silver);
    box(middle, 1.8, 2.12, 0.13, 0, 0, 0, graphite, 0.11);
    box(middle, 1.5, 0.08, 0.03, -0.06, 0.61, 0.082, pale);
    for (const y of [0.3, 0.03, -0.24]) box(middle, 1.24, 0.065, 0.027, -0.16, y, 0.085, silver, 0.015);
    box(front, 1.8, 2.12, 0.16, 0, 0, 0, black, 0.11);
    box(front, 1.66, 1.98, 0.035, 0, 0, 0.1, graphite, 0.09);
    box(front, 1.38, 0.13, 0.038, 0, 0.63, 0.135, pale);
    for (const y of [0.24, -0.13, -0.5]) {
      box(front, 0.18, 0.18, 0.035, -0.57, y, 0.14, silver, 0.035);
      box(front, 0.9, 0.075, 0.03, 0.06, y, 0.14, silver, 0.018);
    }
    updateDetail = (phase) => {
      back.position.set(-0.42 - 0.025 * Math.sin(phase), 0.3 + 0.025 * Math.cos(phase), -0.42);
      middle.position.set(-0.16 + 0.035 * Math.sin(phase + 1.1), 0.16 + 0.025 * Math.cos(phase + 0.4), -0.2);
      front.position.set(0.22 + 0.055 * Math.sin(phase + 1.5), -0.12 + 0.035 * Math.sin(phase), 0.17);
    };
    root.scale.setScalar(0.89);
  }

  return {
    root,
    updateDetail,
    dispose() {
      geometries.forEach((geometry) => geometry.dispose());
      materials.forEach((material) => material.dispose());
    },
  };
}
