import { OrbitControls } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef, type RefObject } from 'react'
import * as THREE from 'three'
import { useWorldStore } from '../store/worldStore'
import {
  BASE_TILE_THICKNESS,
  getBoardLayout,
  getRampRenderPosition,
  getTerrainCellsForRender,
  makeRampGeometry,
  renderPoseToThree,
  TILE_FOOTPRINT,
} from '../world/rolling'
import type { OrbitControls as OrbitControlsHandle } from 'three-stdlib'
import type { CardinalDirection, SurfaceCell } from '../world/types'

/** Below horizontal orbit so the eye is never under the ground plane (orbit target y = 0). */
const MAX_POLAR_ABOVE_FLOOR = Math.PI / 2 - 0.06
const MIN_POLAR = 0.12

/** Rad/s when arrow keys orbit (useFrame runs before R3F render). */
const ARROW_ORBIT_SPEED = 6.5

function EdgeLines({
  geometry,
  color = '#41515d',
}: {
  geometry: THREE.BufferGeometry
  color?: string
}) {
  return (
    <lineSegments geometry={geometry}>
      <lineBasicMaterial color={color} transparent opacity={0.9} />
    </lineSegments>
  )
}

function Ground({ cells }: { cells: SurfaceCell[] }) {
  const tileGeometry = useMemo(
    () => new THREE.BoxGeometry(TILE_FOOTPRINT, BASE_TILE_THICKNESS, TILE_FOOTPRINT),
    [],
  )
  const edgeGeometry = useMemo(() => new THREE.EdgesGeometry(tileGeometry), [tileGeometry])

  return (
    <>
      {cells.map((cell) => {
        const y = -BASE_TILE_THICKNESS / 2
        return (
          <group key={`ground:${cell.anchor.x}:${cell.anchor.z}`}>
            <mesh position={[cell.anchor.x, y, cell.anchor.z]} geometry={tileGeometry} receiveShadow castShadow>
              <meshStandardMaterial color="#1f2932" roughness={0.98} metalness={0.02} />
            </mesh>
            <lineSegments position={[cell.anchor.x, y, cell.anchor.z]} geometry={edgeGeometry}>
              <lineBasicMaterial color="#41515d" transparent opacity={0.9} />
            </lineSegments>
          </group>
        )
      })}
    </>
  )
}

function TerrainTile({
  cell,
  rampGeometry,
  rampEdgeGeometry,
  blockGeometry,
  blockEdgeGeometry,
}: {
  cell: SurfaceCell
  rampGeometry: THREE.BufferGeometry
  rampEdgeGeometry: THREE.BufferGeometry
  blockGeometry: THREE.BufferGeometry
  blockEdgeGeometry: THREE.BufferGeometry
}) {
  const commonProps = {
    receiveShadow: true,
    castShadow: true,
  }

  if (cell.kind === 'flat') {
    if (cell.baseHeight <= 0) {
      return null
    }
    const centerY = cell.baseHeight / 2
    return (
      <group position={[cell.anchor.x, centerY, cell.anchor.z]}>
        <mesh {...commonProps} geometry={blockGeometry}>
          <meshStandardMaterial color="#24303a" roughness={0.96} metalness={0.02} />
        </mesh>
        <EdgeLines geometry={blockEdgeGeometry} />
      </group>
    )
  }

  const rampPosition = getRampRenderPosition(cell)
  const rotation: [number, number, number] =
    cell.kind === 'rampEast'
      ? [0, 0, 0]
      : cell.kind === 'rampWest'
        ? [0, Math.PI, 0]
        : cell.kind === 'rampNorth'
          ? [0, Math.PI / 2, 0]
          : [0, -Math.PI / 2, 0]

  return (
    <group position={[rampPosition.x, rampPosition.y, rampPosition.z]} rotation={rotation}>
      <mesh geometry={rampGeometry} receiveShadow castShadow>
        <meshStandardMaterial color="#24303a" roughness={0.96} metalness={0.02} />
      </mesh>
      <EdgeLines geometry={rampEdgeGeometry} />
    </group>
  )
}

function Terrain() {
  const rampGeometry = useMemo(() => makeRampGeometry(), [])
  const rampEdgeGeometry = useMemo(() => new THREE.EdgesGeometry(rampGeometry), [rampGeometry])
  const terrainCells = useMemo(() => getTerrainCellsForRender(), [])
  const baseCells = useMemo(() => terrainCells.filter((cell) => cell.kind === 'flat' && cell.baseHeight <= 0), [terrainCells])
  const featureCells = useMemo(
    () => terrainCells.filter((cell) => !(cell.kind === 'flat' && cell.baseHeight <= 0)),
    [terrainCells],
  )
  const blockGeometry = useMemo(
    () => new THREE.BoxGeometry(TILE_FOOTPRINT, 1, TILE_FOOTPRINT),
    [],
  )
  const blockEdgeGeometry = useMemo(() => new THREE.EdgesGeometry(blockGeometry), [blockGeometry])

  return (
    <>
      <Ground cells={baseCells} />
      {featureCells.map((cell) => (
        <TerrainTile
          key={`${cell.anchor.x}:${cell.anchor.z}:${cell.kind}`}
          cell={cell}
          rampGeometry={rampGeometry}
          rampEdgeGeometry={rampEdgeGeometry}
          blockGeometry={blockGeometry}
          blockEdgeGeometry={blockEdgeGeometry}
        />
      ))}
    </>
  )
}

function RollingCube() {
  const player = useWorldStore((s) => s.player)
  const rendered = useMemo(() => renderPoseToThree(player.renderPose), [player.renderPose])
  const cubeGeometry = useMemo(() => new THREE.BoxGeometry(1, 1, 1), [])
  const cubeEdges = useMemo(() => new THREE.EdgesGeometry(cubeGeometry), [cubeGeometry])

  return (
    <group position={rendered.position} quaternion={rendered.quaternion}>
      <mesh geometry={cubeGeometry} castShadow>
        <meshStandardMaterial
          color="#5cbf6a"
          roughness={0.42}
          metalness={0.12}
          transparent
          opacity={0.66}
        />
      </mesh>
      <lineSegments geometry={cubeEdges}>
        <lineBasicMaterial color="#2f7f3b" transparent opacity={0.98} />
      </lineSegments>
    </group>
  )
}

function useArrowOrbitControls(
  controlsRef: RefObject<OrbitControlsHandle | null>,
  orbitTargetRef: RefObject<THREE.Vector3 | null>,
) {
  const keys = useRef({
    ArrowLeft: false,
    ArrowRight: false,
    ArrowUp: false,
    ArrowDown: false,
  })

  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      if (
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowRight' ||
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown'
      ) {
        e.preventDefault()
        keys.current[e.key as keyof typeof keys.current] = true
      }
    }
    const onUp = (e: KeyboardEvent) => {
      if (e.key in keys.current) {
        keys.current[e.key as keyof typeof keys.current] = false
      }
    }
    window.addEventListener('keydown', onDown)
    window.addEventListener('keyup', onUp)
    return () => {
      window.removeEventListener('keydown', onDown)
      window.removeEventListener('keyup', onUp)
    }
  }, [])

  useFrame((_, dt) => {
    const c = controlsRef.current
    const p = orbitTargetRef.current
    if (!c || !p) return
    c.target.copy(p)
    c.update()
    const k = keys.current
    const step = ARROW_ORBIT_SPEED * dt
    if (k.ArrowLeft) {
      c.setAzimuthalAngle(c.getAzimuthalAngle() + step)
    }
    if (k.ArrowRight) {
      c.setAzimuthalAngle(c.getAzimuthalAngle() - step)
    }
    if (k.ArrowUp) {
      c.setPolarAngle(c.getPolarAngle() - step)
    }
    if (k.ArrowDown) {
      c.setPolarAngle(c.getPolarAngle() + step)
    }
  })
}

function useTraversalInput() {
  const setHeldDirection = useWorldStore((s) => s.setHeldDirection)
  const queueJump = useWorldStore((s) => s.queueJump)

  useEffect(() => {
    const getDirection = (key: string): CardinalDirection | null => {
      switch (key.toLowerCase()) {
        case 'w':
          return 'north'
        case 'a':
          return 'west'
        case 's':
          return 'south'
        case 'd':
          return 'east'
        default:
          return null
      }
    }

    const onDown = (e: KeyboardEvent) => {
      const direction = getDirection(e.key)
      if (direction) {
        e.preventDefault()
        setHeldDirection(direction)
        return
      }
      if (e.code === 'Space') {
        e.preventDefault()
        queueJump()
      }
    }

    const onUp = (e: KeyboardEvent) => {
      const direction = getDirection(e.key)
      if (direction) {
        e.preventDefault()
        setHeldDirection(null)
      }
    }

    window.addEventListener('keydown', onDown)
    window.addEventListener('keyup', onUp)
    return () => {
      window.removeEventListener('keydown', onDown)
      window.removeEventListener('keyup', onUp)
    }
  }, [queueJump, setHeldDirection])
}

function SimulationDriver() {
  const stepSimulation = useWorldStore((s) => s.stepSimulation)
  useFrame((_, dt) => {
    stepSimulation(dt)
  })
  return null
}

function Scene() {
  const player = useWorldStore((s) => s.player)
  const board = useMemo(() => getBoardLayout(), [])
  const orbitRef = useRef<OrbitControlsHandle | null>(null)
  const orbitTargetRef = useRef<THREE.Vector3 | null>(new THREE.Vector3())
  useEffect(() => {
    orbitTargetRef.current?.set(
      player.renderPose.position.x,
      player.renderPose.position.y,
      player.renderPose.position.z,
    )
  }, [player.renderPose.position.x, player.renderPose.position.y, player.renderPose.position.z])

  useTraversalInput()
  useArrowOrbitControls(orbitRef, orbitTargetRef)

  const shadowExtent = board.worldSize / 2 + 2

  return (
    <>
      <SimulationDriver />
      <ambientLight intensity={0.45} />
      <directionalLight
        position={[8, 14, 6]}
        intensity={1.1}
        castShadow
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-far={50}
        shadow-camera-left={-shadowExtent}
        shadow-camera-right={shadowExtent}
        shadow-camera-top={shadowExtent}
        shadow-camera-bottom={-shadowExtent}
      />

      <Terrain />
      <RollingCube />

      <OrbitControls
        ref={orbitRef}
        makeDefault
        enableDamping={false}
        minDistance={4}
        maxDistance={28}
        minPolarAngle={MIN_POLAR}
        maxPolarAngle={MAX_POLAR_ABOVE_FLOOR}
      />
    </>
  )
}

export default Scene
