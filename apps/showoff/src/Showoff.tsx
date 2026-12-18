import { Fragment } from 'react'
import type { ReactNode } from 'react'
import { springTiming, TransitionSeries } from '@remotion/transitions'
import type { TransitionPresentation } from '@remotion/transitions'
import { AbsoluteFill, Html5Audio, interpolate } from 'remotion'
import { fonts } from './brand'
import { ClipsProvider } from './clips'
import type { ShowoffProps } from './clips'
import { BrowserScene } from './scenes/BrowserScene'
import { Intro } from './scenes/Intro'
import { ModuleGrid } from './scenes/ModuleGrid'
import { Outro } from './scenes/Outro'
import { zoomThrough } from './transitions/zoomThrough'
import {
  ADMIN_CLIPS,
  BOARD_ADMIN_CLIPS,
  BOARD_SCENES,
  BOARD_TOTAL_FRAMES,
  BOARD_MEMBER_CLIPS,
  MEMBER_CLIPS,
  PUBLIC_CLIPS,
  SCENES,
  TOTAL_FRAMES,
  TRANSITION,
} from './timeline'

type Scene = {
  key: string
  frames: number
  node: ReactNode
  /** Transition into the next scene. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  exit?: TransitionPresentation<any>
}

/** The member cut: the site from a member's and volunteer's side, a short admin part. */
const memberScenes: Scene[] = [
  { key: 'intro', frames: SCENES.intro, node: <Intro />, exit: zoomThrough() },
  { key: 'public', frames: SCENES.public, node: <BrowserScene clips={PUBLIC_CLIPS} caption="A home for volunteering at Frigear" />, exit: zoomThrough() },
  { key: 'member', frames: SCENES.member, node: <BrowserScene clips={MEMBER_CLIPS} />, exit: zoomThrough() },
  { key: 'admin', frames: SCENES.admin, node: <BrowserScene clips={ADMIN_CLIPS} />, exit: zoomThrough() },
  { key: 'platform', frames: SCENES.platform, node: <ModuleGrid />, exit: zoomThrough() },
  { key: 'outro', frames: SCENES.outro, node: <Outro /> },
]

/** The board cut, for board members and coordinators: a short member part, then a coordinator's day in the admin. */
const boardScenes: Scene[] = [
  { key: 'intro', frames: BOARD_SCENES.intro, node: <Intro />, exit: zoomThrough() },
  { key: 'public', frames: BOARD_SCENES.public, node: <BrowserScene clips={PUBLIC_CLIPS} caption="A home for volunteering at Frigear" />, exit: zoomThrough() },
  { key: 'member', frames: BOARD_SCENES.member, node: <BrowserScene clips={BOARD_MEMBER_CLIPS} />, exit: zoomThrough() },
  { key: 'admin', frames: BOARD_SCENES.admin, node: <BrowserScene clips={BOARD_ADMIN_CLIPS} />, exit: zoomThrough() },
  { key: 'platform', frames: BOARD_SCENES.platform, node: <ModuleGrid />, exit: zoomThrough() },
  { key: 'outro', frames: BOARD_SCENES.outro, node: <Outro /> },
]

/** Background level: under the picture, never in front of it. */
const MUSIC_VOLUME = 0.6

const Cut = ({ clips, musicSrc, scenes, totalFrames }: ShowoffProps & { scenes: Scene[], totalFrames: number }) => (
  <ClipsProvider clips={clips}>
    <AbsoluteFill style={{ fontFamily: fonts.sans, backgroundColor: '#fff' }}>
      <TransitionSeries>
        {scenes.map(scene => (
          <Fragment key={scene.key}>
            {/* Each scene runs TRANSITION frames longer, so scene starts stay on the nominal timeline. */}
            <TransitionSeries.Sequence durationInFrames={scene.frames + (scene.exit ? TRANSITION : 0)}>
              {scene.node}
            </TransitionSeries.Sequence>
            {scene.exit && (
              <TransitionSeries.Transition
                presentation={scene.exit}
                timing={springTiming({ config: { damping: 200 }, durationInFrames: TRANSITION, durationRestThreshold: 0.001 })}
              />
            )}
          </Fragment>
        ))}
      </TransitionSeries>
      {musicSrc && (
        <Html5Audio
          src={musicSrc}
          volume={f => interpolate(f, [0, 15, totalFrames - 60, totalFrames], [0, MUSIC_VOLUME, MUSIC_VOLUME, 0], {
            extrapolateLeft: 'clamp',
            extrapolateRight: 'clamp',
          })}
        />
      )}
    </AbsoluteFill>
  </ClipsProvider>
)

export const Showoff = (props: ShowoffProps) => <Cut {...props} scenes={memberScenes} totalFrames={TOTAL_FRAMES} />

export const ShowoffBoard = (props: ShowoffProps) => <Cut {...props} scenes={boardScenes} totalFrames={BOARD_TOTAL_FRAMES} />
