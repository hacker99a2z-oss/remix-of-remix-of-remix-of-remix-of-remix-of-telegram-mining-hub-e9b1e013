# src/game: driving and track rules

- The F1 car's physics live in pure src/game/sim/car.ts (bicycle model: gradual front-wheel steer, heading 0 = map up); F1Car only renders the owner-supplied Formula GLB from that state, and the "drive" toggle routes the same joystick/keyboard to the car while the player stands idle; kerb contact (scrape below 70°, square-on stop at or above) is resolved in stepCar too. Why: driving stays testable and independent of rendering.
- Track contact uses locally fitted native-mask boundary normals, swept full-footprint projection and rear-axle integration; wheel rotation follows actual travel and tyre radius. Why: pixel steps cannot snag either kerb or make stationary rear tyres spin.
- fence-layout.ts traces the track mask outline as ordered closed loops, offset off the kerb, smoothed and evenly resampled, with rails only between consecutive posts and a gap at the map's Entry mouth; why: nearest-neighbour joining zigzagged and laid rails across the road.
