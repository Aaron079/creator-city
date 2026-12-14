export const CAMERA_MOVE_OPTIONS = [
  { id: 'push-in', label: '推近', instruction: '摄影机缓慢推近主体' },
  { id: 'pull-out', label: '拉远', instruction: '摄影机平稳拉远，逐步扩大环境' },
  { id: 'pan', label: '横摇', instruction: '摄影机保持机位并平滑横摇' },
  { id: 'tilt', label: '俯仰', instruction: '摄影机保持机位并平滑俯仰' },
  { id: 'truck', label: '横移', instruction: '摄影机沿水平方向平稳横移并保持构图方向' },
  { id: 'follow', label: '跟随', instruction: '摄影机平稳跟随人物走位并保持相对构图' },
  { id: 'raise', label: '升高', instruction: '摄影机连同视线缓慢升高' },
  { id: 'lower', label: '降低', instruction: '摄影机连同视线平稳降低' },
  { id: 'orbit', label: '环绕', instruction: '摄影机以当前对焦点为中心平滑弧线环绕' },
  { id: 'zoom', label: '变焦', instruction: '固定机位和视线，平滑改变镜头焦距' },
  { id: 'dolly-zoom', label: '滑动变焦', instruction: '同步改变机位距离和焦距，保持主体大小并改变背景透视' },
] as const

export type CameraMoveId = (typeof CAMERA_MOVE_OPTIONS)[number]['id']
