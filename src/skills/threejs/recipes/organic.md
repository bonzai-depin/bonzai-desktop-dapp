# Organic Patterns (Tree/Flower/Mushroom/Creature)
- Trees: `H.tree(kind, { height })` for one, `H.trees(kind, [[x, groundY, z], ...], { height })` for a stand or a forest. kind is `'broadleaf'`, `'pine'` or `'palm'`. They are grown, instanced and move in the wind; no await, no material. Never a sphere, cone or icosahedron on a cylinder
- Rocks: `H.rock({ size, color })` for one boulder, `H.rocks([[x, groundY, z, size], ...], { color })` for several. Weathered stone with broken faces, no two neighbours alike; no await, no material. Never a box, sphere or icosahedron
- A stylised or fantastical tree only: trunk as TubeGeometry along CatmullRomCurve3, branches as smaller tubes of decreasing radius
- Flower petals: ExtrudeGeometry(petalShape) rotated around center, double-sided material
- Mushroom: LatheGeometry dome cap + CylinderGeometry stem + RingGeometry gills
- Creature/blob: SphereGeometry with vertex displacement, morph targets for pulsing
- Materials: bark(roughness:0.95), leaves(side:DoubleSide, color:0x2d5a1e), bioluminescent(emissive)
- Vary: twisted/straight trunks, single/clustered, glowing/natural, fantastical/realistic
