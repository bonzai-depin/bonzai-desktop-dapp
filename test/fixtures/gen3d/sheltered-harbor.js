setObjectInfo({title:'Sheltered Harbor', description:'Original traversable harbor level: broad navigable water corridor between a buoy line, a stone breakwater on the north side, a small island with crest beacon on the east, and a marked docking berth on the south quay. Start at the open-water southwest approach; destination at the berth. Elevation rises from waterline to quay and island crest.'});

  root.userData.worldScale = true;
  root.userData.entry = {x:-25, y:3.2, z:38};
  root.userData.atmosphere = 'coast';

  // ---------- shared materials ----------
  const stoneMat = await MAT.scanned('stone', {repeat:[1,1]});
  stoneMat.color.set(0x9a938a);
  const quayMat = await MAT.scanned('concrete', {repeat:[1,1]});
  quayMat.color.set(0x8f8a80);
  const woodMat = await MAT.scanned('wood', {repeat:[1,1]});
  woodMat.color.set(0x7a5c3e);
  const metalMat = new THREE.MeshStandardMaterial({color:0x3e4a52, roughness:0.45, metalness:0.85});
  const buoyRed = new THREE.MeshStandardMaterial({color:0xc23b2e, roughness:0.5, metalness:0.2, emissive:0x3a0d08, emissiveIntensity:0.4});
  const buoyGreen = new THREE.MeshStandardMaterial({color:0x1f8a4c, roughness:0.5, metalness:0.2, emissive:0x062a14, emissiveIntensity:0.4});
  const beaconMat = new THREE.MeshStandardMaterial({color:0xffd27a, emissive:0xffb347, emissiveIntensity:2.2, roughness:0.3});
  const berthMat = new THREE.MeshStandardMaterial({color:0x7fe0ff, emissive:0x3fc8ff, emissiveIntensity:2.0, roughness:0.3});
  const routeMat = new THREE.MeshStandardMaterial({color:0x9fffc8, emissive:0x35e08a, emissiveIntensity:1.6, roughness:0.4});
  const islandMat = await MAT.scanned('grass', {repeat:[1,1]});
  islandMat.color.set(0x5f7d46);
  const rockMat = await MAT.scanned('stone', {repeat:[1,1]});
  rockMat.color.set(0x6f6a60);

  // ---------- water bed & route ----------
  const waterGroup = new THREE.Group(); waterGroup.name = 'water_route'; root.add(waterGroup);
  // bed
  const bedGeo = new THREE.PlaneGeometry(90, 130, 1, 1);
  const bedMat = new THREE.MeshStandardMaterial({color:0x1d3a3a, roughness:0.9, metalness:0});
  const bed = new THREE.Mesh(bedGeo, bedMat);
  bed.rotation.x = -Math.PI/2; bed.position.set(0,-2.4,0);
  waterGroup.add(bed);
  // water surface
  const waterGeo = new THREE.PlaneGeometry(92, 132, 1, 1);
  const waterMesh = new THREE.Mesh(waterGeo);
  waterMesh.rotation.x = -Math.PI/2; waterMesh.position.set(0,0,0);
  const water = FLUID.oceanWater(waterMesh, {color:0x14505c, clarity:6, waves:0.35, wavelength:6});
  waterGroup.add(water);

  // ---------- breakwater (north boundary) ----------
  const breakwater = new THREE.Group(); breakwater.name = 'breakwater'; root.add(breakwater);
  const bwGeo = H.bevelBox(90, 6, 8, 0.35, 2);
  const bw = new THREE.Mesh(bwGeo, stoneMat);
  bw.position.set(0, 3, -56);
  breakwater.add(bw);
  // seaward sloped toe
  const toeGeo = new THREE.CylinderGeometry(0, 1, 1, 4, 1);
  // use a simple sloped wedge via extruded shape
  const toeShape = new THREE.Shape();
  toeShape.moveTo(-45,0); toeShape.lineTo(45,0); toeShape.lineTo(45,3); toeShape.lineTo(-45,3); toeShape.closePath();
  const toeGeo2 = new THREE.ExtrudeGeometry(toeShape, {depth:1.6, bevelEnabled:false});
  const toe = new THREE.Mesh(toeGeo2, rockMat);
  toe.rotation.x = -Math.PI/2; toe.position.set(0,0,-60.4);
  toe.scale.set(1,1,1);
  // rotate so it slopes; simpler: keep as flat toe slab
  breakwater.add(toe);
  // crest edge trim
  const trimGeo = new THREE.BoxGeometry(90, 0.5, 8.6);
  const trim = new THREE.Mesh(trimGeo, new THREE.MeshStandardMaterial({color:0x6f6a60, roughness:0.85}));
  trim.position.set(0, 6.15, -56);
  breakwater.add(trim);
  // bollards along walkway edge
  const bollardGeo = new THREE.CylinderGeometry(0.28, 0.34, 0.9, 10);
  const bollardMat = new THREE.MeshStandardMaterial({color:0x24292e, roughness:0.5, metalness:0.6});
  for (let i=0;i<9;i++){
    const b = new THREE.Mesh(bollardGeo, bollardMat);
    b.position.set(-40 + i*10, 6.6, -52.8);
    breakwater.add(b);
  }

  // ---------- breakwater walkway ----------
  const walkway = new THREE.Group(); walkway.name = 'breakwater_walkway'; root.add(walkway);
  const walkGeo = new THREE.BoxGeometry(90, 0.4, 6.4);
  const walk = new THREE.Mesh(walkGeo, quayMat);
  walk.position.set(0, 6.45, -56);
  walkway.add(walk);
  // walkway railing posts
  const railGeo = new THREE.CylinderGeometry(0.06,0.06,1.1,6);
  for (let i=0;i<=18;i++){
    const p = new THREE.Mesh(railGeo, metalMat);
    p.position.set(-44 + i*(88/18), 7.2, -52.9);
    walkway.add(p);
  }
  const railBarGeo = new THREE.BoxGeometry(88, 0.08, 0.08);
  const railBar = new THREE.Mesh(railBarGeo, metalMat);
  railBar.position.set(0, 7.72, -52.9);
  walkway.add(railBar);

  // ---------- small island (east) ----------
  const island = new THREE.Group(); island.name = 'small_island'; root.add(island);
  // irregular outline via Shape
  const islShape = new THREE.Shape();
  const islPts = [];
  const N = 14;
  for (let i=0;i<N;i++){
    const a = (i/N)*Math.PI*2;
    const r = 1 + 0.22*Math.sin(a*3 + 1.2) + 0.12*Math.cos(a*5);
    islPts.push([Math.cos(a)*7*r, Math.sin(a)*19*r]);
  }
  islShape.moveTo(islPts[0][0], islPts[0][1]);
  for (let i=1;i<N;i++) islShape.lineTo(islPts[i][0], islPts[i][1]);
  islShape.closePath();
  const islGeo = new THREE.ExtrudeGeometry(islShape, {depth:5.5, bevelEnabled:true, bevelThickness:1.2, bevelSize:1.6, bevelSegments:2, curveSegments:4});
  const islMesh = new THREE.Mesh(islGeo, islandMat);
  islMesh.rotation.x = -Math.PI/2;
  islMesh.position.set(35, 5.5, 0);
  island.add(islMesh);
  // rocky base ring
  const rockBase = new THREE.Mesh(new THREE.CylinderGeometry(9.5, 11, 2.4, 10, 1), rockMat);
  rockBase.position.set(35, -0.4, 0);
  rockBase.scale.set(1,1,2.1);
  island.add(rockBase);
  // trees on island
  root.add(H.trees('pine', [[31,5.5,-9],[38,5.5,-4],[33,5.5,7],[39,5.5,10]], {height:4.5}));
  // island path (opaque elevated path)
  const pathGroup = new THREE.Group(); pathGroup.name = 'island_path'; root.add(pathGroup);
  const pathGeo = new THREE.BoxGeometry(2.2, 0.35, 26);
  const pathMat = new THREE.MeshStandardMaterial({color:0x8a6f4d, roughness:0.9});
  const path = new THREE.Mesh(pathGeo, pathMat);
  path.position.set(35, 5.75, 0);
  pathGroup.add(path);

  // ---------- island crest marker ----------
  const crestMarker = new THREE.Group(); crestMarker.name = 'island_crest_marker'; root.add(crestMarker);
  const crestBase = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.1, 0.6, 8), metalMat);
  crestBase.position.set(35, 5.9, 0);
  crestMarker.add(crestBase);
  const beaconPole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 2.4, 8), metalMat);
  beaconPole.position.set(35, 7.3, 0);
  crestMarker.add(beaconPole);
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.55, 16, 12), beaconMat);
  beacon.position.set(35, 8.6, 0);
  crestMarker.add(beacon);

  // ---------- docking berth (south) ----------
  const berth = new THREE.Group(); berth.name = 'docking_berth'; root.add(berth);
  // quay blocks left and right of berth gap
  const quayL = new THREE.Mesh(new THREE.BoxGeometry(24, 3, 12), quayMat);
  quayL.position.set(-18, 1.5, 54);
  berth.add(quayL);
  const quayR = new THREE.Mesh(new THREE.BoxGeometry(24, 3, 12), quayMat);
  quayR.position.set(18, 1.5, 54);
  berth.add(quayR);
  // berth gap edge posts
  const postGeo = new THREE.CylinderGeometry(0.25, 0.3, 3.4, 8);
  const postMat = new THREE.MeshStandardMaterial({color:0x2c343b, roughness:0.5, metalness:0.6});
  [-6.4, 6.4].forEach(x => {
    const p = new THREE.Mesh(postGeo, postMat);
    p.position.set(x, 1.7, 48.4);
    berth.add(p);
  });
  // bollards on quays
  const quayBollardGeo = new THREE.CylinderGeometry(0.3, 0.38, 0.7, 10);
  [-26,-14,14,26].forEach(x => {
    const b = new THREE.Mesh(quayBollardGeo, bollardMat);
    b.position.set(x, 3.35, 50.5);
    berth.add(b);
  });
  // mooring cleats on quay edge
  const cleatGeo = new THREE.BoxGeometry(0.7, 0.25, 0.3);
  [-22,-10,10,22].forEach(x => {
    const c = new THREE.Mesh(cleatGeo, metalMat);
    c.position.set(x, 3.1, 48.6);
    berth.add(c);
  });

  // ---------- berth marker (emissive) ----------
  const berthMarker = new THREE.Group(); berthMarker.name = 'berth_marker'; root.add(berthMarker);
  const berthStrip = new THREE.Mesh(new THREE.BoxGeometry(11.6, 0.22, 0.6), berthMat);
  berthStrip.position.set(0, 3.12, 49.2);
  berthMarker.add(berthStrip);
  const berthTickGeo = new THREE.BoxGeometry(0.5, 0.3, 1.1);
  [-5,-2.5,0,2.5,5].forEach(x => {
    const t = new THREE.Mesh(berthTickGeo, berthMat);
    t.position.set(x, 3.12, 50.6);
    berthMarker.add(t);
  });

  // ---------- quay edge (south boundary) ----------
  const quayEdge = new THREE.Group(); quayEdge.name = 'quay_edge'; root.add(quayEdge);
  const edgeGeo = new THREE.BoxGeometry(90, 3.2, 2.4);
  const edge = new THREE.Mesh(edgeGeo, stoneMat);
  edge.position.set(0, 1.6, 59);
  quayEdge.add(edge);
  // quay cap trim
  const capGeo = new THREE.BoxGeometry(90, 0.35, 2.8);
  const cap = new THREE.Mesh(capGeo, new THREE.MeshStandardMaterial({color:0x6f6a60, roughness:0.85}));
  cap.position.set(0, 3.35, 59);
  quayEdge.add(cap);

  // ---------- start approach (southwest open water) ----------
  const startApproach = new THREE.Group(); startApproach.name = 'start_approach'; root.add(startApproach);
  // glass entry chevrons marking the open-water entry zone
  const chevGeo = new THREE.BoxGeometry(3.2, 0.12, 0.5);
  const chevMat = new THREE.MeshStandardMaterial({color:0x9fd8ff, emissive:0x4fb7ff, emissiveIntensity:1.4, roughness:0.4});
  for (let i=0;i<3;i++){
    const c = new THREE.Mesh(chevGeo, chevMat);
    c.position.set(-25, 0.35, 44 - i*6);
    c.rotation.y = 0;
    startApproach.add(c);
  }

  // ---------- buoy line ----------
  const buoyLine = new THREE.Group(); buoyLine.name = 'buoy_line'; root.add(buoyLine);
  const buoyGeo = new THREE.CylinderGeometry(0.9, 1.15, 1.6, 10);
  const buoyTopGeo = new THREE.ConeGeometry(0.55, 1.1, 10);
  const buoyLightGeo = new THREE.SphereGeometry(0.22, 10, 8);
  const buoyPositions = [];
  for (let i=0;i<7;i++){
    const z = -48 + i*14;
    buoyPositions.push([-16, z, 'red']);
    buoyPositions.push([16, z, 'green']);
  }
  buoyPositions.forEach(([x,z,side], idx) => {
    const g = new THREE.Group();
    const body = new THREE.Mesh(buoyGeo, side==='red' ? buoyRed : buoyGreen);
    body.position.y = 0.6;
    g.add(body);
    const top = new THREE.Mesh(buoyTopGeo, side==='red' ? buoyRed : buoyGreen);
    top.position.y = 1.95;
    g.add(top);
    const light = new THREE.Mesh(buoyLightGeo, side==='red' ? beaconMat : berthMat);
    light.position.y = 2.55;
    g.add(light);
    g.position.set(x, 0, z);
    g.name = 'buoy_' + idx;
    buoyLine.add(g);
  });

  // ---------- route markers ----------
  const routeMarkers = new THREE.Group(); routeMarkers.name = 'route_markers'; root.add(routeMarkers);
  const markerGeo = new THREE.BoxGeometry(0.35, 1.1, 0.35);
  for (let i=0;i<6;i++){
    const m = new THREE.Mesh(markerGeo, routeMat);
    m.position.set(0, 0.9, -42 + i*16);
    routeMarkers.add(m);
  }

  // ---------- island trees placement check + rocks on island edge ----------
  root.add(H.rocks([[30,0.2,-14,2.2],[41,0.2,14,1.8],[34,0.2,18,1.4]], {color:0x6f6a60}));

  // ---------- animation ----------
  const beaconMeshes = [];
  crestMarker.traverse(o => { if (o.isMesh && o.material === beaconMat) beaconMeshes.push(o); });
  const routeMeshes = [];
  routeMarkers.traverse(o => { if (o.isMesh) routeMeshes.push(o); });
  const berthMeshes = [];
  berthMarker.traverse(o => { if (o.isMesh) berthMeshes.push(o); });
  const buoyLights = [];
  buoyLine.traverse(o => { if (o.isMesh && (o.material === beaconMat || o.material === berthMat)) buoyLights.push(o); });

  addUpdateCallback(({time}) => {
    const pulse = 1.6 + Math.sin(time*2.2)*0.9;
    beaconMeshes.forEach(m => m.material.emissiveIntensity = pulse);
    buoyLights.forEach((m, i) => m.material.emissiveIntensity = 1.2 + Math.sin(time*3 + i)*0.8);
    routeMeshes.forEach((m, i) => m.material.emissiveIntensity = 1.2 + Math.sin(time*2 + i*0.9)*0.7);
    berthMeshes.forEach(m => m.material.emissiveIntensity = 1.6 + Math.sin(time*1.8)*0.6);
  });

  setColorGrade({contrast:1.08, saturation:1.05});
  setBloom({intensity:0.45, threshold:0.75});
