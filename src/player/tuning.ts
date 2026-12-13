/** Every number that shapes how the character feels. Units: metres, seconds, radians. */
export const TUNE = {
  /** Fixed physics step. The render position is interpolated between steps. */
  step: 1 / 120,

  // -- body
  radius: 0.38,
  height: 1.75,
  /** The collision capsule floats this high above the feet: ledges up to this height are simply walked over. */
  stepHeight: 0.45,
  /** Steepest walkable slope (cosine of 50°). */
  walkableCos: Math.cos((50 * Math.PI) / 180),
  /** How far below the feet the ground is still "stuck to" when walking down slopes and small steps. */
  snapDown: 0.35,

  // -- running
  runSpeed: 7,
  groundAccel: 62,
  groundTurnAccel: 95,
  groundDecel: 52,
  /** rad/s-ish rate at which the body turns to face the movement direction. */
  turnRate: 16,

  // -- jumping
  jumpHeight: 2.2,
  gravityUp: 30,
  /** Gravity while rising after the button was released (variable jump height). */
  gravityCut: 80,
  gravityDown: 44,
  terminal: 36,
  coyote: 0.12,
  buffer: 0.14,
  airAccel: 26,
  airDrag: 5,

  // -- gliding
  /** Forward speed with the stick pushed. */
  glideSpeed: 12,
  /** Forward drift with the stick released: the wing floats almost in place, so landing on a small island is easy. */
  glideFloat: 1.0,
  glideSink: 2.2,
  glideAccel: 9,
  glideBrake: 11,
  /** Max heading change at full speed, rad/s (the wing turns faster when it floats slowly). */
  glideTurn: 2.5,
  /** Holding jump while falling this high above the ground opens the glider (touch-friendly). */
  holdOpenClearance: 3,
  holdOpenDelay: 0.25,
  /** A press just before touching down is a buffered jump, not a glider toggle; never from higher than this. */
  tapJumpClearance: 2.2,

  // -- updrafts
  updraftHover: 6.5,
  updraftEase: 3.2,

  // -- falling out of the world
  deathFreeze: 0.6,
} as const;

export const JUMP_SPEED = Math.sqrt(2 * TUNE.gravityUp * TUNE.jumpHeight);
