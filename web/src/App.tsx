import { Canvas } from '@react-three/fiber'
import { useEffect, useState } from 'react'
import * as THREE from 'three'
import Scene from './components/Scene'
import { useWorldStore } from './store/worldStore'

function HudOverlay() {
  const player = useWorldStore((s) => s.player)
  const bumpRevision = useWorldStore((s) => s.bumpRevision)
  const resetPlayer = useWorldStore((s) => s.resetPlayer)

  return (
    <div
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        padding: '12px 16px',
        color: '#e8eef4',
        fontSize: 13,
        lineHeight: 1.5,
        pointerEvents: 'none',
        textShadow: '0 1px 2px rgba(0,0,0,0.75)',
      }}
    >
      <div style={{ fontWeight: 600, fontSize: 15, marginBottom: 4 }}>Continuum</div>
      <div>Surface-aware rolling cube prototype.</div>
      <div style={{ marginTop: 6, opacity: 0.85 }}>
        `WASD` rolls. Hold to chain. `Space` jumps while rolling.
      </div>
      <div style={{ marginTop: 6, opacity: 0.75 }}>Press H to hide or show this panel.</div>
      <div style={{ marginTop: 8, opacity: 0.9 }}>
        state: {player.locomotionState} · facing: {player.facing}
      </div>
      <div style={{ marginTop: 4, opacity: 0.8 }}>
        cell: {player.supportPose.anchor.x}, {player.supportPose.anchor.z} · speed: {player.angularVelocity.toFixed(2)}
      </div>
      <div style={{ marginTop: 4, opacity: 0.8 }}>
        surface: {player.supportPose.kind} · down face: {player.orientation.downFace}
      </div>
      <button
        type="button"
        onClick={() => bumpRevision()}
        style={{
          marginTop: 10,
          pointerEvents: 'auto',
          padding: '6px 10px',
          borderRadius: 6,
          border: '1px solid #3d5a73',
          background: '#1c252e',
          color: '#e8eef4',
          cursor: 'pointer',
          fontSize: 12,
        }}
      >
        Bump revision (dev)
      </button>
      <button
        type="button"
        onClick={() => resetPlayer()}
        style={{
          marginTop: 8,
          marginLeft: 8,
          pointerEvents: 'auto',
          padding: '6px 10px',
          borderRadius: 6,
          border: '1px solid #3d5a73',
          background: '#1c252e',
          color: '#e8eef4',
          cursor: 'pointer',
          fontSize: 12,
        }}
      >
        Reset cube
      </button>
    </div>
  )
}

function App() {
  const [hudVisible, setHudVisible] = useState(true)

  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      if (e.key !== 'h' && e.key !== 'H') return
      const t = e.target
      if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement) {
        return
      }
      e.preventDefault()
      setHudVisible((v) => !v)
    }
    window.addEventListener('keydown', onDown)
    return () => window.removeEventListener('keydown', onDown)
  }, [])

  return (
    <div
      style={{
        position: 'relative',
        width: '100vw',
        height: '100dvh',
        minHeight: '100dvh',
        background: '#0f1419',
      }}
    >
      <Canvas
        style={{ width: '100%', height: '100%', maxWidth: '100vw', display: 'block', touchAction: 'none' }}
        shadows
        camera={{ position: [10, 8, 10], fov: 50, near: 0.1, far: 500 }}
        gl={(defaultProps) =>
          new THREE.WebGLRenderer({
            ...defaultProps,
            antialias: true,
            alpha: false,
            premultipliedAlpha: false,
            powerPreference: 'default',
          })
        }
        onCreated={({ gl }) => {
          gl.setClearColor('#0f1419', 1)
        }}
      >
        <color attach="background" args={['#0f1419']} />
        <Scene />
      </Canvas>
      {hudVisible ? <HudOverlay /> : null}
    </div>
  )
}

export default App
