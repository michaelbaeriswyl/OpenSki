import * as T from 'three';

// Draw each part once for the whole field. All riders in a race use the
// same sport and mesh order. Only the transforms and jacket colours differ.
export function riderPack(root, parts, capacity) {
  const coverage = new T.InstancedBufferAttribute(new Float32Array(capacity), 1);
  const meshes = parts.map(({ geometry, material, userData }) => {
    // Keep depth writes and use the same sample coverage across the whole
    // rider during a pass. Transparent limbs would sort independently.
    geometry.setAttribute('riderCoverage', coverage);
    const surface = new T.MeshLambertMaterial({
      vertexColors: !!geometry.attributes.color, side: material.side, alphaToCoverage: true
    });
    // The shared ski deck keeps its base and stripes. Paint only its
    // accent vertices with this rider's jacket colour.
    if (userData.deckAccents) {
      const accent = new Float32Array(geometry.attributes.position.count);
      for (const i of userData.deckAccents) accent[i] = 1;
      geometry.setAttribute('deckAccent', new T.BufferAttribute(accent, 1));
      surface.defines = { ...surface.defines, RACE_SKI: 1 };
    }
    surface.onBeforeCompile = shader => {
      if (userData.deckAccents) {
        shader.vertexShader = 'attribute float deckAccent;\n' +
          shader.vertexShader.replace('#include <color_vertex>', 'vColor = mix(color, instanceColor, deckAccent);');
      }
      shader.vertexShader = 'attribute float riderCoverage; varying float vCoverage;\n' +
        shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvCoverage = riderCoverage;');
      shader.fragmentShader = 'varying float vCoverage;\n' +
        shader.fragmentShader.replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.a = vCoverage;');
    };
    const mesh = new T.InstancedMesh(geometry, surface, capacity);
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    // Visibility is checked per rider. A cached sphere at the starting grid
    // would otherwise cull moving limbs independently.
    mesh.frustumCulled = false;
    root.add(mesh);
    return mesh;
  });

  let count = 0;
  return {
    add(parts, opacity, jacket) {
      coverage.setX(count, opacity);
      for (let i = 0; i < meshes.length; i++) {
        meshes[i].setMatrixAt(count, parts[i].matrixWorld);
        meshes[i].setColorAt(count, parts[i].userData.deckAccents ? jacket : parts[i].material.color);
      }
      count++;
    },
    flush() {
      coverage.needsUpdate = true;
      for (const mesh of meshes) {
        mesh.count = count;
        mesh.visible = count > 0;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
      count = 0;
    }
  };
}
