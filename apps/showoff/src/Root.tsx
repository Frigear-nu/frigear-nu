import { Composition } from 'remotion'
import type { CalculateMetadataFunction } from 'remotion'
import { resolveShowoffProps } from './clips'
import type { ShowoffProps } from './clips'
import { Showoff, ShowoffBoard } from './Showoff'
import { BOARD_TOTAL_FRAMES, FPS, HEIGHT, TOTAL_FRAMES, WIDTH } from './timeline'

const metadata = (durationInFrames: number, music: string): CalculateMetadataFunction<ShowoffProps> => async () => ({
  durationInFrames,
  props: await resolveShowoffProps(music),
})

/** Two cuts of the same clips: Showoff (members and volunteers) and ShowoffBoard (board members and coordinators). */
export const RemotionRoot = () => (
  <>
    <Composition
      id="Showoff"
      component={Showoff}
      width={WIDTH}
      height={HEIGHT}
      fps={FPS}
      durationInFrames={TOTAL_FRAMES}
      defaultProps={{ clips: [], musicSrc: null }}
      calculateMetadata={metadata(TOTAL_FRAMES, 'music.mp3')}
    />
    <Composition
      id="ShowoffBoard"
      component={ShowoffBoard}
      width={WIDTH}
      height={HEIGHT}
      fps={FPS}
      durationInFrames={BOARD_TOTAL_FRAMES}
      defaultProps={{ clips: [], musicSrc: null }}
      calculateMetadata={metadata(BOARD_TOTAL_FRAMES, 'music-board.mp3')}
    />
  </>
)
