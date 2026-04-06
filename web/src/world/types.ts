/**
 * Authoritative runtime contracts for the local rolling-cube controller.
 * Stable grounded outcomes are discrete; motion between them is continuous.
 */

export type EntityId = string

export type Vec2 = { x: number; z: number }

export type Vec3 = { x: number; y: number; z: number }

export type QuaternionTuple = [x: number, y: number, z: number, w: number]

export type FaceId = '+X' | '-X' | '+Y' | '-Y' | '+Z' | '-Z'

export type CardinalDirection = 'north' | 'south' | 'east' | 'west'

export type SurfaceKind = 'flat' | 'rampEast' | 'rampWest' | 'rampNorth' | 'rampSouth'

export type SurfaceCell = {
  anchor: Vec2
  kind: SurfaceKind
  baseHeight: number
  isVoid?: boolean
}

export type BoardLayout = {
  minCell: number
  maxCell: number
  cellCount: number
  worldMin: number
  worldMax: number
  worldSize: number
  cellSize: number
}

export type SupportFrame = {
  right: Vec3
  up: Vec3
  forward: Vec3
}

export type OrientationTopology = {
  downFace: FaceId
  forwardFace: FaceId
  rightFace: FaceId
}

export type SupportPose = {
  cellKey: string
  anchor: Vec2
  kind: SurfaceKind
  baseHeight: number
  center: Vec3
  frame: SupportFrame
}

export type RestingTransition = {
  type: 'resting'
}

export type RollTransition = {
  type: 'roll'
  direction: CardinalDirection
  sourcePose: SupportPose
  targetPose: SupportPose
  sourceOrientation: OrientationTopology
  targetOrientation: OrientationTopology
  pivot: Vec3
  axis: Vec3
  phase: number
}

export type SettleTransition = {
  type: 'settle'
  pose: SupportPose
  orientation: OrientationTopology
  direction: CardinalDirection | null
  amplitude: number
  elapsed: number
}

export type AirborneTransition = {
  type: 'airborne'
  launchPose: SupportPose
  launchOrientation: OrientationTopology
  launchDirection: CardinalDirection
  position: Vec3
  velocity: Vec3
  axis: Vec3
  baseQuaternion: QuaternionTuple
  totalAngle: number
}

export type ClimbResolveTransition = {
  type: 'climbResolve'
  direction: CardinalDirection
  fromPosition: Vec3
  fromQuaternion: QuaternionTuple
  targetPose: SupportPose
  targetOrientation: OrientationTopology
  progress: number
}

export type CommittedTransition =
  | RestingTransition
  | RollTransition
  | SettleTransition
  | AirborneTransition
  | ClimbResolveTransition

export type LocomotionState =
  | 'resting'
  | 'rolling'
  | 'settling'
  | 'airborne'
  | 'ledgeCatch'
  | 'climbResolve'

export type TerrainModifiers = {
  accelerationScale: number
  dragScale: number
}

export type RenderPose = {
  position: Vec3
  quaternion: QuaternionTuple
}

export type PlayerCubeState = {
  locomotionState: LocomotionState
  supportPose: SupportPose
  orientation: OrientationTopology
  facing: CardinalDirection
  heldDirection: CardinalDirection | null
  queuedDirection: CardinalDirection | null
  jumpQueued: boolean
  angularVelocity: number
  transition: CommittedTransition
  renderPose: RenderPose
}

export const CUBE_SIZE = 1
export const HALF_CUBE = CUBE_SIZE / 2
export const QUARTER_TURN = Math.PI / 2

export const INITIAL_ORIENTATION: OrientationTopology = {
  downFace: '-Y',
  forwardFace: '+Z',
  rightFace: '+X',
}
