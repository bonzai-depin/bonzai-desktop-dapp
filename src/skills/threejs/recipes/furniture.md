# Furniture and Interiors
- A building someone walks into: `H.home({kind: 'house' | 'cottage' | 'shop' | 'tavern' | 'office' | 'workshop' | 'smithy', width, depth, seed})`. It plans rooms with a purpose, furnishes each by rule in one palette, lights them and leaves real door and window openings. Never a box under a roof.
- A room you built yourself: `H.furnishedRoom({kind, width, depth, doors: [{wall, at}], windows})` furnishes it round its doorways.
- One piece: `H.furniture('bed' | 'table' | 'chair' | 'sofa' | 'shelves' | 'counter' | ..., {w, d, h, on: [{kind: 'plate', x, z}]})`; metres, on y = 0, back at -Z, front to +Z.
- Placement, as the engine does it and as you should when you place pieces yourself: bed head to a wall with a bedside table and lamp; chairs tucked round their table and facing it; sofa facing the fire or the shelves, a low table on a rug before it; worktop along a wall with stove and sink, the sink under the window; wardrobes, dressers and shelves with their backs to a wall; nothing in a doorway or across a window; a clear path between every two doors; one wood and one cloth for the whole household.
- Human scale: seat 0.45, table top 0.75, worktop 0.92, bed 2.0 long, wardrobe 2.0 high, door 2.05 high.
- A bespoke piece, when the brief is the piece itself: legs, rails and tops as joined members with bevelled edges (H.bevelBox, legs turned with H.latheProfile), upholstery with volume and seams, drawers and doors with fronts and pulls. Never a bare BoxGeometry top on four cylinders.
- Materials: wood(roughness 0.6-0.7), dark wood for frames, metal accents(metalness 0.85), fabric(roughness 0.95-1.0).
- Signs of life: books, plates left out, a coat on a peg, a plant on the sill, a lamp left on.
