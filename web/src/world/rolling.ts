import * as THREE from 'three'
import {
  CUBE_SIZE,
  HALF_CUBE,
  INITIAL_ORIENTATION,
  QUARTER_TURN,
  type AirborneTransition,
  type BoardLayout,
  type CardinalDirection,
  type ClimbResolveTransition,
  type OrientationTopology,
  type PlayerCubeState,
  type QuaternionTuple,
  type RenderPose,
  type RollTransition,
  type SettleTransition,
  type SupportFrame,
  type SupportPose,
  type SurfaceCell,
  type SurfaceKind,
  type TerrainModifiers,
  type Vec2,
  type Vec3,
} from './types'

export const BOARD_HALF_EXTENT = 7
const DEFAULT_SURFACE_KIND: SurfaceKind = 'flat'
const DEFAULT_SURFACE_HEIGHT = 0

const START_ROLL_SPEED = 1.55
const COMMITTED_ROLL_SPEED = 1.1
const MAX_ANGULAR_SPEED = 4.5
const ROLL_ACCELERATION = 8
const ROLL_DRAG = 2.1
const COAST_DRAG = 2.8
const CHAIN_SPEED_THRESHOLD = 1.75
const SETTLE_SPEED_THRESHOLD = 0.45
const SETTLE_MAX_AMPLITUDE = 0.28
const SETTLE_FREQUENCY = 8.5
const SETTLE_DAMPING = 4.4
const CLIMB_RESOLVE_SPEED = 2.8

const GRAVITY = 11.5
const JUMP_VERTICAL_SPEED = 4.7
const JUMP_FORWARD_SPEED = 2.6
const AIR_ANGULAR_DAMPING = 0.4

const FACE_OPPOSITES: Record<OrientationTopology['downFace'], OrientationTopology['downFace']> = {
  '+X': '-X',
  '-X': '+X',
  '+Y': '-Y',
  '-Y': '+Y',
  '+Z': '-Z',
  '-Z': '+Z',
}

export const DEMO_SURFACES: SurfaceCell[] = [
  { anchor: { x: 2, z: 0 }, kind: 'rampEast', baseHeight: 0 },
  { anchor: { x: 3, z: 0 }, kind: 'flat', baseHeight: 1 },
  { anchor: { x: 4, z: 0 }, kind: 'flat', baseHeight: 1 },
  { anchor: { x: 4, z: -1 }, kind: 'flat', baseHeight: 1 },
  { anchor: { x: 4, z: -2 }, kind: 'flat', baseHeight: 1 },
  { anchor: { x: 5, z: -2 }, kind: 'flat', baseHeight: 2 },
  { anchor: { x: -3, z: 1 }, kind: 'rampNorth', baseHeight: 0 },
  { anchor: { x: -3, z: 0 }, kind: 'flat', baseHeight: 1 },
  { anchor: { x: -3, z: -1 }, kind: 'flat', baseHeight: 1 },
]

const SURFACE_MAP = new Map(DEMO_SURFACES.map((cell) => [cellKey(cell.anchor), cell]))

const TMP_M = new THREE.Matrix4()

export const BOARD_LAYOUT: BoardLayout = {
  minCell: -BOARD_HALF_EXTENT,
  maxCell: BOARD_HALF_EXTENT,
  cellCount: BOARD_HALF_EXTENT * 2 + 1,
  worldMin: -BOARD_HALF_EXTENT - HALF_CUBE,
  worldMax: BOARD_HALF_EXTENT + HALF_CUBE,
  worldSize: BOARD_HALF_EXTENT * 2 + 1,
  cellSize: CUBE_SIZE,
}

export const BASE_TILE_THICKNESS = 0.08
export const TILE_FOOTPRINT = 0.96
const TILE_HALF_FOOTPRINT = TILE_FOOTPRINT / 2

export function createInitialPlayerState(): PlayerCubeState {
  const supportPose = mustGetSupportPose({ x: 0, z: 0 })
  const renderPose = makeRestRenderPose(supportPose, INITIAL_ORIENTATION)
  return {
    locomotionState: 'resting',
    supportPose,
    orientation: INITIAL_ORIENTATION,
    facing: 'east',
    heldDirection: null,
    queuedDirection: null,
    jumpQueued: false,
    angularVelocity: 0,
    transition: { type: 'resting' },
    renderPose,
  }
}

export function advancePlayer(player: PlayerCubeState, dt: number): PlayerCubeState {
  const delta = Math.min(dt, 1 / 30)
  switch (player.locomotionState) {
    case 'resting':
      return advanceResting(player)
    case 'rolling':
      return advanceRolling(player, delta)
    case 'settling':
      return advanceSettling(player, delta)
    case 'airborne':
      return advanceAirborne(player, delta)
    case 'climbResolve':
    case 'ledgeCatch':
      return advanceClimbResolve(player, delta)
    default:
      return syncRenderPose(player)
  }
}

export function setHeldDirection(player: PlayerCubeState, direction: CardinalDirection | null): PlayerCubeState {
  if (direction === null) {
    return { ...player, heldDirection: null }
  }
  const queuedDirection =
    player.locomotionState === 'rolling' && player.facing !== direction ? direction : player.queuedDirection
  return { ...player, heldDirection: direction, queuedDirection }
}

export function queueJump(player: PlayerCubeState): PlayerCubeState {
  return { ...player, jumpQueued: true }
}

export function clearJump(player: PlayerCubeState): PlayerCubeState {
  return { ...player, jumpQueued: false }
}

export function getDisplayDirectionLabel(direction: CardinalDirection | null): string {
  return direction ? direction : 'none'
}

export function getTerrainCellsForRender(): SurfaceCell[] {
  const cells: SurfaceCell[] = []
  for (let z = BOARD_LAYOUT.minCell; z <= BOARD_LAYOUT.maxCell; z += 1) {
    for (let x = BOARD_LAYOUT.minCell; x <= BOARD_LAYOUT.maxCell; x += 1) {
      const cell = resolveSurfaceCell({ x, z })
      if (cell) {
        cells.push(cell)
      }
    }
  }
  return cells
}

export function getBoardLayout(): BoardLayout {
  return BOARD_LAYOUT
}

export function getCellBoundaryOffset(): number {
  return HALF_CUBE
}

export function getBoardEdgeY(): number {
  return -0.12
}

export function syncRenderPose(player: PlayerCubeState): PlayerCubeState {
  return {
    ...player,
    renderPose: getRenderPose(player),
  }
}

export function getRenderPose(player: PlayerCubeState): RenderPose {
  switch (player.transition.type) {
    case 'roll':
      return makeRollRenderPose(player.transition)
    case 'settle':
      return makeSettleRenderPose(player.transition)
    case 'airborne':
      return {
        position: cloneVec3(player.transition.position),
        quaternion: getAirborneQuaternionTuple(player.transition),
      }
    case 'climbResolve':
      return makeClimbRenderPose(player.transition)
    case 'resting':
    default:
      return makeRestRenderPose(player.supportPose, player.orientation)
  }
}

export function renderPoseToThree(renderPose: RenderPose) {
  return {
    position: new THREE.Vector3(renderPose.position.x, renderPose.position.y, renderPose.position.z),
    quaternion: new THREE.Quaternion(...renderPose.quaternion),
  }
}

export function getCellTopHeight(cell: SurfaceCell): number {
  return cell.baseHeight
}

export function getFlatTileRenderHeight(cell: SurfaceCell): number {
  return cell.baseHeight + BASE_TILE_THICKNESS
}

export function getFlatTileRenderCenterY(cell: SurfaceCell): number {
  return (cell.baseHeight - BASE_TILE_THICKNESS) / 2
}

export function getRampRenderPosition(cell: SurfaceCell): Vec3 {
  return {
    x: cell.anchor.x,
    y: cell.baseHeight,
    z: cell.anchor.z,
  }
}

export function makeRampGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry()
  const vertices = new Float32Array([
    -TILE_HALF_FOOTPRINT, 0, -TILE_HALF_FOOTPRINT,
    TILE_HALF_FOOTPRINT, 1, -TILE_HALF_FOOTPRINT,
    TILE_HALF_FOOTPRINT, 1, TILE_HALF_FOOTPRINT,
    -TILE_HALF_FOOTPRINT, 0, TILE_HALF_FOOTPRINT,
    -TILE_HALF_FOOTPRINT, 0, -TILE_HALF_FOOTPRINT,
    TILE_HALF_FOOTPRINT, 1, -TILE_HALF_FOOTPRINT,
    TILE_HALF_FOOTPRINT, 0, -TILE_HALF_FOOTPRINT,
    -TILE_HALF_FOOTPRINT, 0, -TILE_HALF_FOOTPRINT,
    TILE_HALF_FOOTPRINT, 1, TILE_HALF_FOOTPRINT,
    -TILE_HALF_FOOTPRINT, 0, TILE_HALF_FOOTPRINT,
    -TILE_HALF_FOOTPRINT, 0, -TILE_HALF_FOOTPRINT,
    TILE_HALF_FOOTPRINT, 1, TILE_HALF_FOOTPRINT,
    TILE_HALF_FOOTPRINT, 0, TILE_HALF_FOOTPRINT,
    TILE_HALF_FOOTPRINT, 1, -TILE_HALF_FOOTPRINT,
    TILE_HALF_FOOTPRINT, 1, TILE_HALF_FOOTPRINT,
    -TILE_HALF_FOOTPRINT, 0, -TILE_HALF_FOOTPRINT,
    -TILE_HALF_FOOTPRINT, 0, TILE_HALF_FOOTPRINT,
    TILE_HALF_FOOTPRINT, 0, TILE_HALF_FOOTPRINT,
    -TILE_HALF_FOOTPRINT, 0, -TILE_HALF_FOOTPRINT,
    TILE_HALF_FOOTPRINT, 0, TILE_HALF_FOOTPRINT,
    TILE_HALF_FOOTPRINT, 0, -TILE_HALF_FOOTPRINT,
  ])
  geometry.setAttribute('position', new THREE.BufferAttribute(vertices, 3))
  geometry.computeVertexNormals()
  return geometry
}

function advanceResting(player: PlayerCubeState): PlayerCubeState {
  const cleared = clearQueuedDirection(player)
  if (!cleared.heldDirection) {
    return syncRenderPose({ ...cleared, jumpQueued: false, angularVelocity: 0, transition: { type: 'resting' } })
  }
  const started = startRoll(cleared, cleared.heldDirection, 0)
  return started ?? syncRenderPose({ ...cleared, jumpQueued: false, transition: { type: 'resting' } })
}

function advanceRolling(player: PlayerCubeState, dt: number): PlayerCubeState {
  const transition = player.transition
  if (transition.type !== 'roll') {
    return syncRenderPose(player)
  }

  if (player.jumpQueued) {
    return startAirborne(player, transition)
  }

  const modifiers = getTerrainModifiers(transition.sourcePose, transition.targetPose)
  const isPowered = player.heldDirection === transition.direction
  let angularVelocity = player.angularVelocity
  if (isPowered) {
    angularVelocity += ROLL_ACCELERATION * modifiers.accelerationScale * dt
  }
  angularVelocity -= (isPowered ? ROLL_DRAG : COAST_DRAG) * modifiers.dragScale * dt
  angularVelocity = clamp(angularVelocity, COMMITTED_ROLL_SPEED, MAX_ANGULAR_SPEED)

  let phase = transition.phase + angularVelocity * dt
  if (phase < QUARTER_TURN) {
    return syncRenderPose({
      ...player,
      facing: transition.direction,
      angularVelocity,
      transition: {
        ...transition,
        phase,
      },
    })
  }

  const landedPlayer = syncRenderPose({
    ...player,
    locomotionState: 'resting',
    supportPose: transition.targetPose,
    orientation: transition.targetOrientation,
    facing: transition.direction,
    angularVelocity,
    jumpQueued: false,
    transition: { type: 'resting' },
  })

  const nextDirection = landedPlayer.heldDirection ?? landedPlayer.queuedDirection
  const carryPhase = phase - QUARTER_TURN
  if (nextDirection && angularVelocity >= CHAIN_SPEED_THRESHOLD) {
    const chained = startRoll(clearQueuedDirection(landedPlayer), nextDirection, carryPhase)
    if (chained) {
      return chained
    }
  }

  if (angularVelocity >= SETTLE_SPEED_THRESHOLD) {
    return startSettling(clearQueuedDirection(landedPlayer), transition.direction, angularVelocity)
  }

  return syncRenderPose({
    ...clearQueuedDirection(landedPlayer),
    locomotionState: 'resting',
    angularVelocity: 0,
    transition: { type: 'resting' },
  })
}

function advanceSettling(player: PlayerCubeState, dt: number): PlayerCubeState {
  const transition = player.transition
  if (transition.type !== 'settle') {
    return syncRenderPose(player)
  }

  if (player.heldDirection && transition.amplitude < 0.12) {
    const restarted = startRoll(
      syncRenderPose({
        ...player,
        locomotionState: 'resting',
        transition: { type: 'resting' },
        angularVelocity: Math.max(player.angularVelocity, START_ROLL_SPEED),
      }),
      player.heldDirection,
      0,
    )
    if (restarted) {
      return restarted
    }
  }

  const amplitude = transition.amplitude * Math.exp(-SETTLE_DAMPING * dt)
  const elapsed = transition.elapsed + dt
  if (amplitude <= 0.015) {
    return syncRenderPose({
      ...player,
      locomotionState: 'resting',
      angularVelocity: 0,
      transition: { type: 'resting' },
    })
  }

  return syncRenderPose({
    ...player,
    locomotionState: 'settling',
    angularVelocity: amplitude * SETTLE_FREQUENCY,
    transition: {
      ...transition,
      amplitude,
      elapsed,
    },
  })
}

function advanceAirborne(player: PlayerCubeState, dt: number): PlayerCubeState {
  const transition = player.transition
  if (transition.type !== 'airborne') {
    return syncRenderPose(player)
  }

  const velocity = {
    x: transition.velocity.x,
    y: transition.velocity.y - GRAVITY * dt,
    z: transition.velocity.z,
  }
  const position = {
    x: transition.position.x + velocity.x * dt,
    y: transition.position.y + velocity.y * dt,
    z: transition.position.z + velocity.z * dt,
  }
  const angularVelocity = Math.max(0.8, player.angularVelocity - AIR_ANGULAR_DAMPING * dt)
  const totalAngle = transition.totalAngle + angularVelocity * dt

  const nextPlayer = syncRenderPose({
    ...player,
    locomotionState: 'airborne',
    angularVelocity,
    jumpQueued: false,
    transition: {
      ...transition,
      position,
      velocity,
      totalAngle,
    },
  })

  const resolved = resolveAirborneContact(nextPlayer)
  return resolved ?? nextPlayer
}

function advanceClimbResolve(player: PlayerCubeState, dt: number): PlayerCubeState {
  const transition = player.transition
  if (transition.type !== 'climbResolve') {
    return syncRenderPose(player)
  }

  const progress = Math.min(1, transition.progress + dt * CLIMB_RESOLVE_SPEED)
  const nextPlayer = syncRenderPose({
    ...player,
    locomotionState: 'climbResolve',
    transition: {
      ...transition,
      progress,
    },
  })

  if (progress < 1) {
    return nextPlayer
  }

  const landed = syncRenderPose({
    ...nextPlayer,
    locomotionState: 'resting',
    supportPose: transition.targetPose,
    orientation: transition.targetOrientation,
    angularVelocity: Math.max(0.6, player.angularVelocity * 0.65),
    transition: { type: 'resting' },
  })
  const continueDirection = landed.heldDirection ?? transition.direction
  if (continueDirection) {
    const chained = startRoll(clearQueuedDirection(landed), continueDirection, 0)
    if (chained) {
      return chained
    }
  }
  return startSettling(clearQueuedDirection(landed), transition.direction, landed.angularVelocity)
}

function resolveAirborneContact(player: PlayerCubeState): PlayerCubeState | null {
  const transition = player.transition
  if (transition.type !== 'airborne') {
    return null
  }

  const candidateAnchor = {
    x: Math.round(transition.position.x),
    z: Math.round(transition.position.z),
  }
  const supportPose = getSupportPose(candidateAnchor)
  if (!supportPose || transition.velocity.y > 0) {
    return null
  }

  const landingOrientation = getAirborneLandingOrientation(transition)
  const landingThreshold = supportPose.center.y + 0.08
  if (transition.position.y > landingThreshold) {
    if (supportPose.baseHeight > transition.launchPose.baseHeight) {
      const climbThreshold = supportPose.center.y + 0.75
      if (transition.position.y <= climbThreshold) {
        return startClimbResolve(player, supportPose, landingOrientation, transition.launchDirection)
      }
    }
    return null
  }

  const landed = syncRenderPose({
    ...player,
    locomotionState: 'resting',
    supportPose,
    orientation: landingOrientation,
    facing: transition.launchDirection,
    jumpQueued: false,
    transition: { type: 'resting' },
  })
  if (landed.heldDirection === transition.launchDirection && landed.angularVelocity >= CHAIN_SPEED_THRESHOLD) {
    const chained = startRoll(clearQueuedDirection(landed), transition.launchDirection, 0)
    if (chained) {
      return chained
    }
  }
  return startSettling(clearQueuedDirection(landed), transition.launchDirection, landed.angularVelocity)
}

function startRoll(player: PlayerCubeState, direction: CardinalDirection, initialPhase: number): PlayerCubeState | null {
  const targetAnchor = offsetAnchor(player.supportPose.anchor, direction)
  const targetPose = getSupportPose(targetAnchor)
  if (!targetPose || !canRollToTarget(player.supportPose, targetPose)) {
    return null
  }

  const sourcePose = player.supportPose
  const dirVector = getDirectionVector(sourcePose.frame, direction)
  const up = toVector3(sourcePose.frame.up)
  const pivot = fromVector3(
    toVector3(sourcePose.center)
      .addScaledVector(dirVector, HALF_CUBE)
      .addScaledVector(up, -HALF_CUBE),
  )
  const axis = fromVector3(new THREE.Vector3().crossVectors(up, dirVector).normalize())
  const targetOrientation = rollOrientation(player.orientation, direction)
  const transition: RollTransition = {
    type: 'roll',
    direction,
    sourcePose,
    targetPose,
    sourceOrientation: player.orientation,
    targetOrientation,
    pivot,
    axis,
    phase: Math.min(initialPhase, QUARTER_TURN - 0.0001),
  }

  return syncRenderPose({
    ...player,
    locomotionState: 'rolling',
    facing: direction,
    queuedDirection: null,
    jumpQueued: false,
    angularVelocity: clamp(Math.max(player.angularVelocity, START_ROLL_SPEED), START_ROLL_SPEED, MAX_ANGULAR_SPEED),
    transition,
  })
}

function startSettling(
  player: PlayerCubeState,
  direction: CardinalDirection | null,
  carrySpeed: number,
): PlayerCubeState {
  const transition: SettleTransition = {
    type: 'settle',
    pose: player.supportPose,
    orientation: player.orientation,
    direction,
    amplitude: clamp(carrySpeed * 0.08, 0.04, SETTLE_MAX_AMPLITUDE),
    elapsed: 0,
  }
  return syncRenderPose({
    ...player,
    locomotionState: 'settling',
    transition,
  })
}

function startAirborne(player: PlayerCubeState, rollTransition: RollTransition): PlayerCubeState {
  const renderPose = getRenderPose(player)
  const launchDirection = rollTransition.direction
  const launchVector = getHorizontalDirectionVector(launchDirection)
  const velocity = {
    x: launchVector.x * (JUMP_FORWARD_SPEED + player.angularVelocity * 0.5),
    y: JUMP_VERTICAL_SPEED + player.angularVelocity * 0.15,
    z: launchVector.z * (JUMP_FORWARD_SPEED + player.angularVelocity * 0.5),
  }
  const transition: AirborneTransition = {
    type: 'airborne',
    launchPose: player.supportPose,
    launchOrientation: player.orientation,
    launchDirection,
    position: cloneVec3(renderPose.position),
    velocity,
    axis: cloneVec3(rollTransition.axis),
    baseQuaternion: cloneQuaternion(renderPose.quaternion),
    totalAngle: 0,
  }
  return syncRenderPose({
    ...player,
    locomotionState: 'airborne',
    facing: launchDirection,
    jumpQueued: false,
    transition,
  })
}

function startClimbResolve(
  player: PlayerCubeState,
  targetPose: SupportPose,
  targetOrientation: OrientationTopology,
  direction: CardinalDirection,
): PlayerCubeState {
  const renderPose = getRenderPose(player)
  const transition: ClimbResolveTransition = {
    type: 'climbResolve',
    direction,
    fromPosition: cloneVec3(renderPose.position),
    fromQuaternion: cloneQuaternion(renderPose.quaternion),
    targetPose,
    targetOrientation,
    progress: 0,
  }
  return syncRenderPose({
    ...player,
    locomotionState: 'climbResolve',
    facing: direction,
    transition,
  })
}

function getSupportPose(anchor: Vec2): SupportPose | null {
  const cell = resolveSurfaceCell(anchor)
  if (!cell) {
    return null
  }
  const frame = getSupportFrame(cell.kind)
  const planeCenterY = getPlaneCenterHeight(cell.kind, cell.baseHeight)
  const center = fromVector3(
    new THREE.Vector3(anchor.x, planeCenterY, anchor.z).addScaledVector(toVector3(frame.up), HALF_CUBE),
  )
  return {
    cellKey: cellKey(anchor),
    anchor: { x: anchor.x, z: anchor.z },
    kind: cell.kind,
    baseHeight: cell.baseHeight,
    center,
    frame,
  }
}

function mustGetSupportPose(anchor: Vec2): SupportPose {
  const pose = getSupportPose(anchor)
  if (!pose) {
    throw new Error(`Missing support pose at ${cellKey(anchor)}`)
  }
  return pose
}

function resolveSurfaceCell(anchor: Vec2): SurfaceCell | null {
  if (Math.abs(anchor.x) > BOARD_HALF_EXTENT || Math.abs(anchor.z) > BOARD_HALF_EXTENT) {
    return null
  }
  const override = SURFACE_MAP.get(cellKey(anchor))
  if (override?.isVoid) {
    return null
  }
  if (override) {
    return { ...override, anchor: { x: anchor.x, z: anchor.z } }
  }
  return {
    anchor: { x: anchor.x, z: anchor.z },
    kind: DEFAULT_SURFACE_KIND,
    baseHeight: DEFAULT_SURFACE_HEIGHT,
  }
}

function canRollToTarget(sourcePose: SupportPose, targetPose: SupportPose): boolean {
  return targetPose.center.y - sourcePose.center.y <= 0.6
}

function getTerrainModifiers(sourcePose: SupportPose, targetPose: SupportPose): TerrainModifiers {
  const climb = targetPose.center.y - sourcePose.center.y
  if (climb > 0.15) {
    return { accelerationScale: 0.75, dragScale: 1.15 }
  }
  if (climb < -0.15) {
    return { accelerationScale: 1.1, dragScale: 0.85 }
  }
  return { accelerationScale: 1, dragScale: 1 }
}

function getPlaneCenterHeight(kind: SurfaceKind, baseHeight: number): number {
  switch (kind) {
    case 'flat':
      return baseHeight
    case 'rampEast':
    case 'rampWest':
    case 'rampNorth':
    case 'rampSouth':
      return baseHeight + HALF_CUBE
    default:
      return baseHeight
  }
}

function getSupportFrame(kind: SurfaceKind): SupportFrame {
  switch (kind) {
    case 'rampEast':
      return buildFrame(new THREE.Vector3(1, 1, 0), new THREE.Vector3(0, 0, 1))
    case 'rampWest':
      return buildFrame(new THREE.Vector3(1, -1, 0), new THREE.Vector3(0, 0, 1))
    case 'rampNorth':
      return buildFrame(new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, -1, 1))
    case 'rampSouth':
      return buildFrame(new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 1))
    case 'flat':
    default:
      return {
        right: { x: 1, y: 0, z: 0 },
        up: { x: 0, y: 1, z: 0 },
        forward: { x: 0, y: 0, z: 1 },
      }
  }
}

function buildFrame(rightLike: THREE.Vector3, forwardLike: THREE.Vector3): SupportFrame {
  const right = rightLike.clone().normalize()
  const forward = forwardLike.clone().normalize()
  const up = new THREE.Vector3().crossVectors(forward, right).normalize()
  return {
    right: fromVector3(right),
    up: fromVector3(up),
    forward: fromVector3(forward),
  }
}

function makeRestRenderPose(pose: SupportPose, orientation: OrientationTopology): RenderPose {
  return {
    position: cloneVec3(pose.center),
    quaternion: quaternionToTuple(getRestQuaternion(pose, orientation)),
  }
}

function makeRollRenderPose(transition: RollTransition): RenderPose {
  const sourceQuaternion = getRestQuaternion(transition.sourcePose, transition.sourceOrientation)
  const rotation = new THREE.Quaternion().setFromAxisAngle(toVector3(transition.axis), transition.phase)
  const sourcePosition = toVector3(transition.sourcePose.center)
  const pivot = toVector3(transition.pivot)
  const position = sourcePosition.sub(pivot).applyQuaternion(rotation).add(pivot)
  const quaternion = rotation.multiply(sourceQuaternion)
  return {
    position: fromVector3(position),
    quaternion: quaternionToTuple(quaternion),
  }
}

function makeSettleRenderPose(transition: SettleTransition): RenderPose {
  const baseQuaternion = getRestQuaternion(transition.pose, transition.orientation)
  const basePosition = toVector3(transition.pose.center)
  if (!transition.direction) {
    return {
      position: cloneVec3(transition.pose.center),
      quaternion: quaternionToTuple(baseQuaternion),
    }
  }

  const dir = getDirectionVector(transition.pose.frame, transition.direction)
  const up = toVector3(transition.pose.frame.up)
  const pivot = basePosition
    .clone()
    .addScaledVector(dir, HALF_CUBE)
    .addScaledVector(up, -HALF_CUBE)
  const axis = new THREE.Vector3().crossVectors(up, dir).normalize()
  const angle = transition.amplitude * Math.sin(transition.elapsed * SETTLE_FREQUENCY)
  const rotation = new THREE.Quaternion().setFromAxisAngle(axis, angle)
  const position = basePosition.sub(pivot).applyQuaternion(rotation).add(pivot)
  const quaternion = rotation.multiply(baseQuaternion)
  return {
    position: fromVector3(position),
    quaternion: quaternionToTuple(quaternion),
  }
}

function makeClimbRenderPose(transition: ClimbResolveTransition): RenderPose {
  const targetQuaternion = getRestQuaternion(transition.targetPose, transition.targetOrientation)
  const fromPosition = toVector3(transition.fromPosition)
  const targetPosition = toVector3(transition.targetPose.center)
  const eased = easeInOutCubic(transition.progress)
  const position = fromPosition.lerp(targetPosition, eased)
  const quaternion = new THREE.Quaternion(...transition.fromQuaternion).slerp(targetQuaternion, eased)
  return {
    position: fromVector3(position),
    quaternion: quaternionToTuple(quaternion),
  }
}

function getAirborneQuaternionTuple(transition: AirborneTransition): QuaternionTuple {
  const baseQuaternion = new THREE.Quaternion(...transition.baseQuaternion)
  const rotation = new THREE.Quaternion().setFromAxisAngle(toVector3(transition.axis), transition.totalAngle)
  return quaternionToTuple(rotation.multiply(baseQuaternion))
}

function getRestQuaternion(pose: SupportPose, orientation: OrientationTopology): THREE.Quaternion {
  const axisForFace = (face: OrientationTopology['downFace']) => {
    if (face === orientation.rightFace) return toVector3(pose.frame.right)
    if (face === FACE_OPPOSITES[orientation.rightFace]) return toVector3(pose.frame.right).multiplyScalar(-1)
    if (face === orientation.forwardFace) return toVector3(pose.frame.forward)
    if (face === FACE_OPPOSITES[orientation.forwardFace]) return toVector3(pose.frame.forward).multiplyScalar(-1)
    if (face === orientation.downFace) return toVector3(pose.frame.up).multiplyScalar(-1)
    return toVector3(pose.frame.up)
  }

  const xAxis = axisForFace('+X')
  const yAxis = axisForFace('+Y')
  const zAxis = axisForFace('+Z')
  TMP_M.makeBasis(xAxis, yAxis, zAxis)
  return new THREE.Quaternion().setFromRotationMatrix(TMP_M)
}

function getAirborneLandingOrientation(transition: AirborneTransition): OrientationTopology {
  const quarterTurns = Math.max(1, Math.round(transition.totalAngle / QUARTER_TURN))
  let orientation = transition.launchOrientation
  for (let index = 0; index < quarterTurns; index += 1) {
    orientation = rollOrientation(orientation, transition.launchDirection)
  }
  return orientation
}

function rollOrientation(
  orientation: OrientationTopology,
  direction: CardinalDirection,
): OrientationTopology {
  switch (direction) {
    case 'east':
      return {
        downFace: orientation.rightFace,
        forwardFace: orientation.forwardFace,
        rightFace: FACE_OPPOSITES[orientation.downFace],
      }
    case 'west':
      return {
        downFace: FACE_OPPOSITES[orientation.rightFace],
        forwardFace: orientation.forwardFace,
        rightFace: orientation.downFace,
      }
    case 'north':
      return {
        downFace: FACE_OPPOSITES[orientation.forwardFace],
        forwardFace: orientation.downFace,
        rightFace: orientation.rightFace,
      }
    case 'south':
      return {
        downFace: orientation.forwardFace,
        forwardFace: FACE_OPPOSITES[orientation.downFace],
        rightFace: orientation.rightFace,
      }
    default:
      return orientation
  }
}

function getDirectionVector(frame: SupportFrame, direction: CardinalDirection): THREE.Vector3 {
  switch (direction) {
    case 'east':
      return toVector3(frame.right)
    case 'west':
      return toVector3(frame.right).multiplyScalar(-1)
    case 'north':
      return toVector3(frame.forward).multiplyScalar(-1)
    case 'south':
      return toVector3(frame.forward)
    default:
      return toVector3(frame.right)
  }
}

function getHorizontalDirectionVector(direction: CardinalDirection): Vec3 {
  switch (direction) {
    case 'east':
      return { x: 1, y: 0, z: 0 }
    case 'west':
      return { x: -1, y: 0, z: 0 }
    case 'north':
      return { x: 0, y: 0, z: -1 }
    case 'south':
      return { x: 0, y: 0, z: 1 }
    default:
      return { x: 1, y: 0, z: 0 }
  }
}

function offsetAnchor(anchor: Vec2, direction: CardinalDirection): Vec2 {
  switch (direction) {
    case 'east':
      return { x: anchor.x + 1, z: anchor.z }
    case 'west':
      return { x: anchor.x - 1, z: anchor.z }
    case 'north':
      return { x: anchor.x, z: anchor.z - 1 }
    case 'south':
      return { x: anchor.x, z: anchor.z + 1 }
    default:
      return anchor
  }
}

function clearQueuedDirection(player: PlayerCubeState): PlayerCubeState {
  if (player.queuedDirection && player.heldDirection === player.queuedDirection) {
    return { ...player, queuedDirection: null }
  }
  return player
}

function toVector3(value: Vec3): THREE.Vector3 {
  return new THREE.Vector3(value.x, value.y, value.z)
}

function fromVector3(value: THREE.Vector3): Vec3 {
  return { x: value.x, y: value.y, z: value.z }
}

function quaternionToTuple(quaternion: THREE.Quaternion): QuaternionTuple {
  return [quaternion.x, quaternion.y, quaternion.z, quaternion.w]
}

function cloneVec3(value: Vec3): Vec3 {
  return { x: value.x, y: value.y, z: value.z }
}

function cloneQuaternion(value: QuaternionTuple): QuaternionTuple {
  return [value[0], value[1], value[2], value[3]]
}

function cellKey(anchor: Vec2): string {
  return `${anchor.x}:${anchor.z}`
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}
