import { create } from 'zustand'
import {
  advancePlayer,
  clearJump,
  createInitialPlayerState,
  setHeldDirection,
  syncRenderPose,
} from '../world/rolling'
import type { CardinalDirection, PlayerCubeState } from '../world/types'

type WorldState = {
  worldRevision: number
  tick: number
  player: PlayerCubeState
  bumpRevision: () => void
  stepSimulation: (dt: number) => void
  setHeldDirection: (direction: CardinalDirection | null) => void
  queueJump: () => void
  clearJump: () => void
  resetPlayer: () => void
}

const initialPlayer = createInitialPlayerState()

export const useWorldStore = create<WorldState>((set) => ({
  worldRevision: 0,
  tick: 0,
  player: initialPlayer,
  bumpRevision: () =>
    set((state) => ({ worldRevision: state.worldRevision + 1 })),
  stepSimulation: (dt) =>
    set((state) => ({
      tick: state.tick + 1,
      player: advancePlayer(state.player, dt),
    })),
  setHeldDirection: (direction) =>
    set((state) => ({
      player: syncRenderPose(setHeldDirection(state.player, direction)),
    })),
  queueJump: () =>
    set((state) => ({
      player: { ...state.player, jumpQueued: true },
    })),
  clearJump: () =>
    set((state) => ({
      player: syncRenderPose(clearJump(state.player)),
    })),
  resetPlayer: () =>
    set(() => ({
      tick: 0,
      player: createInitialPlayerState(),
    })),
}))
