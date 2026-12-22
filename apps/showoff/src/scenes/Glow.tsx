import { AbsoluteFill, useCurrentFrame } from 'remotion'
import { colors } from '../brand'

const blobs = [
  { x: 18, y: 22, size: 620, color: colors.indigo500, speed: 0.012, phase: 0 },
  { x: 82, y: 30, size: 520, color: colors.violet400, speed: 0.016, phase: 2 },
  { x: 70, y: 85, size: 560, color: colors.amber500, speed: 0.01, phase: 4 },
]

/** Slowly drifting soft light blobs for the deep violet scenes. */
export const Glow = () => {
  const frame = useCurrentFrame()
  return (
    <AbsoluteFill style={{ overflow: 'hidden' }}>
      {blobs.map((blob, i) => (
        <div
          key={i}
          style={{
            position: 'absolute',
            left: `${blob.x}%`,
            top: `${blob.y}%`,
            width: blob.size,
            height: blob.size,
            borderRadius: '50%',
            background: `radial-gradient(circle, ${blob.color} 0%, transparent 65%)`,
            opacity: i === 2 ? 0.22 : 0.4,
            transform: `translate(-50%, -50%) translate(${Math.sin(frame * blob.speed + blob.phase) * 60}px, ${Math.cos(frame * blob.speed + blob.phase) * 40}px)`,
          }}
        />
      ))}
    </AbsoluteFill>
  )
}
